/**
 * Tab on the canvas: with one node picked, Tab offers its missing inputs, the user's own combos that go there
 * (tab_combos.js), what usually comes next (a VAE decode after a sampler) and ready pieces (a LoRA, an upscale,
 * a ControlNet), drawn beside it as they will stand (tab_ghost.js); with none picked, what a canvas begins with,
 * where it was pressed. Tab again puts the chosen one on, wired, as one Ctrl+Z step, and picks the new node, so the
 * next Tab goes on from there. ↑↓ change the choice, Esc or any other key leaves. Nothing on the canvas changes
 * before that second Tab, and the values of the nodes there never do. What follows what is counted by the server
 * (api/next_nodes.py) from the user's own workflows and ComfyUI's templates; tab_plan.js works out the wires.
 * Tab stays itself in text boxes, in AMB's windows and wherever the last press was not on the canvas. Off in
 * Settings -> Look & Interaction (a per-viewer switch in localStorage); the node's right-click menu offers the same.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { recordCanvasStep } from './canvas_history.js';
import { findRoles } from './canvas_roles.js';
import { validateWires } from './canvas_wiring.js';
import { familyOfRefs } from './cast_cards.js';
import { modelSlots, pathOf } from './combo_cards.js';
import { missingTypes } from './combo_slots.js';
import { detachedGroup } from './combo_structure.js';
import { mainModelLoaders, planLoraInsertion } from './graph_splice.js';
import { newNode, planGroup, putPlan } from './mcp_canvas_edit.js';
import { entryFamily } from './model_bases.js';
import { modelIndex, modelInFolder } from './model_names.js';
import { canvasPoint } from './notebook_canvas.js';
import { goTogether, isWhole, planCombo, planWhole } from './tab_combos.js';
import { isSampler, place, planJoin, planLora, planMissing, planStart, plansNext, samplerOf, takesClip } from './tab_plan.js';
import { calledNode, openGhost } from './tab_ghost.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const KEY = 'anomalous_tab_complete';
const MAX_ROWS = 7;
const FOLLOW = 4; // of them, what usually comes next
const COMBOS = 3; // and the user's own
const WIRES = 200; // a combo can be a whole workflow
const LIST = 380; // room for the list left of what begins at an empty place
let session = null;
let pressed = null; // where on the canvas the last press was; null when it was elsewhere

export const tabCompleteOn = () => localStorage.getItem(KEY) !== 'false';
export const setTabComplete = on => localStorage.setItem(KEY, String(on));

const graphNow = () => app.canvas?.graph || app.graph;
const stamp = g => `${g._nodes?.length}:${g.state?.lastLinkId ?? g.last_link_id}:${g._links?.size ?? Object.keys(g.links || {}).length}`;
const make = (type) => {
    try {
        return newNode(type);
    } catch (error) {
        console.warn('[AMB] Tab:', error);
        return null;
    }
};

function close(view) {
    if (!session) return;
    session.abort.abort();
    session.ghost.close(view);
    session = null;
}

const typesOf = sockets => [...new Set((sockets || []).filter(socket => !socket.widget).map(socket => String(socket.type)))].slice(0, 8).join(',');

async function read(query, signal) {
    const response = await fetch(`/anomalous/next_nodes?${new URLSearchParams(query)}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

/** What the server says of `node`: what follows it, what feeds the inputs, the pieces that can run here, the user's combos that may go there. */
async function ask(g, node, pieces, signal) {
    const roles = (() => { try { return findRoles(g, samplerOf(g, node).sampler?.id); } catch { return {}; } })();
    const loaders = mainModelLoaders(g);
    const loader = roles.loader || (loaders.length === 1 ? loaders[0] : null);
    const box = loader?.widgets?.find(widget => ['ckpt_name', 'unet_name'].includes(widget.name));
    const main = typeof box?.value === 'string' && box.value ? { file: box.value, folder: box.name === 'ckpt_name' ? 'checkpoints' : 'diffusion_models' } : null;
    const data = await read({ node: node.type, gives: typesOf(node.outputs), takes: typesOf(node.inputs), ...(main && { model: main.file, loader: loader.type }),
        ...(pieces.length && { pieces: pieces.join(',') }) }, signal);
    return { ...data, main };
}

/** The list of the models on this PC, for what is said of a combo's; null when it cannot be read. */
const models = combos => (combos?.length ? modelIndex().catch(() => null) : null);

/** `combo`'s nodes off the canvas, or null when they cannot be made. */
function groupOf(combo) {
    try {
        return detachedGroup(combo.structure, combo.values);
    } catch (error) {
        console.warn('[AMB] Tab: this combo cannot be made:', combo.name, error);
        return null;
    }
}

/** The row for `combo`, `plan` being where it goes; `index`: the models here. */
function comboRow(combo, plan, index, base = '') {
    const gone = index ? modelSlots(combo).filter(model => !modelInFolder(index, pathOf(model), model.type)).length : 0;
    return { name: combo.name, note: base ? t('tabNoteComboFor', { base }) : t('tabNoteCombo'), hint: gone ? t('tabComboModels', { count: gone }) : '', checked: true, plan: () => plan };
}

/** The user's combos that go at `node`, the newest first, a few in all: `rows`, `others` made for another base model than the canvas's, one `lacking` a pack. */
function combosAt(g, node, data, index) {
    const familyOf = (folder, file) => entryFamily(index && modelInFolder(index, file, folder));
    const canvas = data.main ? familyOf(data.main.folder, data.main.file) : '';
    const rows = [], others = [], lacking = [];
    for (const combo of data.combos || []) {
        if (rows.length === COMBOS) break;
        const base = familyOfRefs(modelSlots(combo).map(model => [model.type, pathOf(model)]), familyOf), fits = goTogether(canvas, base);
        const packs = missingTypes(combo.structure);
        if (packs.length) {
            if (combo.structure.open?.length) lacking.push({ name: combo.name, note: t('tabNoteLacks'), lacks: t('tabLacksPack', { names: [...new Set(packs.map(item => item.pack || item.type))].join(t('tabAnd')) }) });
            continue;
        }
        const group = groupOf(combo);
        try {
            const plan = group && planCombo(g, node, combo.structure, group);
            if (plan) (fits ? rows : others).push(comboRow(combo, { ...plan, wires: validateWires(g, plan.wires, false, WIRES) }, index, fits ? '' : base));
        } catch (error) {
            console.warn('[AMB] Tab: this combo does not go here:', combo.name, error);
        }
    }
    return { rows, others: others.slice(0, COMBOS - rows.length), lacking: lacking.slice(0, 1) };
}

/** The ready pieces that go with `node`: the picture's side of a sampler takes an upscale, the prompt's a ControlNet. */
function piecesFor(g, node) {
    const { sampler, side } = samplerOf(g, node);
    if (!sampler) return { sampler, names: [] };
    const names = [];
    if (side !== 'before' && (() => { try { return findRoles(g, sampler.id).save; } catch { return null; } })()) names.push('upscale');
    if (side !== 'after') names.push('control_pose', 'control_depth');
    return { sampler, names };
}

/** Where a LoRA goes from `node`: after a model's loader or a LoRA, before a sampler. */
function loraWay(g, node) {
    const way = planLoraInsertion(g, node, isSampler(node) ? 'before' : 'after');
    return way.supported && (way.direction === 'before' || !(node.outputs || []).some(output => output.type === 'LATENT')) ? way : null;
}

/** Where that LoRA goes; its name is picked once it is put, so none stands in its box yet. */
function planLoraHere(g, node, way) {
    const plan = planLora(g, node, takesClip(g, node) ? way : planLoraInsertion(g, node, way.direction, { textEncoder: false }), make);
    const name = plan?.nodes.lora.widgets?.find(widget => widget.name === 'lora_name');
    return name ? { ...plan, values: { lora: [[name, t('tabPickLora')]] } } : plan;
}

/** The medium a node type names, when it is no still picture (the types' names are never translated, their categories are). */
const medium = type => /video|audio|3d/i.exec(type)?.[0].toLowerCase();

/** `rows` with the nodes for a video, a sound or a 3D model last, unless the canvas is about one: most templates are for video. */
function fitting(g, rows) {
    const here = new Set(g._nodes.map(node => medium(node.type)));
    return [...rows].sort((a, b) => !here.has(medium(a.node)) - !here.has(medium(b.node)));
}

const newNames = plan => Object.values(plan.nodes).map(calledNode);

/** A ready piece on the sampler: a ControlNet stands before it, with its picture for the user to choose; an upscale after. */
function planPiece(g, piece, sampler) {
    const control = piece.name.startsWith('control');
    return { hint: control ? t('tabPickPicture') : '', done: control ? t('tabPickPictureNow') : '', plan: async () => {
        const plan = await planGroup(g, { nodes: piece.nodes, roles: piece.roles, near: sampler, replace: true });
        const made = Object.values(plan.nodes);
        return control ? { ...place(g, plan, sampler, { left: true }), focus: made.find(node => node.type === 'LoadImage') } : { ...plan, focus: made.at(-1) };
    } };
}

/** `rows` with those of one name told apart by their node's type. */
const apart = rows => rows.map(row => (row.type && rows.some(other => other !== row && other.name === row.name) ? { ...row, name: `${row.name} (${row.type})` } : row));

/**
 * The choices for `node`: [{name, note, plan() (or a promise of it), run?, hint?, done?}], the likeliest first; last those that lack
 * something here ({name, note, lacks}), which alone are no choice.
 */
function choicesFor(g, node, data, sampler, browser, index) {
    const language = window.anomalous_browser_lang === 'zh' ? 'zh' : 'en';
    const missing = planMissing(g, node, data, make);
    const join = planJoin(g, node, data, make);
    // After a save or a preview comes nothing, unless the user has the habit.
    const ends = node.constructor?.nodeData?.output_node;
    const after = Object.fromEntries(Object.entries(data.after || {}).map(([type, rows]) => [type, fitting(g, ends ? rows.filter(row => row.own) : rows)]));
    const next = plansNext(g, node, { ...data, after }, make);
    const way = loraWay(g, node);
    const combos = combosAt(g, node, data, index);
    const names = missing && newNames(missing);
    const first = [
        missing && { name: names.length ? t('tabMissing', { names: [...new Set(names)].join(t('tabAnd')) }) : t('tabMissingWires'), note: t('tabNoteMissing'), plan: () => missing },
        join && { name: t('tabJoin', { name: calledNode(join.focus) }), note: t('tabNoteJoin'), plan: () => join },
    ].filter(Boolean);
    const follow = next.filter(row => !way || !/^LoraLoader/.test(row.type)).slice(0, FOLLOW).map(row => ({ busy: row.busy, type: row.type, name: nameOf(row.type), note: t(row.own ? 'tabNoteOwn' : 'tabNoteOfficial'), plan: row.plan }));
    const pieces = [
        way && { name: t('tabLora'), note: t('tabNoteLora'), plan: () => planLoraHere(g, node, way), run: () => browser()?.openLoraInsertionPicker(node, way.direction) },
        ...(data.pieces || []).filter(piece => !piece.lacks).map(piece => ({ name: piece.title[language], note: t('tabNotePiece'), checked: true, ...planPiece(g, piece, sampler) })),
    ].filter(Boolean);
    const lacking = [...combos.lacking, ...(data.pieces || []).filter(piece => piece.lacks).map(piece => ({ name: piece.title[language], note: t('tabNoteLacks'),
        lacks: piece.lacks === 'model' ? t(`tabLacks_${piece.name}`) : t('tabLacksPack', { names: piece.lacks.join(t('tabAnd')) }) }))];
    // A line that goes on already wants a piece put in; one that ends here wants the next node.
    const can = [...first, ...combos.rows, ...follow.filter(row => !row.busy), ...pieces, ...follow.filter(row => row.busy), ...combos.others].slice(0, MAX_ROWS);
    return can.length ? apart([...can, ...lacking].slice(0, Math.max(can.length, MAX_ROWS))) : [];
}

/** The choices for an empty place, `anchor`: the user's combos that wait for nothing, whole workflows first, then a node to begin with. */
function choicesHere(g, anchor, data, index) {
    const groups = (data.combos || []).filter(combo => !missingTypes(combo.structure).length).flatMap((combo) => {
        const group = groupOf(combo);
        return group ? [{ combo, group, whole: isWhole(group) }] : [];
    }).sort((a, b) => b.whole - a.whole).slice(0, FOLLOW);
    return [...groups.map(({ combo, group }) => comboRow(combo, planWhole(g, anchor, combo.structure, group), index)),
        ...data.start.map(({ node, own }) => ({ name: nameOf(node), note: t(own ? 'tabNoteStartOwn' : 'tabNoteStart'), checked: true, plan: () => planStart(g, node, anchor, data, make) }))];
}

const nameOf = type => calledNode({ type, title: LiteGraph.registered_node_types[type]?.title });

async function point(index) {
    const own = session;
    if (!own?.choices.length || index === own.at) return;
    own.at = index;
    const choice = own.choices[index];
    if (choice.lacks) return own.ghost.show(index, null, choice.lacks, false);
    try {
        choice.made ??= await choice.plan();
        if (choice.made && !choice.checked) choice.made = { ...choice.made, wires: validateWires(own.g, choice.made.wires) };
        choice.checked = true;
    } catch (error) {
        console.warn('[AMB] Tab: this one does not go here:', error);
        choice.made = null;
    }
    if (session !== own || own.at !== index) return;
    if (!choice.made) { // it does not fit after all: the list goes on without it
        own.choices.splice(index, 1);
        own.at = -1;
        if (!own.choices.length) return nothing();
        own.ghost.choices(own.choices);
        return point(Math.min(index, own.choices.length - 1));
    }
    const open = [...new Set((choice.made.open || []).map(item => item.input))];
    own.ghost.show(index, choice.made, open.length ? t('tabOpen', { names: open.join(t('tabAnd')) }) : choice.hint);
}

function nothing() {
    close();
    showWorkbenchToast(t('tabNothing'));
}

/** Opens the list at `anchor` (`node`, or a place) with what `gather(signal)` finds: a function that makes the choices of it. */
async function begin(g, node, anchor, browser, gather) {
    close();
    const own = session = { g, node, browser, stamp: stamp(g), choices: [], at: -1, abort: new AbortController(),
        ghost: openGhost(anchor, { onPick: index => void point(index).then(put), onPoint: index => void point(index) }) };
    try {
        const choices = await gather(own.abort.signal);
        if (session !== own) return;
        own.choices = choices();
    } catch (error) {
        if (session !== own) return;
        console.warn('[AMB] Tab: could not look up what comes next:', error);
        close();
        showWorkbenchToast(t('tabFailed'));
        return;
    }
    if (!own.choices.length) return nothing();
    own.ghost.choices(own.choices);
    await point(0);
}

/** Offers what comes after `node`; `browser()` gives AMB's window, for the LoRA picker. */
export async function startTabComplete(node, browser) {
    const g = graphNow();
    if (!g || node.graph !== g) return;
    const { sampler, names } = piecesFor(g, node);
    await begin(g, node, node, browser, async (signal) => {
        const data = await ask(g, node, names, signal), index = await models(data.combos);
        return () => choicesFor(g, node, data, sampler, browser, index);
    });
}

/** Offers what to begin with at `place` ([x, y] on the canvas), no node being picked. */
async function startHere(place, browser) {
    const g = graphNow(), anchor = { pos: [place[0] - LIST, place[1]], size: [LIST, 0] };
    if (!g) return;
    await begin(g, null, anchor, browser, async (signal) => {
        const data = await read({ start: 1 }, signal), index = await models(data.combos);
        return () => choicesHere(g, anchor, data, index);
    });
}

/** Puts the chosen plan on the canvas and picks its node; the LoRA's place opens the picker instead. */
function put() {
    const own = session;
    const choice = own?.choices[own.at];
    if (!choice?.made) return; // still being worked out
    if (graphNow() !== own.g || (own.node && own.node.graph !== own.g) || stamp(own.g) !== own.stamp) {
        close();
        showWorkbenchToast(t('tabChanged'));
        return;
    }
    if (choice.run) {
        close();
        choice.run();
        return;
    }
    const owner = own.browser?.();
    owner?.startCanvasActivity?.();
    try {
        putPlan(own.g, choice.made);
    } catch (error) {
        console.warn('[AMB] Tab: could not put it on the canvas:', error);
        close();
        showWorkbenchToast(t('tabFailed'));
        return;
    }
    close({ kept: true });
    own.g.setDirtyCanvas?.(true, true);
    recordCanvasStep(app);
    owner?.flushCanvasActivity?.();
    app.canvas.selectNodes?.([choice.made.focus]);
    if (choice.done) showWorkbenchToast(choice.done);
}

const isText = target => target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '');
const inCanvas = target => target === app.canvas?.canvas || Boolean(target?.closest?.('.graph-canvas-container, .graph-canvas-panel, [data-node-id]'));

function onKey(event) {
    if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
    const take = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (session) {
        const { at, choices } = session;
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key] || (event.key === 'Tab' && event.shiftKey ? -1 : 0);
        if (step) {
            take();
            if (choices.length) void point((at + step + choices.length) % choices.length);
        } else if (event.key === 'Tab' || event.key === 'Enter') {
            take();
            if (!event.repeat) put();
        } else if (event.key === 'Escape') {
            take();
            close();
        } else if (event.key !== 'Shift') close();
        return;
    }
    if (event.key !== 'Tab' || event.shiftKey || event.repeat || !pressed || !tabCompleteOn() || isText(event.target) || isText(document.activeElement)) return;
    const picked = Object.values(app.canvas?.selected_nodes || {});
    if (!picked.length && !app.canvas?.selectedItems?.size) {
        take();
        void startHere(canvasPoint(pressed), watching);
    } else if (picked.length === 1 && picked[0].graph) {
        take();
        void startTabComplete(picked[0], watching);
    }
}

let watching = null;

/** Listens for Tab on the canvas from now on. */
export function watchTabComplete(browser) {
    if (watching) return;
    watching = browser;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', (event) => {
        if (session?.ghost.list.contains(event.target)) return;
        pressed = inCanvas(event.target) ? { clientX: event.clientX, clientY: event.clientY } : null;
        close({ still: true }); // what is pressed stays under the pointer
    }, true);
}

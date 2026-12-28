/**
 * Tab on the canvas: with one node picked, Tab offers what usually comes next (a VAE decode after a sampler),
 * its missing inputs, and ready pieces (a LoRA, an upscale, a ControlNet), drawn beside it as they will stand
 * (tab_ghost.js); Tab again puts the chosen one on, wired, as one Ctrl+Z step, and picks the new node, so the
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
import { mainModelLoaders, planLoraInsertion } from './graph_splice.js';
import { newNode, planGroup, putPlan } from './mcp_canvas_edit.js';
import { isSampler, place, planJoin, planLora, planMissing, plansNext, samplerOf } from './tab_plan.js';
import { calledNode, openGhost } from './tab_ghost.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const KEY = 'anomalous_tab_complete';
const MAX_ROWS = 7;
const FOLLOW = 4; // of them, what usually comes next
let session = null;
let onCanvas = false; // the last press was on the canvas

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

/** What the server says of `node`: what follows it, what feeds the inputs, the pieces that can run here. */
async function ask(g, node, pieces, signal) {
    const roles = (() => { try { return findRoles(g, samplerOf(g, node).sampler?.id); } catch { return {}; } })();
    const loaders = mainModelLoaders(g);
    const loader = roles.loader || (loaders.length === 1 ? loaders[0] : null);
    const model = loader?.widgets?.find(widget => ['ckpt_name', 'unet_name'].includes(widget.name))?.value;
    const query = new URLSearchParams({ node: node.type, gives: [...new Set((node.outputs || []).map(output => String(output.type)))].slice(0, 8).join(',') });
    if (typeof model === 'string' && model) { query.set('model', model); query.set('loader', loader.type); }
    if (pieces.length) query.set('pieces', pieces.join(','));
    const response = await fetch(`/anomalous/next_nodes?${query}`, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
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
    const plan = planLora(g, node, way, make);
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

/** The choices for `node`: [{name, note, plan() (or a promise of it), run?, hint?, done?}], the likeliest first; last those that lack something here ({name, note, lacks}). */
function choicesFor(g, node, data, sampler, browser) {
    const language = window.anomalous_browser_lang === 'zh' ? 'zh' : 'en';
    const missing = planMissing(g, node, data, make);
    const join = planJoin(g, node, data, make);
    // After a save or a preview comes nothing, unless the user has the habit.
    const ends = node.constructor?.nodeData?.output_node;
    const after = Object.fromEntries(Object.entries(data.after || {}).map(([type, rows]) => [type, fitting(g, ends ? rows.filter(row => row.own) : rows)]));
    const next = plansNext(g, node, { ...data, after }, make);
    const way = loraWay(g, node);
    const names = missing && newNames(missing);
    const first = [
        missing && { name: names.length ? t('tabMissing', { names: [...new Set(names)].join(t('tabAnd')) }) : t('tabMissingWires'), note: t('tabNoteMissing'), plan: () => missing },
        join && { name: t('tabJoin', { name: calledNode(join.focus) }), note: t('tabNoteJoin'), plan: () => join },
    ].filter(Boolean);
    const follow = next.filter(row => !way || !/^LoraLoader/.test(row.type)).slice(0, FOLLOW).map(row => ({ busy: row.busy, name: nameOf(row.type), note: t(row.own ? 'tabNoteOwn' : 'tabNoteOfficial'), plan: row.plan }));
    const pieces = [
        way && { name: t('tabLora'), note: t('tabNoteLora'), plan: () => planLoraHere(g, node, way), run: () => browser()?.openLoraInsertionPicker(node, way.direction) },
        ...(data.pieces || []).filter(piece => !piece.lacks).map(piece => ({ name: piece.title[language], note: t('tabNotePiece'), checked: true, ...planPiece(g, piece, sampler) })),
    ].filter(Boolean);
    const lacking = (data.pieces || []).filter(piece => piece.lacks).map(piece => ({ name: piece.title[language], note: t('tabNoteLacks'),
        lacks: piece.lacks === 'model' ? t(`tabLacks_${piece.name}`) : t('tabLacksPack', { names: piece.lacks.join(t('tabAnd')) }) }));
    // A line that goes on already wants a piece put in; one that ends here wants the next node.
    const can = [...first, ...follow.filter(row => !row.busy), ...pieces, ...follow.filter(row => row.busy)].slice(0, MAX_ROWS);
    return [...can, ...lacking].slice(0, Math.max(can.length, MAX_ROWS));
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

/** Offers what comes after `node`; `browser()` gives AMB's window, for the LoRA picker. */
export async function startTabComplete(node, browser) {
    close();
    const g = graphNow();
    if (!g || node.graph !== g) return;
    const { sampler, names } = piecesFor(g, node);
    const own = session = { g, node, browser, stamp: stamp(g), choices: [], at: -1, abort: new AbortController(),
        ghost: openGhost(node, { onPick: index => void point(index).then(put), onPoint: index => void point(index) }) };
    try {
        const data = await ask(g, node, names, own.abort.signal);
        if (session !== own) return;
        own.choices = choicesFor(g, node, data, sampler, browser);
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

/** Puts the chosen plan on the canvas and picks its node; the LoRA's place opens the picker instead. */
function put() {
    const own = session;
    const choice = own?.choices[own.at];
    if (!choice?.made) return; // still being worked out
    if (graphNow() !== own.g || own.node.graph !== own.g || stamp(own.g) !== own.stamp) {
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
    if (event.key !== 'Tab' || event.shiftKey || event.repeat || !onCanvas || !tabCompleteOn() || isText(event.target) || isText(document.activeElement)) return;
    const picked = Object.values(app.canvas?.selected_nodes || {});
    if (picked.length !== 1 || !picked[0].graph) return;
    take();
    void startTabComplete(picked[0], watching);
}

let watching = null;

/** Listens for Tab on the canvas from now on. */
export function watchTabComplete(browser) {
    if (watching) return;
    watching = browser;
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', (event) => {
        if (session?.ghost.list.contains(event.target)) return;
        onCanvas = inCanvas(event.target);
        close({ still: true }); // what is pressed stays under the pointer
    }, true);
}

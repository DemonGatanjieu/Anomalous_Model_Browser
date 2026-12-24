/**
 * Combos with a node structure (combo_structure.js), on the Combos page: saving the canvas's
 * picked nodes as one (a dialog listing what is kept and its slots, which can be renamed or
 * dropped), its editor (models, LoRAs and prompts in the order they flow: a model chosen from
 * that slot's models folder, filtered by base model, with its node's saved values shown; a text
 * box; then a disclosure for the original nodes, their saved values and the inputs to wire after
 * it is put down), and "New" offering the default combo (also with each installed third-party
 * LoRA node, lora_nodes.js), the picked nodes, or the structure of a combo already saved. The canvas's node menu has "Save as combo" too
 * (browser_entry.js). Putting one on the canvas is notebook_canvas.js.
 */

import { app } from '../../../scripts/app.js';
import { supportedLocales, translate as t } from './locales.js';
import { STRUCTURED, chainOrder, fixedNodes, missingTypes, structureKey, structureSummary } from './combo_slots.js';
import { captureStructure } from './combo_structure.js';
import { installedLoraNodes } from './lora_nodes.js';
import { freeComboName, listCombos } from './image_keep.js';
import { anomalousAlert, anomalousPrompt } from './ui_dialog.js';
import { typeLabel } from './ui_model_types.js';
import { showTranslation, translationTarget } from './ui_translation_peek.js';

import { copyPrompt, ingredientName, fillCover, localState, modelPath as modelRel, inputRole } from './ui_combo_recipe.js';
import { modelIndex, modelInFolder, valueLabel } from './model_names.js';
import { button, el } from './ui_dom.js';
import { scheduleComboSave } from './ui_notebooks.js';

const FIXED_MAX_CHARS = 40; // longer saved values are not listed beside a model
// Slot names by models folder; other folders use the models page's name.
const SLOT_NAMES = { diffusion_models: 'comboSlotMainModel', checkpoints: 'comboSlotMainModel', unet: 'comboSlotMainModel',
    text_encoders: 'comboSlotTextEncoder', clip: 'comboSlotTextEncoder' };
// Saved values shown beside a model, named by their box ("strength_02", "lora_3_clip_strength", "model_weight_1"…).
const FIXED_NAMES = [
    [/^(lora_)?strength_?clip$|^lora_(\d+_)?clip_strength$|^clip_weight_\d+$|^strength_clip_\d+$/i, 'comboFixedClipStrength'],
    [/^(lora_)?strength(_?model)?(_\d+)?$|^lora_(\d+_)?(model_)?strength$|^model_weight_\d+$/i, 'comboFixedStrength'],
    [/^weight_dtype$/i, 'comboFixedDtype'], [/^type$/i, 'comboFixedType'], [/^device$/i, 'comboFixedDevice'],
    [/^on$/i, 'comboFixedSwitch'],
];
const FIXED_SHOWN = 4; // more saved values fold behind "+N"
const numberIn = (name) => { const found = String(name).match(/(\d+)(?!.*\d)/); return found ? Number(found[1]) : null; };
// A model without a cover shows its kind in the empty frame.
const SHORT_TYPES = { loras: 'LoRA', vae: 'VAE', text_encoders: 'CLIP', clip: 'CLIP', clip_vision: 'CLIP-V', diffusion_models: 'UNet',
    unet: 'UNet', checkpoints: 'CKPT', controlnet: 'CN', upscale_models: 'UP' };

const fileName = (value) => String(value || '').split(/[\\/]/).pop();
const isNone = (value) => /^\s*(none)?\s*$/i.test(String(value ?? ''));
const sameRel = (a, b) => String(a || '').replace(/\\/g, '/') === String(b || '').replace(/\\/g, '/');
const escapeRe = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shortType = (folder) => SHORT_TYPES[folder] || '';

/** A slot's default name: the model type ("LoRA 2") or the prompt's role. */
export function slotLabel({ kind, folder, index, role }) {
    if (kind === 'text') return t(role === 'negative' ? 'comboSlotNegative' : role === 'positive' ? 'comboSlotPositive' : 'comboSlotText');
    const name = SLOT_NAMES[folder] ? t(SLOT_NAMES[folder]) : folder ? typeLabel({ type: folder }) : t('comboSlotModel');
    return index ? `${name} ${index}` : name;
}

/** Whether a slot still has a name made for it (now, in another language or by an older version), not one the user gave. */
function isDefaultLabel(slot) {
    const label = String(slot.label || '').trim();
    if (!label || label === slot.widget) return true;
    // A combo kept with English names shows Chinese ones in Chinese ("Main model" is 主模型), and back.
    const keys = slot.kind === 'text' ? ['comboSlotPositive', 'comboSlotNegative', 'comboSlotText'] : [SLOT_NAMES[slot.folder], 'comboSlotModel'];
    const made = supportedLocales.flatMap(locale => keys.filter(Boolean).map(key => t(key, {}, locale)));
    if (slot.kind === 'text') return made.includes(label);
    const names = [...made, slotLabel({ kind: 'model', folder: slot.folder }), slot.folder ? typeLabel({ type: slot.folder }) : t('comboSlotModel')];
    return names.some(name => new RegExp(`^${escapeRe(name)}( \\d+)?$`).test(label));
}

// A saved value worth showing (short, not empty or a plain default), and how it reads ("强度 0.85").
const showable = ([, value]) => value !== null && value !== '' && !/^(default|none)$/i.test(String(value)) && String(value).length <= FIXED_MAX_CHARS;
const valueText = ([name, value]) => {
    const known = FIXED_NAMES.find(([pattern]) => pattern.test(name));
    return `${known ? t(known[1]) : name} ${value}`;
};

/**
 * The saved values shown on `slot`'s row: the short ones of its node, without slots and plain
 * defaults. On a node with several models a value goes to the row with its number
 * (strength_02 → lora_02); one without a number goes to the node's first model row, one whose
 * row is no slot is not shown.
 */
function fixedValues(node, slots, slot) {
    const own = slots.filter(item => item.node === node?.key);
    const models = own.filter(item => item.kind === 'model');
    const taken = new Set(own.map(item => item.widget));
    const rowOf = (name) => {
        if (models.length < 2 || numberIn(name) === null) return models[0];
        return models.find(item => numberIn(item.widget) === numberIn(name));
    };
    // A Power Lora Loader's row holds its own strength and switch (combo_structure.js).
    const row = slot.field ? node?.rows?.[numberIn(slot.widget) - 1] : null;
    const ofRow = row ? [['strength', row.strength], ...(row.strengthTwo === null ? [] : [['strength_clip', row.strengthTwo]]),
        ...(row.on ? [] : [['on', t('comboFixedOff')]])] : [];
    return [...ofRow, ...(node?.widgets || []).filter(entry => !taken.has(entry[0]) && rowOf(entry[0]) === slot)].filter(showable).map(valueText);
}

/** Saved values as chips, the first few shown and the rest behind "+N". */
function chipLine(values) {
    const line = el('span', 'anomalous-structure-fixed');
    line.title = t('comboFixedHint');
    line.append(...values.slice(0, FIXED_SHOWN).map(text => el('span', 'anomalous-structure-chip', text)));
    if (values.length > FIXED_SHOWN) {
        const more = button('anomalous-structure-chip is-more', `+${values.length - FIXED_SHOWN}`, () => {
            more.replaceWith(...values.slice(FIXED_SHOWN).map(text => el('span', 'anomalous-structure-chip', text)));
        });
        line.append(more);
    }
    return line;
}

/** The inputs that links from unpicked nodes fed, to wire after the structure is put down. */
function openInputs(structure) {
    const nodeOf = new Map((structure?.nodes || []).map(item => [item.key, item]));
    return (structure?.open || []).map((input) => {
        const node = nodeOf.get(input.node);
        return t('comboOpenInput', { node: node?.title || node?.name || node?.type || '', input: input.name, type: input.type });
    });
}

/** An overlay with `dialog` in it; Esc or a click beside it calls `onClose`. */
function overlay(dialog, onClose) {
    const back = el('div', 'anomalous-dialog-overlay');
    back.append(dialog);
    const close = () => {
        back.remove();
        document.removeEventListener('keydown', onKey, true);
        onClose?.();
    };
    const onKey = (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
    };
    back.onclick = (event) => { if (event.target === back) close(); };
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    return close;
}

async function saveAndOpen(owner, note) {
    owner.currentNotebook = note;
    if (!(await owner.saveCurrentNotebook())) return;
    owner.show?.(); // from the canvas's menu the browser may be closed
    await owner.openCombo(note);
}

/** The nodes a canvas menu acts on: the picked ones when the node is one of them, else that node. */
export function menuNodes(node) {
    const picked = Object.values(app.canvas?.selected_nodes || {});
    return picked.includes(node) ? picked : [node];
}

/** Whether a combo could keep any of these nodes (any but subgraphs). */
export function hasComboNodes(nodes) {
    return nodes.some(node => !node.isSubgraphNode?.());
}

/** Saves the canvas's picked nodes (or `nodes`, from the canvas menu) as a new combo, after a dialog showing what is kept. */
export async function saveSelectionAsCombo(owner, nodes = null, { name: wanted = '', title = t('comboFromSelectionTitle'), saved = null } = {}) {
    const picked = nodes || Object.values(app.canvas?.selected_nodes || {});
    if (!picked.length) {
        await anomalousAlert(t('comboFromSelectionNone'));
        return;
    }
    let captured;
    try {
        captured = await captureStructure(picked, { labelFor: slotLabel });
    } catch (error) {
        console.error('[AMB] Combo: reading the picked nodes failed.', error);
        await anomalousAlert(t('comboFromSelectionFailed'));
        return;
    }
    const { structure, values, dropped } = captured;
    if (!structure) {
        await anomalousAlert(t('comboFromSelectionNothing', { count: dropped.length }));
        return;
    }
    const name = freeComboName(wanted || t('comboStructureName'), await listCombos());

    const dialog = el('div', 'anomalous-structure-dialog');
    dialog.setAttribute('role', 'dialog');
    const nameInput = el('input', 'anomalous-structure-name');
    nameInput.value = name;
    dialog.append(el('h3', 'anomalous-structure-title', title), nameInput,
        el('p', 'anomalous-structure-note', t('comboFromSelectionKept', { count: structure.nodes.length, nodes: structureSummary(structure) })));
    if (dropped.length) {
        dialog.append(el('p', 'anomalous-structure-note is-muted', t('comboFromSelectionDropped', {
            count: dropped.length, nodes: dropped.map(node => node.title || node.type).join(t('listSeparator')),
        })));
    }
    const open = openInputs(structure);
    if (open.length) dialog.append(el('p', 'anomalous-structure-note is-muted', t('comboFromSelectionOpen', { inputs: open.join(t('listSeparator')) })));
    const rows = el('div', 'anomalous-structure-slots');
    const choices = structure.slots.map((slot) => {
        const row = el('label', 'anomalous-structure-slot');
        const keep = el('input');
        keep.type = 'checkbox';
        // An empty row of a stack node (a LoRA stack's ten rows) is no slot unless ticked.
        keep.checked = !(slot.optional && isNone(values[slot.id]));
        const label = el('input', 'anomalous-structure-slot-label');
        label.value = slot.label;
        const node = structure.nodes.find(item => item.key === slot.node);
        const where = `${node?.title || node?.name || node?.type || ''} · ${slot.widget}`;
        const now = slot.kind === 'model' ? fileName(values[slot.id]) || t('comboSlotEmpty') : String(values[slot.id] || '').slice(0, 60) || t('comboSlotEmpty');
        const detail = el('span', 'anomalous-structure-slot-where', where + ' — ');
        detail.append(slot.kind === 'model' && !isNone(values[slot.id]) ? ingredientName(values[slot.id], slot.folder) : now);
        row.append(keep, label, detail);
        rows.append(row);
        return { slot, keep, label };
    });
    if (structure.slots.length) dialog.append(el('p', 'anomalous-structure-note', t('comboFromSelectionSlots')), rows);
    else dialog.append(el('p', 'anomalous-structure-note is-muted', t('comboFromSelectionNoSlots')));

    const footer = el('div', 'anomalous-structure-footer');
    const close = overlay(dialog);
    footer.append(button('anomalous-scan-secondary', t('dialogCancel'), close), button('anomalous-scan-primary', t('comboFromSelectionSave'), async () => {
        const kept = choices.filter(choice => choice.keep.checked);
        const slots = kept.map(({ slot, label }) => ({ ...slot, label: label.value.trim() || slot.label }));
        const keptValues = Object.fromEntries(slots.map(slot => [slot.id, values[slot.id]]));
        const models = slots.filter(slot => slot.kind === 'model' && !isNone(keptValues[slot.id]));
        const index = await modelIndex().catch(() => null);
        const covers = Object.fromEntries(models.map(slot => [slot.id, modelInFolder(index, keptValues[slot.id], slot.folder)?.preview_url || '']));
        const finalName = freeComboName(nameInput.value.trim() || name, await listCombos());
        close();
        const note = {
            filename: `${finalName}.json`, name: finalName,
            data: { name: finalName, kind: STRUCTURED, structure: { ...structure, slots }, values: keptValues, covers },
        };
        // `saved(name)`: the caller stays where it is (the pose library) and says it; else the combo opens.
        if (!saved) return saveAndOpen(owner, note);
        if (await owner.saveCurrentNotebook(note)) saved(finalName);
        else await anomalousAlert(t('comboSaveFailed'));
    }));
    dialog.append(footer);
    nameInput.focus();
    nameInput.select();
}

/** The models of a folder type, from every models folder of that type. */
async function modelsOf(folder) {
    try {
        const response = await fetch('/anomalous/type_models?' + new URLSearchParams({ type: folder, all_roots: '1' }));
        return (await response.json()).models || [];
    } catch {
        return [];
    }
}

/** Picks a model for `slot`: its folder's models with their covers, by base model and name. Resolves { rel, cover } or null. */
function pickModel(slot, current) {
    return new Promise((resolve) => {
        const dialog = el('div', 'anomalous-structure-dialog is-picker');
        const search = el('input', 'anomalous-structure-search');
        search.type = 'search';
        search.placeholder = t('comboPickSearch');
        const bases = el('div', 'anomalous-structure-bases');
        const grid = el('div', 'anomalous-structure-models');
        grid.append(el('p', 'anomalous-structure-note', t('loading')));
        dialog.append(el('h3', 'anomalous-structure-title', t('comboPickTitle', { slot: slot.label })), search, bases, grid);
        let done = false;
        const finish = (value) => {
            if (done) return;
            done = true;
            close();
            resolve(value);
        };
        const close = overlay(dialog, () => finish(null));
        modelsOf(slot.folder).then((models) => {
            if (done) return;
            const baseOf = (model) => String(model.metadata?.baseModel || '').trim();
            const known = [...new Set(models.map(baseOf).filter(Boolean))].sort();
            let base = baseOf(models.find(model => sameRel(modelRel(model), current)) || {}) || '';
            const draw = () => {
                bases.replaceChildren(...['', ...known].map(name => {
                    const chip = button(`anomalous-structure-base${name === base ? ' is-active' : ''}`, name || t('comboPickAllBases'), () => {
                        base = name;
                        draw();
                    });
                    return chip;
                }));
                const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
                const shown = models.filter(model => (!base || baseOf(model) === base)
                    && words.every(word => `${model.filename} ${model.metadata?.custom_name || ''} ${model.metadata?.name || ''}`.toLowerCase().includes(word)));
                grid.replaceChildren(...shown.map((model) => {
                    const card = button(`anomalous-structure-model${sameRel(modelRel(model), current) ? ' is-current' : ''}`, '', () => {
                        finish({ rel: modelRel(model), cover: model.preview_url || '' });
                    });
                    const thumb = el('div', 'anomalous-structure-thumb');
                    fillCover(thumb, model.preview_url, null, shortType(slot.folder));
                    card.append(thumb, ingredientName(modelRel(model), slot.folder, model.metadata, 'anomalous-structure-model-name'));
                    // Base model and folder: two files of one name in different folders are told apart.
                    const folder = String(model.subfolder || '').replace(/^\/+|\/+$/g, '');
                    const facts = [baseOf(model), folder].filter(Boolean).join(' · ');
                    if (facts) card.append(el('span', 'anomalous-structure-model-base', facts));
                    card.title = modelRel(model);
                    return card;
                }));
                if (!shown.length) grid.append(el('p', 'anomalous-structure-note', t(models.length ? 'comboPickNoMatch' : 'comboPickNone')));
            };
            search.oninput = draw;
            draw();
            search.focus();
        });
    });
}

/** The editor of a combo with a structure: models, LoRAs and prompts in the order they flow, and what the structure needs. */
export function renderStructuredCombo(owner, host, note, toolbar) {
    const data = note.data;
    data.values ||= {};
    data.covers ||= {};
    const structure = data.structure || { nodes: [], links: [], slots: [] };
    const nodeOf = new Map(structure.nodes.map(item => [item.key, item]));
    const swaps = new Map();
    host.placementValues = () => swaps.size ? { ...data.values,
        ...Object.fromEntries([...swaps].map(([id, choice]) => [id, choice.rel])) } : null;

    // Slots in flow order: by node along the links, then by their place on the node.
    const order = chainOrder(structure.nodes.map(item => item.key), structure.links.map(link => [link.from, link.to]));
    const rank = (slot) => order.indexOf(slot.node) * 1000 + structure.slots.indexOf(slot);
    const sorted = [...structure.slots].sort((a, b) => rank(a) - rank(b));
    const textRank = (slot) => ({ positive: 0, '': 1, negative: 2 }[slot.role || ''] ?? 1);
    const groups = [
        ['comboGroupModels', sorted.filter(slot => slot.kind === 'model')],
        ['comboGroupPrompts', sorted.filter(slot => slot.kind === 'text').sort((a, b) => textRank(a) - textRank(b) || rank(a) - rank(b))],
    ];
    // Names left as they were made ("LoRA 3") are renumbered along the chain; names the user gave stay.
    const counts = {};
    const seen = {};
    for (const slot of sorted) if (slot.kind === 'model') counts[slot.folder] = (counts[slot.folder] || 0) + 1;
    const labels = new Map(sorted.map(slot => {
        if (!isDefaultLabel(slot)) return [slot.id, slot.label];
        if (slot.kind === 'text') return [slot.id, slotLabel(slot)];
        seen[slot.folder] = (seen[slot.folder] || 0) + 1;
        return [slot.id, slotLabel({ ...slot, index: counts[slot.folder] > 1 ? seen[slot.folder] : 0 })];
    }));
    const drawModel = (slot) => {
        const row = el('article', 'anomalous-structure-row is-model');
        row.dataset.slot = slot.id;
        const swap = swaps.get(slot.id);
        const value = swap?.rel ?? data.values[slot.id];
        const thumb = el('div', 'anomalous-structure-thumb');
        const cover = swap ? swap.cover : data.covers[slot.id];
        const kind = shortType(slot.folder);
        fillCover(thumb, cover, null, kind);
        if (!cover && !isNone(value)) modelIndex().then(index => {
            const url = modelInFolder(index, value, slot.folder)?.preview_url;
            if (url && row.isConnected) {
                thumb.replaceChildren();
                fillCover(thumb, url, null, kind);
            }
        }, () => {});
        const copy = el('div', 'anomalous-structure-copy');
        copy.append(el('span', 'anomalous-structure-label', labels.get(slot.id)));
        copy.append(isNone(value) ? el('strong', 'anomalous-structure-value', t('comboSlotEmpty'))
            : ingredientName(value, slot.folder, null, 'anomalous-structure-value'));
        if (!isNone(value)) copy.append(localState(value, slot.folder));
        const fixed = fixedValues(nodeOf.get(slot.node), structure.slots, slot);
        if (fixed.length) copy.append(chipLine(fixed));
        const actions = el('div', 'anomalous-structure-actions');
        const redraw = () => {
            const fresh = drawModel(slot);
            row.replaceWith(fresh);
            fresh.querySelector('button')?.focus({ preventScroll: true });
        };
        if (slot.folder) {
            row.classList.add('is-pickable');
            row.onclick = event => { if (!event.target.closest('button')) actions.firstElementChild.click(); };
            actions.append(button('anomalous-structure-change', t('comboPick'), async () => {
                const choice = await pickModel({ ...slot, label: labels.get(slot.id) }, value);
                if (!choice || !row.isConnected || owner.currentNotebook !== note) return;
                if (sameRel(choice.rel, data.values[slot.id])) swaps.delete(slot.id);
                else swaps.set(slot.id, choice);
                redraw();
            }));
        } else copy.append(el('span', 'anomalous-structure-note is-muted', t('comboSlotUnknownFolder')));
        if (slot.optional && !isNone(value)) actions.append(button('anomalous-structure-change', t('comboSlotClear'), () => {
            swaps.set(slot.id, { rel: 'None', cover: '' });
            redraw();
        }));
        if (swap) {
            actions.append(button('anomalous-structure-change', t('modelEditReset'), () => {
                swaps.delete(slot.id);
                redraw();
            }), button('anomalous-structure-change', t('comboFromSelectionSave'), () => {
                data.values[slot.id] = swap.rel;
                data.covers[slot.id] = swap.cover;
                swaps.delete(slot.id);
                void owner.saveCurrentNotebook(note);
                owner.updateNotebookModelsSummary?.();
                redraw();
            }));
        }
        copy.append(actions);
        row.append(thumb, copy);
        return row;
    };
    const drawText = (slot) => {
        const row = el('div', 'anomalous-structure-row is-text');
        const box = el('textarea', 'anomalous-structure-text');
        box.value = String(data.values[slot.id] ?? '');
        box.rows = 1;
        box.setAttribute('aria-label', labels.get(slot.id));
        box.oninput = () => {
            data.values[slot.id] = box.value;
            scheduleComboSave(owner, note);
        };
        const head = el('div', 'anomalous-structure-text-head');
        head.append(el('strong', 'anomalous-structure-label', labels.get(slot.id)), copyPrompt(() => box.value, labels.get(slot.id)));
        // A quick look at what the prompt says; Prompt Studio is where prompts are worked on.
        if (translationTarget(box.value) || window.anomalous_browser_lang === 'zh') {
            const translateBtn = button('anomalous-structure-translate', t('comboTranslate'), () => {
                if (box.value.trim()) void showTranslation(translateBtn, box.value);
            });
            translateBtn.title = t('comboTranslateHint');
            head.append(translateBtn);
        }
        row.append(head, box);
        return row;
    };

    const card = el('section', 'anomalous-structure-card');
    for (const [key, slots] of groups) {
        if (!slots.length) continue;
        const section = el('div', 'anomalous-structure-group');
        const heading = el('h4', 'anomalous-structure-heading', t(key));
        if (slots.length > 1) heading.append(el('span', 'anomalous-structure-count', String(slots.length)));
        if (key === 'comboGroupPrompts') {
            section.append(heading, ...slots.map(drawText));
        } else {
            const covers = el('div', 'anomalous-structure-models');
            covers.append(...slots.map(drawModel));
            section.append(heading, covers);
        }
        card.append(section);
    }
    // Nodes without slots go down exactly as saved: their name and saved values, nothing to change here.
    const fixed = new Set(fixedNodes(structure));
    const fixedRows = structure.nodes.map((item) => {
        const row = el('div', 'anomalous-structure-row is-fixed');
        const copy = el('div', 'anomalous-structure-copy');
        const name = el('strong', 'anomalous-structure-value', item.title || item.name || item.type);
        name.title = item.pack ? `${item.type} · ${item.pack}` : item.type;
        copy.append(name);
        const values = [];
        if (fixed.has(item)) for (const entry of item.widgets || []) {
            if (typeof entry[1] === 'string' && /\.(safetensors|ckpt|pt|pth|bin|sft|gguf)$/i.test(entry[1])) {
                copy.append(ingredientName(entry[1]));
            } else if (showable(entry)) values.push(valueText(entry));
        }
        if (values.length) copy.append(chipLine(values));
        row.append(copy);
        return row;
    });
    const about = el('details', 'amb-combo-disclosure');
    about.append(el('summary', '', t('comboStructureNodes', { nodes: t('aiMapNodes', { count: structure.nodes.length }) })), ...fixedRows);
    const open = openInputs(structure);
    if (open.length) {
        const roles = [...new Set(structure.open.map(inputRole))].join(t('listSeparator'));
        card.prepend(el('p', 'amb-combo-wire', t('comboOpenInputsCount', { count: open.length }) + ' · ' + roles));
        about.append(el('p', 'anomalous-structure-note', t('comboOpenInputs', { inputs: open.join(t('listSeparator')) })));
    }
    const packs = [...new Set(structure.nodes.map(item => item.pack).filter(Boolean))];
    if (packs.length) about.append(el('p', 'anomalous-structure-note is-muted', t('comboStructurePacks', { packs: packs.join(t('listSeparator')) })));
    const missing = missingTypes(structure);
    if (missing.length) {
        card.prepend(el('p', 'anomalous-structure-note is-bad', t('comboStructureMissing', {
            nodes: missing.map(item => (item.pack ? `${item.type} (${item.pack})` : item.type)).join(t('listSeparator')),
        })));
    }
    card.append(about);
    host.replaceChildren(toolbar, card);
}

/** "New": the default combo (`newDefault(loraNode)`), the canvas's picked nodes, or a structure a saved combo has. */
export async function chooseNewCombo(owner, newDefault) {
    const combos = await listCombos().catch(() => []);
    const structures = [];
    const seen = new Set();
    for (const note of combos) {
        if (note.data?.kind !== STRUCTURED || !note.data.structure) continue;
        const key = structureKey(note.data.structure);
        if (seen.has(key)) continue;
        seen.add(key);
        structures.push(note);
    }
    const picked = Object.keys(app.canvas?.selected_nodes || {}).length;
    const dialog = el('div', 'anomalous-structure-dialog');
    const close = overlay(dialog);
    const option = (title, hint, onPick, disabled = false) => {
        const item = button('anomalous-structure-option', '', () => {
            close();
            void onPick();
        });
        item.disabled = disabled;
        item.append(el('strong', '', title), el('span', 'anomalous-structure-note is-muted', hint));
        return item;
    };
    dialog.append(el('h3', 'anomalous-structure-title', t('comboNew')),
        option(t('comboNewDefault'), t('comboNewDefaultHint'), () => newDefault('core')),
        ...installedLoraNodes().filter(kind => kind.id !== 'core')
            .map(kind => option(t('comboNewWithLoraNode', { node: t(kind.labelKey) }), t(kind.hintKey), () => newDefault(kind.id))),
        option(t('comboNewFromSelection'), picked ? t('comboNewFromSelectionHint', { count: picked }) : t('comboNewFromSelectionEmpty'),
            () => saveSelectionAsCombo(owner), !picked));
    for (const note of structures) {
        dialog.append(option(t('comboNewLike', { name: note.name }), structureSummary(note.data.structure), async () => {
            const wanted = String(await anomalousPrompt(t('comboNewName'), '', t('comboNew')) || '').trim();
            if (!wanted) return;
            const name = freeComboName(wanted, await listCombos());
            const copy = JSON.parse(JSON.stringify(note.data));
            await saveAndOpen(owner, { filename: `${name}.json`, name, data: { ...copy, name } });
        }));
    }
    dialog.append(el('div', 'anomalous-structure-footer'));
    dialog.lastChild.append(button('anomalous-scan-secondary', t('dialogCancel'), close));
}

/** The card's line for a combo with a structure: its slots in short. */
export function structuredComboMeta(data) {
    const slots = data.structure?.slots || [];
    const models = slots.filter(slot => slot.kind === 'model' && !isNone(data.values?.[slot.id]));
    const main = models.find(slot => ['checkpoints', 'diffusion_models', 'unet'].includes(slot.folder));
    const text = slots.find(slot => slot.kind === 'text' && String(data.values?.[slot.id] || '').trim());
    const open = (data.structure?.open || []).length;
    return {
        cover: data.covers?.[main?.id] || Object.values(data.covers || {}).find(Boolean) || '',
        // Without models the card names its nodes.
        meta: models.length ? models.slice(0, 3).map(slot => valueLabel(null, data.values[slot.id])).join(' · ') + (models.length > 3 ? ' …' : '') : structureSummary(data.structure) || t('comboNoModel'),
        prompt: text ? String(data.values[text.id]).trim() : '',
        hint: open ? t('comboOpenInputsCount', { count: open }) : '',
    };
}

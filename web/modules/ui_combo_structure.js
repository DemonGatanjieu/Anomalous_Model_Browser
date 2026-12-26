/**
 * Combos with a node structure (combo_structure.js), on the Combos page: saving the canvas's picked nodes as one (a
 * dialog listing what is kept and its slots, which can be renamed or dropped), its editor (the models in the order they
 * flow, each with its node's saved values, changed for this placing or for good; the prompts; a disclosure for the
 * original nodes, their saved values and the inputs to wire after it is put down), and "New" offering the default combo
 * (also with each installed third-party LoRA node, lora_nodes.js), the picked nodes, or the structure of a combo already
 * saved. The canvas's node menu has "Save as combo" too (browser_entry.js). Putting one on the canvas is notebook_canvas.js.
 */

import { app } from '../../../scripts/app.js';
import { supportedLocales, translate as t } from './locales.js';
import { STRUCTURED, chainOrder, fixedNodes, missingTypes, structureKey, structureSummary } from './combo_slots.js';
import { captureStructure } from './combo_structure.js';
import { installedLoraNodes } from './lora_nodes.js';
import { freeComboName, listCombos } from './image_keep.js';
import { anomalousAlert, anomalousPrompt } from './ui_dialog.js';
import { typeLabel } from './ui_model_types.js';
import { comboCard, comboPart, modelCard } from './ui_combo_card.js';
import { overlay, pickComboModel } from './ui_combo_dialog.js';
import { sourceCard } from './ui_combo_head.js';
import { fillCover, ingredientName, inputRole, modelPath, samePath, shortType } from './ui_combo_recipe.js';
import { WORD_PACK_FOLDERS } from './lora_words_data.js';
import { modelIndex, modelInFolder, valueLabel } from './model_names.js';
import { button, el } from './ui_dom.js';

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
const fileName = (value) => String(value || '').split(/[\\/]/).pop();
const isNone = (value) => /^\s*(none)?\s*$/i.test(String(value ?? ''));
const escapeRe = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

/**
 * The editor of a combo with a structure, in `columns`: its models in the order they flow and what the structure needs,
 * its prompts beside them. `words` (ui_combo_words.js) puts a model's packs on its card, `promptsOf(boxes)` makes the
 * prompt side (ui_combo_prompts.js). A model changed here is for this placing only until it is saved.
 */
export function renderStructuredCombo(owner, columns, note, { words, promptsOf }) {
    const data = note.data;
    data.values ||= {};
    data.covers ||= {};
    const structure = data.structure || { nodes: [], links: [], slots: [] };
    const nodeOf = new Map(structure.nodes.map(item => [item.key, item]));
    const swaps = new Map(); // slot id → { rel, cover } for this placing
    owner.nbEditor.placementValues = () => swaps.size ? { ...data.values,
        ...Object.fromEntries([...swaps].map(([id, choice]) => [id, choice.rel])) } : null;

    // Slots in flow order: by node along the links, then by their place on the node.
    const order = chainOrder(structure.nodes.map(item => item.key), structure.links.map(link => [link.from, link.to]));
    const rank = (slot) => order.indexOf(slot.node) * 1000 + structure.slots.indexOf(slot);
    const sorted = [...structure.slots].sort((a, b) => rank(a) - rank(b));
    const textRank = (slot) => ({ positive: 0, '': 1, negative: 2 }[slot.role || ''] ?? 1);
    const models = sorted.filter(slot => slot.kind === 'model');
    const texts = sorted.filter(slot => slot.kind === 'text').sort((a, b) => textRank(a) - textRank(b) || rank(a) - rank(b));
    // Names left as they were made ("LoRA 3") are renumbered along the chain; names the user gave stay.
    const counts = {};
    const seen = {};
    for (const slot of models) counts[slot.folder] = (counts[slot.folder] || 0) + 1;
    const labels = new Map(sorted.map(slot => {
        if (!isDefaultLabel(slot)) return [slot.id, slot.label];
        if (slot.kind === 'text') return [slot.id, slotLabel(slot)];
        seen[slot.folder] = (seen[slot.folder] || 0) + 1;
        return [slot.id, slotLabel({ ...slot, index: counts[slot.folder] > 1 ? seen[slot.folder] : 0 })];
    }));

    const drawModel = (slot) => {
        const label = labels.get(slot.id);
        const swap = swaps.get(slot.id);
        const value = swap?.rel ?? data.values[slot.id];
        const redraw = () => {
            const fresh = drawModel(slot);
            card.replaceWith(fresh);
            fresh.querySelector('button')?.focus({ preventScroll: true });
            void words.look();
        };
        const swapTo = (choice) => {
            if (samePath(choice.rel, data.values[slot.id])) swaps.delete(slot.id);
            else swaps.set(slot.id, choice);
            redraw();
        };
        const change = { label: t('comboPick'), run: async () => {
            const model = await pickComboModel({ title: t('comboPickTitle', { slot: label }), folders: [slot.folder], current: value });
            if (model && card.isConnected && owner.currentNotebook === note) swapTo({ rel: modelPath(model), cover: model.preview_url || '' });
        } };
        const keep = { label: t('comboFromSelectionSave'), run: () => {
            data.values[slot.id] = swap.rel;
            data.covers[slot.id] = swap.cover;
            swaps.delete(slot.id);
            void owner.saveCurrentNotebook(note);
            redraw();
        } };
        const fixed = fixedValues(nodeOf.get(slot.node), structure.slots, slot);
        const lines = [
            fixed.length && chipLine(fixed),
            !slot.folder && el('span', 'amb-combo-item-fact', t('comboSlotUnknownFolder')),
            WORD_PACK_FOLDERS.includes(slot.folder) && !isNone(value) && words.line(value, slot.folder !== 'loras'),
            swap && el('span', 'amb-combo-item-fact is-other', t('comboSwapOnce')),
        ].filter(Boolean);
        const actions = [
            slot.folder && change,
            slot.optional && !isNone(value) && { label: t('comboSlotClear'), run: () => swapTo({ rel: 'None', cover: '' }) },
            swap && { label: t('modelEditReset'), run: () => { swaps.delete(slot.id); redraw(); } },
            swap && keep,
        ].filter(Boolean);
        const card = isNone(value)
            ? comboCard({ label, name: el('span', 'amb-combo-item-name', t('comboSlotEmpty')), lines, actions, cover: thumb => fillCover(thumb, '', null, shortType(slot.folder)) })
            : modelCard({ label, value, folder: slot.folder, cover: swap ? swap.cover : data.covers[slot.id], lines, actions });
        card.dataset.slot = slot.id;
        return card;
    };

    // Nodes without slots go down exactly as saved: their name and saved values, nothing to change here.
    const fixed = new Set(fixedNodes(structure));
    const about = el('details', 'amb-combo-disclosure');
    about.append(el('summary', '', t('comboStructureNodes', { nodes: t('aiMapNodes', { count: structure.nodes.length }) })), ...structure.nodes.map((item) => {
        const row = el('div', 'amb-combo-node');
        const name = el('strong', '', item.title || item.name || item.type);
        name.title = item.pack ? `${item.type} · ${item.pack}` : item.type;
        row.append(name);
        const values = [];
        if (fixed.has(item)) for (const entry of item.widgets || []) {
            if (typeof entry[1] === 'string' && /\.(safetensors|ckpt|pt|pth|bin|sft|gguf)$/i.test(entry[1])) row.append(ingredientName(entry[1]));
            else if (showable(entry)) values.push(valueText(entry));
        }
        if (values.length) row.append(chipLine(values));
        return row;
    }));
    const notes = [];
    const missing = missingTypes(structure);
    if (missing.length) {
        notes.push(el('p', 'anomalous-structure-note is-bad', t('comboStructureMissing', {
            nodes: missing.map(item => (item.pack ? `${item.type} (${item.pack})` : item.type)).join(t('listSeparator')),
        })));
    }
    const open = openInputs(structure);
    if (open.length) {
        const roles = [...new Set(structure.open.map(inputRole))].join(t('listSeparator'));
        notes.push(el('p', 'amb-combo-wire', t('comboOpenInputsCount', { count: open.length }) + ' · ' + roles));
        about.append(el('p', 'anomalous-structure-note', t('comboOpenInputs', { inputs: open.join(t('listSeparator')) })));
    }
    const packs = [...new Set(structure.nodes.map(item => item.pack).filter(Boolean))];
    if (packs.length) about.append(el('p', 'anomalous-structure-note is-muted', t('comboStructurePacks', { packs: packs.join(t('listSeparator')) })));

    const left = el('div', 'amb-combo-column');
    const cards = [sourceCard(owner, data), ...models.map(drawModel)].filter(Boolean);
    left.append(...notes);
    if (cards.length) {
        const grid = el('div', 'amb-combo-items');
        grid.append(...cards);
        left.append(comboPart('is-models', t('comboGroupModels'), models.length, [], grid));
    }
    left.append(about);
    columns.append(left);
    owner.comboPrompts = promptsOf(texts.map(slot => ({ role: slot.role || '', name: isDefaultLabel(slot) ? '' : slot.label,
        read: () => String(data.values[slot.id] ?? ''), write: (value) => { data.values[slot.id] = value; } })));
    if (owner.comboPrompts) columns.append(owner.comboPrompts.element);
    void words.look();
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

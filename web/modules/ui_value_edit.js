/**
 * A value on a workflow's page changed where it stands: a press turns it into what its box is in ComfyUI (a number
 * within its limits, one of the list, a longer text; a yes or no just switches), Enter or a click elsewhere keeps it,
 * Esc leaves it. A model has 换一个 beside it (AMB's model picker, the other versions of the same model first) and
 * says when a newer version of it is on this computer. Nothing is saved here: the new value goes to
 * ctx.edit (page_edits.js) and the bar at the page's bottom saves (ui_page_save_back.js). While one types the page is
 * not drawn again (ctx.typing).
 */

import { translate as t } from './locales.js';
import { indexedModel, nameAndVersion } from './model_names.js';
import { isModelFile } from './workflow_stages.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { pickModel, slotFolders } from './ui_value_model.js';

const SECRET = /(?:api.?key|access.?token|auth|password|passwd|secret|credential)/i;
const SUBGRAPH = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i; // the type of a box that is one
const LONG = 60;
const specs = new Map(); // node type → what its boxes are, as ComfyUI makes the node

/** The boxes of node type `type` as ComfyUI makes them: [{ name, type, values, min, max, step, whole }]; [] for a type not here. */
function boxesOf(type) {
    if (specs.has(type)) return specs.get(type);
    let boxes = [];
    try {
        const defined = globalThis.LiteGraph?.registered_node_types?.[type]?.nodeData?.inputs || {};
        boxes = (globalThis.LiteGraph?.createNode?.(type)?.widgets || []).map(({ name, type: kind, options = {} }) => ({
            name, type: kind, list: Array.isArray(options.values) ? options.values : null, min: options.min, max: options.max,
            step: options.step2 ?? (options.step ? options.step / 10 : undefined), whole: options.precision === 0,
            grows: /DYNAMIC/.test(String(defined[name]?.type || '')), // its choice changes which boxes the node has
        }));
    } catch (error) {
        console.warn('[AMB] What the boxes of a node are could not be read.', type, error);
    }
    specs.set(type, boxes);
    return boxes;
}

const wired = (node, name) => (node.inputs || []).some(input => input?.widget?.name === name && input.link != null);

/** Why box `index` of `node` cannot be changed here, in words; '' when it can. */
function whyNot(node, name, index, spec) {
    if (String(node.id).includes(':') || SUBGRAPH.test(node.type)) return t('valueInSubgraph');
    if (wired(node, name)) return t('valueWired');
    if (!Array.isArray(node.widgets_values) || index >= node.widgets_values.length || spec?.grows || SECRET.test(name)) return t('valueOnCanvasOnly');
    return '';
}

/** What `typed` is as a value of the kind `was` is, within `spec`'s limits; undefined for what is no such value. */
export function typedValue(typed, was, spec = {}) {
    if (typeof was !== 'number') return typed;
    let value = Number(typed);
    if (!String(typed).trim() || !Number.isFinite(value)) return undefined;
    if (spec.whole) value = Math.round(value);
    if (Number.isFinite(spec.min)) value = Math.max(spec.min, value);
    if (Number.isFinite(spec.max)) value = Math.min(spec.max, value);
    return value;
}

function listField(value, list) {
    const field = document.createElement('select');
    for (const choice of list.includes(value) ? list : [value, ...list]) {
        const option = document.createElement('option');
        option.value = String(choice);
        option.textContent = String(choice);
        option.selected = choice === value;
        field.append(option);
    }
    return field;
}

function typedField(value, spec) {
    const long = typeof value === 'string' && (value.length > LONG || value.includes('\n') || /customtext|textarea|string_multiline/i.test(spec.type || ''));
    const field = document.createElement(long ? 'textarea' : 'input');
    if (typeof value === 'number') {
        field.type = 'number';
        for (const limit of ['min', 'max']) if (Number.isFinite(spec[limit])) field[limit] = spec[limit];
        field.step = spec.step || 'any';
    }
    field.value = String(value ?? '');
    return field;
}

/** `run` once the press under way, if any, has been heard: what it lands on must still be there. */
function afterPress(run) {
    if (!pressed) setTimeout(run, 0);
    else window.addEventListener('pointerup', () => setTimeout(run, 0), { once: true, capture: true });
}
let pressed = false;
let watching = false;
function watchPresses() {
    if (watching) return;
    watching = true;
    window.addEventListener('pointerdown', () => { pressed = true; }, true);
    for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => { pressed = false; }, true);
}

/** Puts a field in the place of `shown` until the value is kept (`keep(value)`) or left. */
function openField(ctx, shown, { value, spec, label, keep }) {
    if (ctx.typing) return;
    const field = spec.list && typeof value === 'string' ? listField(value, spec.list) : typedField(value, spec);
    field.className = 'anomalous-wfd-value-field';
    field.setAttribute('aria-label', label);
    ctx.typing = true;
    let over = false;
    const close = (kept) => {
        if (over) return;
        over = true;
        ctx.typing = false;
        const next = kept ? typedValue(field.value, value, spec) : undefined;
        field.replaceWith(shown);
        const changed = next !== undefined && next !== value;
        if (changed) keep(next);
        if (field.dataset.left !== '1') shown.focus({ preventScroll: true });
        if (changed || ctx.redrawWaits) afterPress(() => ctx.edited());
    };
    field.onkeydown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation(); // the window stays
            close(false);
        } else if (event.key === 'Enter' && !event.isComposing && (field.tagName !== 'TEXTAREA' || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            close(true);
        }
    };
    field.onblur = () => {
        field.dataset.left = '1';
        close(true);
    };
    if (field.tagName === 'SELECT') field.onchange = () => close(true);
    shown.replaceWith(field);
    field.focus({ preventScroll: true });
    if (field.tagName === 'SELECT') {
        try {
            field.showPicker();
        } catch { /* the browser opens it on the next press */ }
    } else field.select();
}

/** Makes `shown`, the words of a value, the way to change it. `entry`: { node, index, name, label, value }, the node as saved. */
export function editableValue(ctx, shown, entry) {
    const { node, index, name, label, value } = entry;
    if (!ctx.edit || value === null || typeof value === 'object') return;
    const boxes = boxesOf(node.type);
    const spec = (boxes[index]?.name === name ? boxes[index] : boxes.find(box => box.name === name)) || {};
    const why = whyNot(node, name, index, spec);
    if (why) {
        shown.title = why;
        return;
    }
    watchPresses();
    const keep = next => ctx.edit([{ node: node.id, type: node.type, index, name, value: next }]);
    shown.classList.add('is-editable');
    shown.tabIndex = 0;
    shown.dataset.ambEdit = `${node.id}:${index}`;
    shown.setAttribute('role', 'button');
    shown.title = t('valueEditHint');
    const open = () => {
        if (typeof value === 'boolean') {
            keep(!value);
            ctx.edited();
        } else openField(ctx, shown, { value, spec, label, keep });
    };
    shown.addEventListener('click', () => {
        if (!String(window.getSelection?.() || '')) open(); // words being selected to copy
    });
    shown.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        open();
    });
}

/** The newest version here of the model in `file`, newer than it and on the same base model; or null. Civitai's version ids grow with time. */
export function newerHere(found, file) {
    const model = indexedModel(found, file);
    if (!model?.page || !model.version) return null;
    const base = one => String(one.base || one.base_guess || '').toLowerCase();
    return [...found.byPath.values()].filter(other => other.page === model.page && other.type === model.type && other.version > model.version && base(other) === base(model))
        .sort((a, b) => b.version - a.version)[0] || null;
}

/** 换一个 beside a model on the page, a word on a newer version here, and a LoRA row's strength and switch. `entry`: as editableValue's. */
export function modelTools(ctx, parent, entry) {
    const { node, index, name, label, value } = entry;
    if (!ctx.edit || whyNot(node, name, index)) return;
    const row = value && typeof value === 'object' ? value : null;
    const file = row ? row.lora : value;
    const folders = slotFolders(node, index, value);
    if (!folders || (!isModelFile(file) && !row)) return;
    const put = next => ctx.edit([{ node: node.id, type: node.type, index, name, value: row ? { ...row, ...next } : next.lora }]);
    const set = (next) => {
        put(next);
        ctx.edited();
    };
    const tools = appendText(parent, 'span', '', 'anomalous-wfd-value-tools');
    const missing = !ctx.notebook && ctx.references?.find(reference => reference.saved_value === file && reference.currentAvailability === 'missing');
    const change = button(tools, t('valueModelChange'), 'anomalous-wfd-value-change');
    // one this computer lacks is found by its fingerprint first, and saved at once: there is nothing to keep it for
    change.onclick = () => (missing ? ctx.fixModel(missing) : pickModel({ from: change, value: file, folders, label, onPick: picked => set({ lora: picked }) }));
    const newer = missing ? null : newerHere(ctx.modelIndex, file);
    if (newer) appendText(tools, 'small', t('valueNewerHere', { version: nameAndVersion({ custom_name: newer.name, name: newer.civitai_name, version_name: newer.version_name }, newer.filename)[1] || newer.filename }), 'anomalous-wfd-value-newer');
    if (!row) return;
    const strength = appendText(tools, 'span', String(row.strength ?? 1), 'anomalous-wfd-value-strength');
    editableStrength(ctx, strength, { row, label, entry, put });
    button(tools, t(row.on === false ? 'valueTurnOn' : 'valueTurnOff'), 'anomalous-wfd-value-change').onclick = () => set({ on: row.on === false });
}

/** `shown`, a LoRA row's strength, as editableValue makes a value. */
function editableStrength(ctx, shown, { row, label, entry, put }) {
    watchPresses();
    shown.classList.add('is-editable');
    shown.tabIndex = 0;
    shown.dataset.ambEdit = `${entry.node.id}:${entry.index}`;
    shown.setAttribute('role', 'button');
    shown.title = t('valueEditHint');
    const open = () => openField(ctx, shown, { value: Number(row.strength ?? 1), spec: { step: 0.05 }, label: `${label} · ${t('widgetName_strength')}`, keep: strength => put({ strength }) });
    shown.onclick = open;
    shown.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        open();
    };
}

/** For the table of every node's values (ui_recipe_parameters.js): makes the value `entry` in `field`, whose words are `shown`, one to change on page `ctx`. */
export const valueEditor = ctx => (field, shown, model, entry) => (model ? modelTools(ctx, field, entry) : editableValue(ctx, shown, entry));

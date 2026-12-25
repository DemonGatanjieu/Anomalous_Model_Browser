/**
 * Model Check's check: which model files the open workflow uses, whether this computer
 * has each of them, and putting a found file into its node. A file counts as the same
 * model only by the hash (and size) the workflow carries; a file of the same size is only
 * offered (docs/architecture/model-resolution.md). Checking changes nothing; only
 * applyModelFix / putInAll / putBackModels / undoPutBack write to nodes. No DOM: ui_doctor.js and
 * ui_doctor_banner.js show the result, model_check_open.js runs it as a workflow opens. A model box is a drop-down naming a model file, or a
 * switched-on row of rgthree's Power Lora Loader (lora_nodes.js), read and written the same way.
 *
 * An entry: { node, widget, value, state, target, via, record, local }, state one of
 * ready · changed (there, but not the file the workflow was saved with) · fixable (target
 * is the same file, via 'hash' or 'spelling') · candidate (a press decides: via 'size', the
 * same size; 'name', the one file of that name for a workflow with no record; 'name-size',
 * both, likely the same) · conflict · ambiguous · missing (`record` says whether the
 * workflow carries a hash). Foundation components (VAE, CLIP…) never go by name.
 * markRemembered adds the person's earlier choice for the workflow (`remembered`, a file to
 * put back; `rememberedGone`) and another workflow's choice as a suggestion (`suggested`).
 */

import { app } from "../../../scripts/app.js";
import { recordCanvasStep } from './canvas_history.js';
import { findWorkflowHashRecord } from './recipe_provenance.js';
import { inferModelFolderTypes, requiresHashForModelRecovery } from './model_policies.js';
import { powerLoraRowBoxes } from './lora_nodes.js';
import { noteFix } from './model_check_sync.js';

const MODEL_FILE = /\.(safetensors|ckpt|pt|bin|pth|sft|gguf)$/i;
const BATCH = 256;
const PROBLEMS = new Set(['fixable', 'candidate', 'conflict', 'ambiguous', 'missing']);

const slashes = (value) => String(value).replace(/\\/g, '/');
const fileName = (value) => slashes(value).split('/').pop().toLowerCase();
const choices = (widget) => (Array.isArray(widget.options?.values) ? widget.options.values : []);
const nativeValue = (widget, filename) => choices(widget).find(v => typeof v === 'string' && slashes(v) === slashes(filename)) || null;

/** Entries that keep the workflow from running as saved. */
export const isProblem = (entry) => PROBLEMS.has(entry.state);

/** A node's boxes that may name a model: its widgets, and a Power Lora Loader's rows. */
export function modelBoxes(node) {
    return [...(node.widgets || []), ...powerLoraRowBoxes(node)];
}

function modelRefs() {
    const refs = [];
    for (const node of app.graph?._nodes || []) {
        for (const widget of modelBoxes(node)) {
            if (widget.type === 'combo' && typeof widget.value === 'string' && MODEL_FILE.test(widget.value)) {
                refs.push({ node, widget, value: widget.value });
            }
        }
    }
    return refs;
}

function asRecord(data) {
    if (!data) return null;
    return typeof data === 'string' ? { hash: data, size: '' } : { hash: data.hash || '', size: data.size || '' };
}

/** This computer's hash for a model value (filled from /anomalous/all_hashes). */
function localRecord(value) {
    const cache = window.anomalous_hash_cache || {};
    const path = slashes(value);
    return asRecord(cache[value] || cache[path] || cache[path.split('/').pop()]);
}

const SHA256 = /^[0-9a-f]{64}$/i;

/** A SHA-256 ComfyUI's own model list on the node carries for this file (official templates may). */
function nativeRecord(ref) {
    const name = fileName(ref.value);
    const models = ref.node.properties?.models;
    if (!Array.isArray(models)) return null;
    const matches = models.filter(item => fileName(item?.name || '') === name
        && /^sha-?256$/i.test(String(item?.hash_type || '')) && SHA256.test(String(item?.hash || '')));
    const [model] = matches;
    return model && matches.every(item => item.hash.toLowerCase() === model.hash.toLowerCase()) ? { hash: model.hash, size: '' } : null;
}

const savedRecord = (ref) => asRecord(findWorkflowHashRecord(app.graph, ref.node.id, ref.value)) || nativeRecord(ref);

/** Files of the same name (any folder, any case) the node can load. A name is never proof,
 * only a candidate, and only for ordinary models: foundation components go by hash. */
function sameNameChoices(ref) {
    if (requiresHashForModelRecovery(ref.node, ref.widget)) return [];
    const name = fileName(ref.value);
    return choices(ref.widget).filter(value => typeof value === 'string' && fileName(value) === name);
}

function identityChanged(ref) {
    if (!requiresHashForModelRecovery(ref.node, ref.widget)) return false;
    const saved = savedRecord(ref)?.hash;
    const local = localRecord(ref.value)?.hash;
    return Boolean(saved && local && saved.toUpperCase() !== local.toUpperCase());
}

/** The backend's answers by key; the single-item route when the batch route fails. */
async function resolveItems(items) {
    const results = new Map();
    try {
        for (let offset = 0; offset < items.length; offset += BATCH) {
            const res = await fetch('/anomalous/resolve_hash_batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: items.slice(offset, offset + BATCH) }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            for (const entry of (await res.json()).results || []) results.set(entry.key, entry.result);
        }
    } catch (error) {
        console.warn('[AMB] Model check: batch lookup failed, asking one by one.', error);
        for (const item of items) {
            if (results.has(item.key)) continue;
            const query = new URLSearchParams({ hash: item.hash, size: item.size, type: item.type });
            try {
                results.set(item.key, await (await fetch(`/anomalous/resolve_hash?${query}`)).json());
            } catch (single) {
                console.warn('[AMB] Model check: lookup failed.', single);
            }
        }
    }
    return results;
}

async function reloadModelLists() {
    try {
        await fetch('/anomalous/clear_cache', { method: 'POST' });
        await app.refreshComboInNodes?.();
    } catch (error) {
        console.warn('[AMB] Model check: could not reload the model lists.', error);
    }
}

/**
 * Checks every model of the open workflow. `refresh` first reloads ComfyUI's model lists
 * and the local hashes (an explicit check); the check after a workflow opens skips that and waits
 * for neither: without them only a changed base file goes unseen, which that check does not tell.
 */
export async function checkWorkflowModels({ refresh = false, current = () => true } = {}) {
    if (refresh) {
        try {
            await app.refreshComboInNodes?.();
            await window.anomalous_reload_hashes?.();
        } catch (error) {
            console.warn('[AMB] Model check: could not reload the model lists.', error);
        }
    }
    const entries = [];
    const items = [];
    if (!current()) return entries;
    for (const ref of modelRefs()) {
        const record = savedRecord(ref);
        const entry = { ...ref, record, local: localRecord(ref.value), state: 'missing', target: null, via: '' };
        entries.push(entry);
        if (choices(ref.widget).includes(ref.value)) {
            entry.state = identityChanged(ref) ? 'changed' : 'ready';
            continue;
        }
        const spelled = nativeValue(ref.widget, ref.value);
        if (spelled) {
            Object.assign(entry, { state: 'fixable', target: spelled, via: 'spelling' });
        } else if (record?.hash || record?.size) {
            const type = inferModelFolderTypes(ref.node, ref.widget).join(',');
            // The name only chooses among copies of the same file (same hash), never proves one.
            items.push({ key: String(entries.length - 1), hash: record.hash, size: record.size, type, name: fileName(ref.value) });
        } else {
            const named = sameNameChoices(ref);
            if (named.length === 1) Object.assign(entry, { state: 'candidate', target: named[0], via: 'name' });
            else if (named.length > 1) entry.state = 'ambiguous';
        }
    }
    if (!items.length) return entries;

    const results = await resolveItems(items);
    let listsReloaded = false;
    for (const item of items) {
        if (!current()) break;
        const entry = entries[Number(item.key)];
        const result = results.get(item.key) || {};
        if (result.identity_conflict) entry.state = 'conflict';
        else if (result.ambiguous) entry.state = 'ambiguous';
        if (!result.found && !result.confirmation_required) continue;
        let target = nativeValue(entry.widget, result.filename);
        if (!target && !listsReloaded) {
            // On disk but not in the drop-down yet (added after ComfyUI read the folders).
            listsReloaded = true;
            await reloadModelLists();
            target = nativeValue(entry.widget, result.filename);
        }
        if (!target) continue; // not a file this node can load
        Object.assign(entry, result.found
            ? { state: 'fixable', target, via: 'hash' }
            : { state: 'candidate', target, via: fileName(target) === fileName(entry.value) ? 'name-size' : 'size' });
    }
    return entries;
}

/** Remembers on the widget what it held before the doctor (or its picker) changed it. */
export function markReplaced(widget, from, to) {
    widget.anomalous_replaced = { from, to };
}

/** What a widget held before the doctor changed it, while it still holds the new value. */
export function replacedFrom(widget) {
    const replaced = widget.anomalous_replaced;
    return replaced && replaced.to === widget.value ? replaced.from : '';
}

/**
 * Puts `target` (by default the found file) into the entry's node, as one Ctrl+Z step
 * unless `step` is false (the caller takes one for several). False when the node or its
 * value changed since the check, or there is nothing to put in.
 */
export function applyModelFix(entry, target = entry.target, { step = true } = {}) {
    const { node, widget, value } = entry;
    if (!target || app.graph?.getNodeById?.(node.id) !== node || widget.value !== value || !choices(widget).includes(target)) return false;
    widget.value = target;
    const index = node.widgets.indexOf(widget);
    if (index >= 0 && Array.isArray(node.widgets_values)) node.widgets_values[index] = target;
    widget.callback?.(target, app.canvas, node, app.canvas?.graph_mouse, null);
    // ComfyUI clears its own missing-model mark through this hook.
    node.onWidgetChanged?.(widget.name, target, value, widget);
    if (app.lastNodeErrors?.[node.id]) delete app.lastNodeErrors[node.id];
    if (target === value) return true; // the same name, now found (a download): nothing to undo
    markReplaced(widget, value, target);
    noteFix(node, widget, value, target); // a saved workflow naming `value` may take the same fix (ui_model_sync.js)
    // Without a step ComfyUI keeps the old name: a reload or Ctrl+Z brings the missing model back.
    if (step) recordCanvasStep(app);
    return true;
}

/** Rebuild the local fields of a successfully restored widget, using its new value. */
export function restoredEntry({ node, widget }) {
    const ref = { node, widget, value: widget.value };
    return { ...ref, record: savedRecord(ref), local: localRecord(ref.value),
        state: identityChanged(ref) ? 'changed' : 'ready', target: null, via: '' };
}

/** The model values of the open workflow that are not among their drop-down's choices (no lookup). */
export function missingValues() {
    return new Set(modelRefs().filter(ref => !choices(ref.widget).includes(ref.value)).map(ref => ref.value));
}

/** This computer's { hash, size } for a value of a drop-down, or null. */
export const localModelRecord = (value) => localRecord(value);

/** The drop-down value of the file with this hash after it was renamed or moved, or null. */
function renamedTo(widget, hash) {
    if (!hash) return null;
    const wanted = String(hash).toUpperCase();
    const values = new Set(Object.entries(window.anomalous_hash_cache || {})
        .filter(([, data]) => asRecord(data)?.hash?.toUpperCase() === wanted).map(([value]) => slashes(value)));
    return choices(widget).find(value => typeof value === 'string' && values.has(slashes(value))) || null;
}

/**
 * Marks the entries whose missing file the person chose by hand before (model_memory.js):
 * `pickOf(entry)` → { to, hash } or null. `remembered` is the file to put back: the chosen
 * one, or the same file by hash after it was renamed; `rememberedGone` the chosen file when it
 * is no longer here. `suggestionOf(entry)` → { to, name } or null offers the choice made for a
 * file of the same name in another workflow (`suggested`), only while nothing else is known.
 */
export function markRemembered(entries, { pickOf, suggestionOf = () => null }) {
    for (const entry of entries) {
        if (!isProblem(entry) || entry.state === 'fixable') continue;
        const pick = pickOf(entry);
        if (pick) {
            const target = nativeValue(entry.widget, pick.to) || renamedTo(entry.widget, pick.hash);
            if (target) entry.remembered = target;
            else entry.rememberedGone = pick.to;
            continue;
        }
        const suggestion = suggestionOf(entry);
        const target = suggestion && nativeValue(entry.widget, suggestion.to);
        if (target && target !== entry.target) entry.suggested = { target, name: suggestion.name };
    }
    return entries;
}

/** What a put-back puts in for an entry: the same file found, else the person's earlier choice. */
export const putBackTarget = (entry) => (entry.state === 'fixable' ? entry.target : entry.remembered || null);

/**
 * Puts in every entry's put-back file (the same file found; the person's earlier choice
 * unless `memory` is false) as one Ctrl+Z step, or none when `step` is false (a workflow being
 * opened: ComfyUI's history starts after it). The entries put in.
 */
export function putBackModels(entries, { memory = true, step = true } = {}) {
    return putInAll(entries.filter(entry => entry.state === 'fixable' || (memory && entry.remembered)), { step, targetOf: putBackTarget });
}

/** Puts each entry's file (`targetOf`, by default the one found) into its node, as one Ctrl+Z step unless `step` is false; the entries put in. */
export function putInAll(chosen, { step = true, targetOf = entry => entry.target } = {}) {
    if (!chosen.length) return [];
    if (step) app.graph?.beforeChange?.();
    const done = chosen.filter(entry => applyModelFix(entry, targetOf(entry), { step: false }));
    if (step) app.graph?.afterChange?.();
    if (done.length) {
        app.graph?.setDirtyCanvas?.(true, true);
        if (step) recordCanvasStep(app);
    }
    return done;
}

/**
 * Takes put-back files out again: each box that still holds what was put in gets its old
 * value back, as one Ctrl+Z step. `done` is [{ node, widget, from, to }]; the number undone.
 */
export function undoPutBack(done) {
    app.graph?.beforeChange?.();
    let count = 0;
    for (const { node, widget, from, to } of done) {
        if (app.graph?.getNodeById?.(node.id) !== node || widget.value !== to) continue;
        widget.value = from;
        const index = node.widgets?.indexOf(widget) ?? -1;
        if (index >= 0 && Array.isArray(node.widgets_values)) node.widgets_values[index] = from;
        widget.callback?.(from, app.canvas, node, app.canvas?.graph_mouse, null);
        node.onWidgetChanged?.(widget.name, from, to, widget);
        widget.anomalous_replaced = undefined;
        count += 1;
    }
    app.graph?.afterChange?.();
    if (count) {
        app.graph?.setDirtyCanvas?.(true, true);
        recordCanvasStep(app);
    }
    return count;
}

/** Puts in every fixable entry's file; the number put in. */
export const fixWorkflowModels = (entries) => putBackModels(entries, { memory: false }).length;

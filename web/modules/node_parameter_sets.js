/**
 * The saved parameters for a node type, as one list: material blocks
 * (GET /anomalous/materials/by_node_type), recipes' parameter sets
 * (GET /anomalous/parameters/by_node_type) and combos (GET /anomalous/notebooks/by_node_type),
 * with the same values saved twice merged into one entry that names both sources, each saying
 * where it came from (a recipe's set with its file and values' signature, a combo, a kept
 * picture, or values saved in Current node). It describes each set and its explicit actions,
 * and remembers which values were applied per workflow and node. Without a record it finds a
 * matching or meaningfully similar set. Of several nodes of one type,
 * the sets saved from a node in the same place (its own title, its id in this workflow, its
 * prompt's role) come first. No DOM.
 */

import { applyNodeMaterialValues, isModelFilePath, isVolatileWidget } from './node_material_actions.js';
import { compatibleValues } from './node_context.js';
import { modelRelation } from './model_names.js';
import { translate as t } from './locales.js';
import { workflowKey } from './canvas_undo.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const APPLIED_KEY = 'anomalous_applied_sets'; // { "workflow|graph|node": record }, this browser only
const APPLIED_KEPT = 100; // records kept, the newest

async function fetchJson(url, signal) {
    const response = await fetch(url, { cache: 'no-store', signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

const KNOWN_ROLES = new Set(['positive', 'negative', 'both']);

/**
 * [{ name, role, places, timestamp, values, sources }], newest first. `places`: the nodes the values
 * were saved from, [{ title, nodeId }] (nodeId null when unknown), to tell nodes of one type apart. A source is a material
 * { kind: 'material', label, filename, timestamp, origin, image, preview } (origin: how it was
 * saved, 'generated_image' or 'canvas_node'; image: the kept picture { filename, subfolder } or
 * null; preview: its saved preview's URL or ''), a recipe set { kind: 'recipe', label (the
 * recipe), recipeFile, setFile, setName, timestamp, signature } or a combo { kind: 'combo',
 * label, filename, timestamp, image }. `boxes`: the node's box names in order, which put a combo's
 * values (kept by name) where the others have theirs; a box it does not hold stays empty.
 */
export async function loadParameterSets(type, { signal, boxes = [] } = {}) {
    const query = `type=${encodeURIComponent(type)}&compat=1`;
    const [materials, recipes, combos] = await Promise.all([
        fetchJson(`/anomalous/materials/by_node_type?${query}`, signal),
        fetchJson(`/anomalous/parameters/by_node_type?${query}`, signal),
        fetchJson(`/anomalous/notebooks/by_node_type?${query}`, signal),
    ]);
    const entries = new Map();
    const add = (source, values, entry) => {
        const sourceType = source.source_type || type;
        if (sourceType !== type) values = compatibleValues(type, sourceType, source.named_values, boxes);
        if (!Array.isArray(values) || !values.some(value => value !== undefined)) return;
        const context = source.context || {};
        const key = JSON.stringify([values, sourceType, context]);
        const known = entries.get(key);
        if (!known) entries.set(key, { ...entry, values, context, sourceType });
        else {
            known.sources.push(...entry.sources);
            known.places.push(...entry.places);
            known.timestamp = Math.max(known.timestamp, entry.timestamp);
            if (!KNOWN_ROLES.has(known.role)) known.role = entry.role; // one source may not know it
        }
    };
    for (const material of materials.materials || []) {
        const blocks = material.blocks || [];
        for (const block of blocks) {
            add(block, block.widgets_values, {
                name: blocks.length > 1 ? `${material.name} · ${block.title || block.type}` : material.name,
                role: block.role || '',
                places: [{ title: block.title || '', nodeId: block.node_id ?? null }],
                timestamp: material.timestamp || 0,
                sources: [{
                    kind: 'material', label: material.name, filename: material.filename, timestamp: material.timestamp || 0,
                    origin: material.origin || '', image: material.source_image?.filename ? material.source_image : null,
                    preview: material.preview ? `/anomalous/material_asset?${new URLSearchParams({ filename: material.filename, asset: material.preview })}` : '',
                }],
            });
        }
    }
    for (const group of recipes.groups || []) {
        const recipe = String(group.recipe_name || group.recipe_filename || '');
        // Sets not bound to a recipe, or whose recipe is gone (only its file name is left).
        if (group.recipe_filename === 'unbound' || recipe.endsWith('.json')) continue;
        for (const notebook of group.notebooks || []) {
            const nodes = notebook.nodes || [];
            for (const node of nodes) {
                add(node, node.widgets_values, {
                    name: nodes.length > 1 ? `${notebook.name} · ${node.title}` : notebook.name,
                    role: node.role || '',
                    places: [{ title: node.title || '', nodeId: node.id ?? null }],
                    timestamp: notebook.timestamp || 0,
                    sources: [{
                        kind: 'recipe', label: recipe, recipeFile: group.recipe_filename, setFile: notebook.filename || '',
                        setName: notebook.name || '', timestamp: notebook.timestamp || 0, signature: notebook.signature || '',
                    }],
                });
            }
        }
    }
    for (const combo of combos.combos || []) {
        for (const node of combo.nodes) {
            if (!boxes.some(box => box in node.values)) continue;
            add(node, boxes.map(box => node.values[box]), {
                name: node.title ? `${combo.name} · ${node.title}` : combo.name,
                role: node.role || '',
                places: [{ title: node.title || '', nodeId: null }],
                timestamp: combo.timestamp,
                sources: [{ kind: 'combo', label: combo.name, filename: combo.filename, timestamp: combo.timestamp, image: combo.image?.filename ? combo.image : null }],
            });
        }
    }
    return [...entries.values()].sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Every value of `values` for `node`: [{ index, label, from, to, status }], status being
 * 'change' (put in), 'same', or why the value stays: 'seed' | 'model' | 'missing'. Values of
 * another type than the node's input there are left out.
 */
export function parameterRows(node, values) {
    const rows = [];
    values.forEach((to, index) => {
        const widget = node.widgets?.[index];
        if (!widget || to === undefined || to === null) return;
        if (widget.value != null && typeof widget.value !== typeof to) return; // not the same input
        const label = widget.label || widget.name || `#${index}`;
        if (same(widget.value, to)) {
            rows.push({ index, label, from: widget.value, to, status: 'same' });
            return;
        }
        const choices = widgetChoices(node, widget);
        const status = seedRow(node, { index }) ? 'seed'
            : isModelFilePath(to) || isModelFilePath(widget.value) ? 'model'
                : choices && !choices.includes(to) ? 'missing' : 'change';
        rows.push({ index, label, from: widget.value, to, status });
    });
    return rows;
}

function seedRow(node, { index }) {
    const widget = node.widgets?.[index];
    return isVolatileWidget(node, widget, index) || widget?.name === 'control_after_generate';
}

/**
 * What putting `values` into `node` would change: [{ index, label, from, to, keep }], keep
 * being '' for a change that is made, or why the value stays: 'seed' | 'model' | 'missing'.
 */
export function parameterChanges(node, values) {
    return parameterRows(node, values).filter(row => row.status !== 'same')
        .map(({ index, label, from, to, status }) => ({ index, label, from, to, keep: status === 'change' ? '' : status }));
}

/**
 * The recent pictures made with the recipe sets' values among `entries` (one pass over the
 * outputs): { signature: { count, newest: { filename, subfolder } } }; {} when none or unreadable.
 */
export async function loadSetPictures(entries, { signal } = {}) {
    const signatures = [...new Set(entries.flatMap(entry => entry.sources.map(source => source.signature)).filter(Boolean))].slice(0, 64);
    if (!signatures.length) return {};
    try {
        const data = await fetchJson(`/anomalous/parameter_pictures?signatures=${signatures.join(',')}`, signal);
        return data.pictures || {};
    } catch {
        return {};
    }
}

/** Puts the changes that are made into the node; the undoable result of node_material_actions. */
export function applyParameterChanges(app, node, changes) {
    return applyNodeMaterialValues(app, node, changes.filter(change => !change.keep).map(({ index, to }) => ({ index, value: to })));
}

function appliedStore() {
    try {
        const data = JSON.parse(globalThis.localStorage?.getItem(APPLIED_KEY) || '{}');
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
        return {};
    }
}

function keepAppliedStore(store) {
    const newest = Object.entries(store).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, APPLIED_KEPT);
    try {
        globalThis.localStorage?.setItem(APPLIED_KEY, JSON.stringify(Object.fromEntries(newest)));
    } catch { /* only a convenience: without storage the panel says which set the values match */ }
}

const appliedKey = (app, node) => `${workflowKey(app)}|${node.graph?.id || ''}|${node.id}`;

/**
 * Remembers that `entry`'s values were put into `node` (`rows`: its parameterRows before):
 * { name, at, values: { index: value } (the values it set or that were equal already), labels,
 * made: [index] (the ones it changed) }. Returns the record it replaces (null for none).
 */
export function rememberApplied(app, node, entry, rows, now = Date.now()) {
    const store = appliedStore();
    const key = appliedKey(app, node);
    const previous = store[key] || null;
    const held = rows.filter(row => (row.status === 'change' || row.status === 'same') && !seedRow(node, row));
    store[key] = {
        name: entry.name,
        at: now,
        values: Object.fromEntries(held.map(row => [row.index, row.to])),
        labels: Object.fromEntries(held.map(row => [row.index, row.label])),
        made: rows.filter(row => row.status === 'change').map(row => row.index),
    };
    keepAppliedStore(store);
    return previous;
}

/** Puts back the record rememberApplied replaced (null: none), when the change is undone. */
export function restoreApplied(app, node, previous) {
    const store = appliedStore();
    const key = appliedKey(app, node);
    if (previous) store[key] = previous;
    else delete store[key];
    keepAppliedStore(store);
}

/**
 * The node against what was last put into it: { record, changed: [{ index, label, from (the
 * set's), to (now) }] }, or null without a record or once none of the values it changed is
 * there any more (undone, or replaced since).
 */
export function appliedState(app, node) {
    const record = appliedStore()[appliedKey(app, node)];
    if (!record?.values) return null;
    const now = index => node.widgets?.[Number(index)]?.value;
    if (!(record.made || []).some(index => same(now(index), record.values[index]))) return null;
    const changed = Object.entries(record.values).filter(([index, value]) => !seedRow(node, { index: Number(index) }) && !same(now(index), value))
        .map(([index, value]) => ({ index: Number(index), label: record.labels?.[index] || `#${index}`, from: value, to: now(index) }));
    return { record, changed };
}

/** Whether `entry` is the set `record` was taken from (its name, and every value it set). */
export function isAppliedEntry(entry, record) {
    return Boolean(record) && entry.name === record.name
        && Object.entries(record.values || {}).every(([index, value]) => same(entry.values[Number(index)], value));
}

/**
 * The values that differ from the node's for real: the ones put in, and the models and choices that
 * stay but are not the node's (a set of another model is never "the same"). Seeds are left out.
 */
export const realDifferences = rows => rows.filter(row => row.status !== 'same' && row.status !== 'seed');

const stemOf = file => String(file || '').split(/[\\/]/).pop().replace(/\.json$/i, '').toLowerCase();

/**
 * How well `entry` fits the node's place among nodes of its type (`place`: { type, title, id, role,
 * workflow }, the open workflow's file name): 3 saved from a node of the same own title, or of the
 * same id in this workflow's own sets; 2 of the same role (positive / negative); 1 any other; 0 a
 * node clearly another (its own other title, or the other role). Light hints, never the whole graph.
 */
export function slotRank(place, entry) {
    if (!place) return 1;
    const ownTitle = title => Boolean(title) && title !== place.type;
    const places = entry.places || [];
    if (ownTitle(place.title) && places.some(spot => spot.title === place.title)) return 3;
    const here = place.workflow && entry.sources.some(source => source.kind === 'recipe' && stemOf(source.recipeFile) === stemOf(place.workflow));
    if (here && place.id != null && places.some(spot => spot.nodeId != null && String(spot.nodeId) === String(place.id))) return 3;
    const roles = new Set(['positive', 'negative']);
    if (roles.has(place.role) && entry.role === place.role) return 2;
    if (roles.has(place.role) && roles.has(entry.role)) return 0;
    if (ownTitle(place.title) && places.length && places.every(spot => ownTitle(spot.title) && spot.title !== place.title)) return 0;
    return 1;
}

/** `entries` with the ones fitting the node's place first (slotRank), the order kept within a rank. */
export function bySlot(place, entries, fits = new Map()) {
    return entries.map((entry, at) => ({ entry, at, rank: slotRank(place, entry), fit: fits.get(entry)?.rank || 0 }))
        .sort((a, b) => Number(b.rank === 3) - Number(a.rank === 3) || b.fit - a.fit || b.rank - a.rank || a.at - b.at)
        .map(({ entry }) => entry);
}

function widgetChoices(node, widget) {
    const options = widget?.options;
    const values = typeof options?.values === 'function' ? options.values(widget, node) : options?.values;
    return Array.isArray(values) ? values : null;
}

/** Whether `row` is another model `node` can take: a model file its drop-down holds (one this computer has). */
export function swappable(node, row) {
    return row.status === 'model' && Boolean(widgetChoices(node, node.widgets?.[row.index])?.includes(row.to));
}

const FIELD_KEYS = { steps: 'aiMapKey_steps', cfg: 'aiMapKey_cfg', denoise: 'aiMapKey_denoise',
    sampler_name: 'aiMapKey_sampler_name', scheduler: 'aiMapKey_scheduler' };

export const parameterLabel = label => Object.hasOwn(FIELD_KEYS, label) ? t(FIELD_KEYS[label]) : label;

/** A card's conclusion and its disjoint writes. An explicit model action never changes ordinary parameters. */
export function describeSet(node, rows, index) {
    const differences = realDifferences(rows);
    const parameters = differences.filter(row => row.status === 'change');
    const models = differences.filter(row => row.status === 'model');
    const available = models.filter(row => swappable(node, row));
    const missingModel = available.length < models.length;
    const missingChoice = differences.some(row => row.status === 'missing');
    const relations = models.map(row => modelRelation(index, row.from, row.to));
    const cross = relations.find(relation => relation.kind === 'otherBase');
    const count = parameters.length;
    let status = '';
    let conclusion;
    if (cross) {
        status = 'warning';
        conclusion = t('currentNodeCrossBase', cross);
    } else if (models.length) {
        const base = relations[0].from;
        const onlyModels = !count && !missingChoice;
        status = onlyModels && relations.every(r => r.kind === 'version') ? 'version' : 'model';
        if (status === 'version') conclusion = t('currentNodeOnlyVersion');
        else if (base && relations.every(r => r.kind === 'sameBase' && r.from.toLowerCase() === base.toLowerCase())) {
            conclusion = t(onlyModels ? 'currentNodeOnlySameBase' : 'currentNodeChangedSameBase', { base });
        } else conclusion = t(onlyModels ? 'currentNodeOnlyModel' : 'currentNodeChangedModel');
    } else if (count) {
        status = 'parameters';
        const names = parameters.slice(0, 3).map(row => parameterLabel(row.label)).join(t('modelSourceListSep'))
            + (count > 3 ? t('nodeCtxEtc') : '');
        conclusion = t('currentNodeChangedParams', { count, names });
    } else {
        status = missingChoice ? 'warning' : rows.length ? 'same' : '';
        conclusion = t(missingChoice ? 'currentNodeKeepMissing' : rows.length ? 'currentNodeSame' : 'currentNodeNoComparable');
    }
    if (models.length && count) conclusion += t('currentNodeAlsoParams', { count });
    if (missingModel) conclusion += t('currentNodeNotInstalled');
    if (missingChoice && (count || models.length)) conclusion += t('currentNodeAlsoMissing');

    const modelKey = available.length > 1 ? 'currentNodeSwapModels' : 'currentNodeSwapModel';
    const actions = [];
    if (count) actions.push({ label: t(models.length ? 'currentNodeApplyParams' : 'currentNodeApply', { count }), rows: parameters });
    if (available.length) actions.push({ label: t(count ? 'currentNodeModelsAlone' : modelKey, { count: available.length }), rows: available });
    if (!actions.length && differences.length) actions.push({ label: t(missingModel ? 'currentNodeMissingModel' : 'currentNodeKeepMissing'), rows: [] });
    return { conclusion, differences, actions, status };
}

/** One saved thing a source names: a workflow's parameter set, a combo, or a material. */
const sourceKey = source => `${source.kind}:${source.setFile || source.filename || source.label}`;

/**
 * `entries` (in the order to show) as cards, one per saved thing: [{ entry, alternates }]. A workflow's set,
 * a combo or a material that held several nodes of this type gives one card, its first entry in the order,
 * with the values of its other nodes as `alternates`, [{ entry, title (the node's), kind (the source's) }].
 * An entry shows a card of its own only while one of its sources has no card yet.
 */
export function groupBySet(entries) {
    const bySource = new Map();
    for (const entry of entries) {
        entry.sources.forEach((source, at) => {
            const key = sourceKey(source);
            if (!bySource.has(key)) bySource.set(key, []);
            bySource.get(key).push({ entry, title: entry.places[at]?.title || '', kind: source.kind });
        });
    }
    const carded = new Set();
    const cards = [];
    for (const entry of entries) {
        const keys = [...new Set(entry.sources.map(sourceKey))].filter(key => !carded.has(key));
        if (!keys.length) continue;
        const alternates = [];
        for (const key of keys) {
            for (const other of bySource.get(key)) {
                if (other.entry !== entry && !alternates.some(known => known.entry === other.entry)) alternates.push(other);
            }
            carded.add(key);
        }
        cards.push({ entry, alternates });
    }
    return cards;
}

/**
 * The saved set the node's values are now (nothing differs: no value put in, no other model or
 * choice), else the one with the fewest real differences, at most `most`; within either, the one
 * fitting the node's place best (slotRank): { entry, changes (put in), models (other models and
 * choices that stay), others (how many more match) }, or null.
 */
export function closestSet(node, entries, most = 3, place = null) {
    let best = null;
    let matches = 0;
    for (const entry of entries) {
        const rows = parameterRows(node, entry.values);
        const differ = realDifferences(rows);
        const agreed = rows.filter(row => row.status === 'same');
        if (!agreed.length) continue;
        if (differ.length) {
            const meaningful = agreed.filter(row => {
                const widget = node.widgets[row.index];
                return !seedRow(node, row)
                    && row.to !== widget.options?.default && !['default', 'auto', ''].includes(row.to);
            });
            if (!meaningful.length || (differ.some(row => row.status === 'model') && meaningful.length < 2
                && !meaningful.some(row => isModelFilePath(row.to)))) continue;
        }
        const rank = slotRank(place, entry);
        if (!differ.length) matches += 1;
        // A match first, then one near enough to speak of; among those the better place, then the fewer differences.
        const key = [differ.length ? 0 : 1, differ.length <= most ? 1 : 0, rank, -differ.length];
        const at = best ? key.findIndex((part, i) => part !== best.key[i]) : -1;
        if (best && !(at >= 0 && key[at] > best.key[at])) continue;
        best = { entry, key, differ, changes: differ.filter(row => row.status === 'change'), models: differ.filter(row => row.status !== 'change') };
    }
    if (!best || best.differ.length > most) return null;
    const { entry, changes, models } = best;
    return { entry, changes, models, others: best.differ.length ? 0 : matches - 1 };
}

/** Saves the node's current values as a material; { status: 'success' | 'duplicate', name }. */
/** Deletes saved values (a material file, with any other nodes saved with them) to the Recycle Bin. */
export async function deleteSavedValues(filename) {
    const response = await fetch('/anomalous/delete_material', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
}

export async function saveNodeParameters(node, name) {
    const values = node.serialize?.().widgets_values || node.widgets_values || (node.widgets || []).map(widget => widget.value);
    const response = await fetch('/anomalous/save_node_material', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, node: { type: node.type, title: node.title || node.type, widgets_values: values } }),
    });
    const payload = await response.json().catch(() => ({}));
    if (payload.status === 'success') return { status: 'success', name: payload.material?.name || name };
    if (payload.status === 'duplicate') return { status: 'duplicate', name: payload.name };
    throw new Error(payload.message || `HTTP ${response.status}`);
}

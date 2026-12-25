/**
 * What one state of a workflow has unlike another, its subgraphs' nodes too: a preset and its workflow
 * (ui_preset_cards.js), a version and the one before (recipe_versions.js), a canvas or a page and what is saved
 * (ui_canvas_save_back.js, ui_page_save_back.js). The changes in words' order (preset_changes.js), the nodes put in
 * or taken out, and where each value sits, so one change can be put back alone, or a model swapped at the other
 * nodes that still use the old one. Pure but for putInPlace, which writes on the given graph.
 */

import { applyNodeMaterialValues } from './node_material_actions.js';
import { readParams } from './param_compare.js';
import { changesBetween, structureBetween } from './preset_changes.js';

/** A graph's values as readParams reads them, its subgraphs' beside its own: { root, inner: Map(subgraph id → values) }. */
export const readWhole = graph => ({ root: readParams(graph), inner: new Map([...graph?.subgraphs?.entries?.() || []].map(([id, inner]) => [id, readParams(inner)])) });

/** A short mark of the values, the nodes and their wiring of `whole` (readWhole), without the seeds: two equal ones are one state. */
export function valuesMark({ root, inner }) {
    const state = [['', root], ...inner].map(([scope, nodes]) => [scope, [...nodes.values()].map(node => [node.id, node.type, node.mode, node.wiring,
        node.widgets.filter(widget => !widget.volatile).map(widget => [widget.name, widget.text])])]);
    let [a, b] = [0x811c9dc5, 0x1b873593]; // two short sums (FNV-1a) of the same text
    for (const char of JSON.stringify(state)) {
        const code = char.codePointAt(0);
        a = Math.imul(a ^ code, 0x01000193);
        b = Math.imul(b ^ code, 0x5bd1e995);
    }
    return [a, b].map(part => (part >>> 0).toString(16).padStart(8, '0')).join('');
}

/**
 * The values changed from `base` to `now` (both readWhole), the workflow's own nodes' first. `labelOf`, `files`: as
 * changesBetween's. `places` (a Map) is told where each is: [{ scope, node, row, part }] (`scope`: the subgraph's id,
 * '' for the workflow itself).
 */
export function valueChanges(base, now, { labelOf, files } = {}, places = new Map()) {
    const changes = [];
    const take = (own, set, scope, name, said) => {
        const at = new Map();
        for (const change of changesBetween(own, set, name, files, at)) {
            if (at.get(change).every(said)) continue;
            changes.push(change);
            places.set(change, at.get(change).map(place => ({ scope, ...place })));
        }
    };
    take(base.root, now.root, '', labelOf, () => false);
    for (const [id, own] of base.inner) {
        if (!now.inner.has(id)) continue;
        // a value shown on the subgraph's box is the same one inside
        const outside = [...places.values()].flat().filter(place => !place.scope && now.root.get(place.node)?.type === id).map(place => place.row);
        take(own, now.inner.get(id), id, undefined, ({ row }) => outside.some(one => one.aText === row.aText && one.bText === row.bText));
    }
    return changes;
}

/** The nodes put in or taken out from `base` to `now` (both readWhole), or else the wiring, inside the subgraphs too. */
export const structureChanges = (base, now) => [
    ...structureBetween(base.root, now.root),
    ...[...base.inner].flatMap(([id, own]) => (now.inner.has(id) ? structureBetween(own, now.inner.get(id)) : [])),
];

/**
 * All that is to save from `base` to `now` (both readWhole): { changes, places, fits }. `places`: a change → where it
 * is (valueChanges); the nodes and wires have none. `fits`: a preset can hold all of it, being values alone. A model
 * file that only moved is no change.
 */
export function wholeChanges(base, now, names) {
    const places = new Map();
    const values = valueChanges(base, now, names, places).filter(change => change.kind !== 'place' || !places.delete(change));
    const nodes = structureChanges(base, now);
    return { changes: [...values, ...nodes], places, fits: !nodes.length };
}

/** The other places of `now` still holding the model file a change took out, as `places` are. */
export function sameModelElsewhere(now, change) {
    if (change.kind !== 'model' || !change.from) return [];
    const found = [];
    for (const [scope, nodes] of [['', now.root], ...now.inner]) {
        for (const node of nodes.values()) {
            for (const { name, index, value } of node.widgets) {
                if (value === change.from) found.push({ scope, node: node.id, row: { name, index } });
                else if (value?.lora === change.from) found.push({ scope, node: node.id, row: { name, index }, part: 'lora' });
            }
        }
    }
    return found;
}

/** Writes at `places` of `graph` what was there before, or `value`; the caller makes the Ctrl+Z step. A node gone since is left out. */
export function putInPlace(app, graph, places, value) {
    for (const { scope, node: id, row, part } of places) {
        const inside = scope ? graph.subgraphs?.get(scope) : graph;
        const node = inside?.getNodeById(Number(id)) || inside?.getNodeById(id);
        if (!node) continue;
        if (row.mode) {
            node.mode = row.a;
            inside.setDirtyCanvas?.(true, true);
            continue;
        }
        const put = value === undefined ? (part ? row.a[part] : row.a) : value;
        const whole = part ? { ...node.widgets[row.index].value, [part]: put } : put;
        applyNodeMaterialValues(app, node, [{ index: row.index, value: whole }], { record: false, unlisted: true });
    }
}

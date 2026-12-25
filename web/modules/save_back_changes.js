/**
 * What a canvas has unlike the saved workflow it came from (ui_canvas_save_back.js), its subgraphs' nodes too:
 * the changes in words' order (preset_changes.js), the nodes put in or taken out, and where each value sits, so
 * one change can be put back alone, or a model swapped at the other nodes that still use the old one. A model
 * file that only moved is no change. Pure but for putInPlace, which writes on the given graph.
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
 * The changes from `base` to `now` (both readWhole): { changes, places, fits }. `places`: a change → where it is,
 * [{ scope, node, row, part }] (`scope`: the subgraph's id, '' on the canvas itself); the nodes and wires have none.
 * `fits`: a preset can hold all of it, being values of the canvas's own nodes. `labelOf`, `files`: as changesBetween's.
 */
export function wholeChanges(base, now, { labelOf, files } = {}) {
    const places = new Map();
    const changes = [];
    let fits = true;
    const take = (own, set, scope, name, said) => {
        const at = new Map();
        for (const change of changesBetween(own, set, name, files, at)) {
            if (change.kind === 'place' || at.get(change).every(said)) continue;
            changes.push(change);
            places.set(change, at.get(change).map(place => ({ scope, ...place })));
            if (scope) fits = false;
        }
    };
    take(base.root, now.root, '', labelOf, () => false);
    const nodes = structureBetween(base.root, now.root);
    for (const [id, own] of base.inner) {
        const set = now.inner.get(id);
        if (!set) continue;
        // a value shown on the subgraph's box is the same one inside
        const outside = [...places.values()].flat().filter(place => now.root.get(place.node)?.type === id).map(place => place.row);
        take(own, set, id, undefined, ({ row }) => outside.some(one => one.aText === row.aText && one.bText === row.bText));
        nodes.push(...structureBetween(own, set));
    }
    if (nodes.length) fits = false;
    return { changes: [...changes, ...nodes], places, fits };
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

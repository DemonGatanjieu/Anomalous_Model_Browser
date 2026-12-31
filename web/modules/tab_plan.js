/**
 * What Tab can put beside a node (tab_complete.js), each choice as a plan that changes nothing yet: the new
 * nodes still off the canvas, where each stands, and the wires among them and to the nodes there. What usually
 * follows a node comes from the server (api/next_nodes.py: the user's workflows and ComfyUI's templates); which
 * wire goes where is read off the canvas. A new node's other inputs are fed too: from what already feeds the
 * same input nearby, else from the one line of that type there is, else by a node made for it. Where several
 * would do, the input stays open and the plan says so (`open`): no guess. Only new wires, plus the ones a piece
 * goes in between; no value of a node there is changed. Pure: the graph comes in, `make(type)` gives a new
 * node, or null for a type ComfyUI does not have.
 */

import { checkedValue, freeSpot, layered } from './canvas_build.js';
import { loraChain, modelLineStart, placeNodes } from './graph_splice.js';
import { fedBy, linkOf, needed } from './mcp_canvas_brief.js';

const GAP = 80;
const BELOW = 70;     // a loader that comes with the next node stands this much under the wire to it, title included
const MAX_NEW = 8;    // new nodes in one plan
const DEPTH = 3;      // how far back a missing input is followed
// What a run works on, not what it shares: taken from the canvas only where nothing has it yet.
const WORK = new Set(['IMAGE', 'LATENT', 'MASK', 'VIDEO', 'AUDIO']);
export const NEGATIVE = /negative|\bneg\b|负|反向|反面/i;
export const OPPOSITE = { positive: 'negative', negative: 'positive' };

const off = node => node.mode === 2 || node.mode === 4;
const concrete = type => typeof type === 'string' && type.trim() !== '' && !/[*,]/.test(type);
export const isEmpty = (node, input) => !input.widget && input.link == null && concrete(input.type) && needed(node, input);
const isUnder = (g, from, node) => from === node || fedBy(g, from, node.id);
const same = (a, b) => a.from === b.from && a.slot === b.slot;

function takers(g, { from, slot }) {
    return (from.outputs[slot].links || []).map(id => linkOf(g, id)).filter(Boolean)
        .map(link => ({ to: g.getNodeById(link.target_id), target: link.target_slot })).filter(link => link.to);
}

/** Every output of `type` on the canvas that `node` can take without a loop, it or what it feeds (`under`) being there. */
function sources(g, type, node, under) {
    return (g._nodes || []).filter(other => other !== node && !off(other)).flatMap(from => (from.outputs || [])
        .flatMap((output, slot) => (output.type === type ? [{ from, slot }] : [])))
        .filter(({ from }) => (!node.graph || !isUnder(g, from, node)) && (!under || !isUnder(g, from, under)));
}

/** Where a line of `type` ends (the last LoRA, not the loader before it): fed to a node that does not pass it on, or to none. */
function isEnd(g, source, type) {
    const links = takers(g, source);
    return !links.length || links.some(({ to }) => !(to.outputs || []).some(output => output.type === type));
}

/** What feeds input `input` (by name and type) of the node nearest above `start`, or null. */
function nearest(g, start, input) {
    const seen = new Set([start]);
    for (const node of seen) {
        for (const own of node.inputs || []) {
            const link = own.link == null ? null : linkOf(g, own.link);
            const from = link && g.getNodeById(link.origin_id);
            if (!from) continue;
            if (own.name === input.name && own.type === input.type && !off(from)) return { from, slot: link.origin_slot };
            seen.add(from);
        }
    }
    return null;
}

/** The one output on the canvas that should feed `input` of `node`: {source}, {several: true} or {}. */
function onCanvas(g, node, input, anchor, used, under) {
    const free = source => !used.some(other => same(other, source));
    const near = WORK.has(input.type) ? null : nearest(g, anchor, input);
    if (near && free(near) && near.from !== node) return { source: near };
    let ends = sources(g, input.type, node, under).filter(source => free(source) && isEnd(g, source, input.type));
    if (WORK.has(input.type)) ends = ends.filter(source => !takers(g, source).length);
    const feeds = (source, name) => takers(g, source).some(({ to, target }) => to.inputs[target]?.name === name);
    const other = OPPOSITE[input.name];
    if (other) ends = ends.filter(source => feeds(source, input.name) || !feeds(source, other));
    if (ends.length <= 1) return ends.length ? { source: ends[0] } : {};
    const named = ends.filter(source => feeds(source, input.name));
    if (named.length === 1) return { source: named[0] };
    const busy = ends.filter(source => takers(g, source).length);
    if (busy.length === 1) return { source: busy[0] };
    // Two prompts nothing has taken yet, for the positive and the negative input: the one titled so, else the upper one is positive.
    if (other && !busy.length && ends.length === 2) {
        const negative = source => NEGATIVE.test(source.from.title || '');
        const [first, second] = ends.sort((a, b) => negative(a) - negative(b) || a.from.pos[1] - b.from.pos[1] || a.from.pos[0] - b.from.pos[0]);
        return { source: input.name === 'negative' ? second : first };
    }
    return { several: true };
}

/** The boxes of new node `node` as the user last had them (`values`, as a workflow saves them): [[widget, value]], or none when one no longer fits. */
export function savedValues(node, values) {
    const boxes = (node.widgets || []).filter(widget => widget.type !== 'button' && widget.serialize !== false);
    if (!Array.isArray(values) || values.length < boxes.length) return [];
    try {
        return boxes.map((widget, at) => [widget, checkedValue(node.type, widget, values[at])]);
    } catch {
        return []; // a file that is gone: the node's own first choice stands
    }
}

/** A plan being made: new nodes by key, wires, boxes to set, and inputs left open. `under`: the node there that the new ones feed. */
export function draft(g, data, make, under = null) {
    const plan = { nodes: {}, wires: [], values: {}, open: [] };
    const fed = (node, target) => plan.wires.some(wire => wire.to === node && wire.target === target);
    const wire = (source, to, target) => plan.wires.push({ from: source.from, slot: source.slot, to, target });
    const add = (type) => {
        const node = Object.keys(plan.nodes).length < MAX_NEW ? make(type) : null;
        if (!node) return null;
        const key = `${type} ${Object.keys(plan.nodes).length + 1}`;
        plan.nodes[key] = node;
        plan.values[key] = savedValues(node, data.set?.[type]);
        return node;
    };
    /** A node made for `input`, or an output of one made already (a checkpoint's CLIP), that is no work of its own. */
    const made = (node, input) => {
        const shared = !WORK.has(input.type) && input.type !== 'CONDITIONING' && Object.values(plan.nodes).filter(other => other !== node)
            .flatMap(from => (from.outputs || []).flatMap((output, slot) => (output.type === input.type ? [{ from, slot }] : [])))[0];
        if (shared) return shared;
        for (const row of data.needs?.[node.type]?.[input.name] || []) {
            if (row.type !== input.type) continue;
            const from = add(row.node);
            const slot = from ? (from.outputs || []).findIndex(output => output.type === input.type) : -1;
            if (slot >= 0) return { from, slot, fresh: true };
        }
        return null;
    };
    /** Feeds the inputs `node` needs; `create`: with new nodes where the canvas has nothing. */
    const fill = (node, anchor, { create = true, depth = 0 } = {}) => {
        const used = plan.wires.filter(item => item.to === node);
        (node.inputs || []).forEach((input, target) => {
            if (!isEmpty(node, input) || fed(node, target)) return;
            const found = onCanvas(g, node, input, anchor, used, under);
            const source = found.source || (create && !found.several && depth < DEPTH ? made(node, input) : null);
            if (!source) {
                plan.open.push({ node, input: input.name });
                return;
            }
            wire(source, node, target);
            used.push(source);
            if (source.fresh) fill(source.from, anchor, { create, depth: depth + 1 });
        });
    };
    return { plan, wire, add, fill };
}

/** The wires from the canvas for what `nodes` (new ones, or one there) still need beside `wires`: { wires, open }. No node is made for them. */
export function feedRest(g, anchor, nodes, wires, under = null) {
    const { plan, fill } = draft(g, {}, () => null, under);
    plan.wires.push(...wires);
    for (const node of nodes) fill(node, anchor, { create: false });
    return plan;
}

/** `nodes` ({ key: node }), laid out at `spots`, as one block in the free place right of `node`, or (`left`) before it. */
export function stand(g, nodes, spots, node, left = false) {
    const size = [0, 1].map(at => Math.max(...Object.entries(spots).map(([key, spot]) => spot[at] + nodes[key].size[at])));
    const near = left ? { pos: [node.pos[0] - size[0] - 2 * GAP, node.pos[1]], size: [0, 0] } : node;
    const [x, y] = freeSpot({ size }, g._nodes || [], near);
    return Object.fromEntries(Object.entries(spots).map(([key, spot]) => [key, [spot[0] + x, spot[1] + y]]));
}

/** Where the new nodes of `plan` stand, as one block: right of `node`, what feeds `next` lower so the wire to it runs free, or (`left`) before it. */
export function place(g, plan, node, { next = null, left = false } = {}) {
    const keyOf = new Map(Object.entries(plan.nodes).map(([key, made]) => [made, key]));
    if (!keyOf.size) return { ...plan, spots: {} };
    const inside = plan.wires.filter(wire => keyOf.has(wire.from) && keyOf.has(wire.to)).map(wire => ({ from: keyOf.get(wire.from), to: keyOf.get(wire.to) }));
    const spots = layered(plan.nodes, inside, [0, 0]);
    if (next) {
        const column = spots[keyOf.get(next)][0];
        for (const spot of Object.values(spots)) if (spot[0] < column) spot[1] += next.size[1] + BELOW;
    }
    return { ...plan, spots: stand(g, plan.nodes, spots, node, left) };
}

/** `node`'s empty inputs fed: with what is on the canvas, and new nodes for what is not. Null when nothing is missing or nothing helps. */
export function planMissing(g, node, data, make) {
    if (!(node.inputs || []).some(input => isEmpty(node, input))) return null;
    const { plan, fill } = draft(g, data, make, node);
    fill(node, node);
    return plan.wires.some(wire => wire.to === node) ? { ...place(g, plan, node, { left: true }), focus: node } : null;
}

/** `node`'s output wired to the one node on the canvas still waiting for it, the rest of that node's inputs from the canvas. */
export function planJoin(g, node, data, make) {
    for (const [slot, output] of (node.outputs || []).entries()) {
        if (!concrete(output.type) || output.links?.length) continue;
        const waiting = (g._nodes || []).filter(to => to !== node && !off(to) && !fedBy(g, node, to.id)
            && (to.inputs || []).some(input => input.type === output.type && isEmpty(to, input)));
        if (waiting.length !== 1) continue;
        const [to] = waiting;
        const { plan, wire, fill } = draft(g, data, make);
        wire({ from: node, slot }, to, entrance(to, node, output.type, (to.inputs || []).map(input => input.name)));
        fill(to, node, { create: false });
        return { ...place(g, plan, node), focus: to };
    }
    return null;
}

/** Which input of `to` takes `node`'s output of `type`: the first empty one of `names`, no box of it unless `boxes`; a prompt titled negative goes to the negative one. */
export function entrance(to, node, type, names, boxes = false) {
    const open = names.map(name => (to.inputs || []).findIndex(input => input.name === name && input.type === type && (boxes || !input.widget) && input.link == null))
        .filter(at => at >= 0);
    const negative = open.find(at => to.inputs[at].name === 'negative');
    const positive = open.find(at => to.inputs[at].name === 'positive');
    if (negative !== undefined && positive !== undefined) return NEGATIVE.test(node.title || '') ? negative : positive;
    return open.length ? open[0] : -1;
}

/**
 * What usually follows `node`: a plan for each node type of `data.after`, those its output already feeds left out. An output
 * that goes somewhere already gets only the most usual one and what the user does themselves.
 */
export function plansNext(g, node, data, make) {
    const seen = new Set();
    const rows = (node.outputs || []).flatMap((output, slot) => {
        const fedTypes = new Set(takers(g, { from: node, slot }).map(({ to }) => to.type));
        const busy = fedTypes.size > 0;
        return (data.after?.[output.type] || []).map((row, rank) => ({ ...row, slot, rank, type: output.type, busy }))
            .filter(row => !fedTypes.has(row.node) && (!busy || row.own || !row.rank));
    // An output nothing takes yet first, then by how usual it is.
    }).sort((a, b) => a.busy - b.busy || a.rank - b.rank || a.slot - b.slot).filter(row => !seen.has(row.node) && seen.add(row.node));
    return rows.map(row => ({ type: row.node, own: row.own, busy: row.busy, plan: () => {
        const { plan, wire, add, fill } = draft(g, data, make);
        const next = add(row.node);
        const target = next ? entrance(next, node, row.type, row.inputs) : -1;
        if (target < 0) return null;
        wire({ from: node, slot: row.slot }, next, target);
        fill(next, node);
        return { ...place(g, plan, node, { next }), focus: next };
    } }));
}

/** A plan that shows where a LoRA goes (`way`: planLoraInsertion's), standing where AMB's window that picks it puts it. */
export function planLora(g, node, way, make) {
    const lora = make(way.clip ? 'LoraLoader' : 'LoraLoaderModelOnly');
    if (!lora) return null;
    const slot = (slots, type) => (slots || []).findIndex(item => item.type === type);
    const wires = way.outputs.flatMap(output => [
        { from: output.node, slot: output.slot, to: lora, target: slot(lora.inputs, output.type) },
        ...output.links.map(link => ({ from: lora, slot: slot(lora.outputs, output.type), to: link.targetNode, target: link.targetSlot, replace: true })),
    ]);
    placeNodes(g, node, [lora], way.direction);
    return { nodes: { lora }, wires, values: {}, open: [], spots: { lora: [...lora.pos] } };
}

/** The LoRA Tab shows on a line: one that takes a CLIP too, unless the LoRAs there take none, or there are none and the main model has none. */
export function takesClip(g, node) {
    const start = modelLineStart(g, node), loras = loraChain(g, start, 'MODEL');
    return (loras.length ? loras : [start]).some(at => [...(at.inputs || []), ...(at.outputs || [])].some(socket => socket.type === 'CLIP'));
}

/** A node of `type` to begin with at `anchor`, its boxes as the user last had them; null when ComfyUI has none. */
export function planStart(g, type, anchor, data, make) {
    const { plan, add } = draft(g, data, make);
    const node = add(type);
    return node && { ...place(g, plan, anchor), focus: node };
}

const SAMPLER_INPUTS = ['model', 'positive', 'negative', 'latent_image'];
export const isSampler = node => !off(node) && SAMPLER_INPUTS.every(name => (node.inputs || []).some(input => input.name === name));

/** The sampler `node` is part of: itself, the nearest one above it (`side` 'after': the picture's side), or the one it prompts ('before'). */
export function samplerOf(g, node) {
    if (isSampler(node)) return { sampler: node, side: 'at' };
    const seen = new Set([node]);
    for (const at of seen) {
        for (const input of at.inputs || []) {
            const from = g.getNodeById(linkOf(g, input.link)?.origin_id);
            if (from && isSampler(from)) return { sampler: from, side: 'after' };
            if (from) seen.add(from);
        }
    }
    const prompted = (node.outputs || []).flatMap((output, slot) => (output.type === 'CONDITIONING' ? takers(g, { from: node, slot }) : [])).map(({ to }) => to).filter(isSampler);
    return new Set(prompted).size === 1 ? { sampler: prompted[0], side: 'before' } : { sampler: null, side: '' };
}

/**
 * What Tab offers while a wire is being drawn from one socket (tab_drag.js): the choices for that socket alone, as plans like
 * tab_plan.js's. From an output comes a branch of its own, whatever that output feeds already; from an input comes what gives it.
 * The new node's other inputs are fed as ever, the picked node's others are left alone. The wire is let hang in a place, so there
 * the new node's socket comes, moved only as far as it takes to cover nothing. A port is { node, slot, side: 'out' | 'in', type,
 * via: the bend the wire was taken from }. Pure: the graph comes in, nothing on it is changed.
 */

import { layered } from './canvas_build.js';
import { entrances, giver, isWhole, last, waiting } from './tab_combos.js';
import { draft, entrance, feedRest } from './tab_plan.js';

const TITLE = 30;
const SLOT = 20;      // LiteGraph's height of a socket row
const BOX = 24;       // and of a box
const MARGIN = 20;    // kept free around a node
const GAP = 80;       // between a node and what feeds it
const TRIES = 500;

/** Where socket `slot` of a node that is not on the canvas is, from the node's corner: the sockets one below the other, a box's beside the box. */
export function socketSpot(node, slot, isInput) {
    if (!isInput) return [node.size[0], (slot + 0.7) * SLOT];
    const input = node.inputs[slot], free = node.inputs.filter(item => !item.widget);
    if (!input.widget) return [0, (free.indexOf(input) + 0.7) * SLOT];
    if (input.pos) return [0, input.pos[1]]; // ComfyUI has laid it out
    const at = (node.widgets || []).findIndex(widget => widget.name === input.widget.name);
    return [0, Math.max(free.length, node.outputs?.length || 0) * SLOT + (at + 0.5) * BOX];
}

const boxOf = (node, [x, y]) => [x, y - TITLE, x + node.size[0], y + node.size[1]];

/** The least move [x, y] that takes every one of `boxes` off `taken`, tried nearest first: each time just past what is in the way, to one of its sides. */
export function clearOf(taken, boxes) {
    const over = ([x, y], box, other) => box[0] + x < other[2] + MARGIN && box[2] + x > other[0] - MARGIN && box[1] + y < other[3] + MARGIN && box[3] + y > other[1] - MARGIN;
    const moves = [[0, 0]], seen = new Set(['0,0']);
    const far = ([x, y]) => Math.hypot(x, y);
    for (let left = TRIES; moves.length && left; left -= 1) {
        const [move] = moves.splice(moves.reduce((best, next, at) => (far(next) < far(moves[best]) ? at : best), 0), 1);
        const box = boxes.find(item => taken.some(other => over(move, item, other)));
        if (!box) return move;
        const other = taken.find(item => over(move, box, item)), [x, y] = move;
        for (const next of [[other[0] - MARGIN - box[2], y], [other[2] + MARGIN - box[0], y], [x, other[1] - MARGIN - box[3]], [x, other[3] + MARGIN - box[1]]]) {
            if (!seen.has(next.join()) && seen.add(next.join())) moves.push(next);
        }
    }
    return [Math.max(...taken.map(box => box[2])) + MARGIN - Math.min(...boxes.map(box => box[0])), 0]; // right of everything
}

const onCanvas = g => (g._nodes || []).map(node => boxOf(node, node.pos));
const moved = (spots, [x, y]) => Object.fromEntries(Object.entries(spots).map(([key, spot]) => [key, [spot[0] + x, spot[1] + y]]));
const boxesOf = (nodes, spots) => Object.entries(spots).map(([key, spot]) => boxOf(nodes[key], spot));

/** `nodes` as they stand to each other at `spots`, put so that socket `slot` of `entry` is at `at`, or as near as nothing is covered. */
function hangGroup(g, nodes, spots, { entry, slot, isInput }, at) {
    const own = spots[Object.keys(nodes).find(key => nodes[key] === entry)], socket = socketSpot(entry, slot, isInput);
    const put = moved(spots, [at[0] - own[0] - socket[0], at[1] - own[1] - socket[1]]);
    return moved(put, clearOf(onCanvas(g), boxesOf(nodes, put)));
}

/** The nodes of `plan`: `made` with its socket at `at`; what feeds it, made with it, before it and, where the wire comes in from there, under that. */
function hang(g, plan, made, slot, isInput, at) {
    const keyOf = new Map(Object.entries(plan.nodes).map(([key, node]) => [node, key])), own = keyOf.get(made);
    const spots = hangGroup(g, { [own]: made }, { [own]: [0, 0] }, { entry: made, slot, isInput }, at);
    const { [own]: _made, ...rest } = plan.nodes;
    if (!Object.keys(rest).length) return spots;
    const inside = plan.wires.filter(wire => keyOf.get(wire.from) in rest && keyOf.get(wire.to) in rest).map(wire => ({ from: keyOf.get(wire.from), to: keyOf.get(wire.to) }));
    const block = layered(rest, inside, [0, 0]);
    const width = Math.max(...Object.entries(block).map(([key, spot]) => spot[0] + rest[key].size[0]));
    const put = moved(block, [spots[own][0] - GAP - width, spots[own][1] + (isInput ? made.size[1] + GAP : 0)]);
    return { ...spots, ...moved(put, clearOf([...onCanvas(g), boxOf(made, spots[own])], boxesOf(rest, put))) };
}

/** The wire between the port and socket `slot` of `node`; one an input there has already gives way. */
const joined = (port, node, slot) => (port.side === 'out' ? { from: port.node, slot: port.slot, to: node, target: slot, ...(port.via != null && { via: port.via }) }
    : { from: node, slot, to: port.node, target: port.slot, replace: true });
const under = port => (port.side === 'in' ? port.node : null);

/** What usually goes at `port`: a plan for each of `rows`, what the server counted for this one socket ({node, own, inputs | type}). */
export function plansAt(g, port, rows, data, make, at) {
    return rows.map(row => ({ type: row.node, own: row.own, plan: () => {
        const { plan, add, fill } = draft(g, data, make, under(port));
        const made = add(row.node);
        const slot = !made ? -1 : port.side === 'out' ? entrance(made, port.node, port.type, row.inputs, true)
            : (made.outputs || []).findIndex(output => output.type === row.type);
        if (slot < 0) return null;
        plan.wires.push(joined(port, made, slot));
        fill(made, port.node);
        return { ...plan, spots: hang(g, plan, made, slot, port.side === 'out', at), focus: made };
    } }));
}

/** The user's combo `structure`, made off the canvas as `group`, at `port`: a plan, or null when it has no place for that wire. */
export function planComboAt(g, port, structure, group, at) {
    const out = port.side === 'out';
    const from = out || isWhole(group) ? null : giver(structure, group, port.node.inputs[port.slot]);
    const ends = out ? entrances(waiting(structure, group).filter(wait => wait.type === port.type), port.node).map(({ node, target }) => ({ node, slot: target }))
        : from ? [{ node: from.from, slot: from.slot }] : [];
    if (!ends.length) return null;
    const { wires, open } = feedRest(g, port.node, Object.values(group.nodes), [...group.wires, ...ends.map(({ node, slot }) => joined(port, node, slot))], under(port));
    return { nodes: group.nodes, wires, open, values: {}, focus: out ? last(group) : ends[0].node,
        spots: hangGroup(g, group.nodes, group.spots, { entry: ends[0].node, slot: ends[0].slot, isInput: out }, at) };
}

/** A ready piece (`plan`, from planGroup) as a branch at `port`: null when it takes nothing from that socket, or goes in between what is there. */
export function planPieceAt(g, port, plan, at) {
    const wire = plan.wires.find(item => item.from === port.node && item.slot === port.slot && !item.to.graph);
    if (!wire || plan.wires.some(item => item.replace)) return null;
    return { ...plan, spots: hangGroup(g, plan.nodes, plan.spots, { entry: wire.to, slot: wire.target, isInput: true }, at) };
}

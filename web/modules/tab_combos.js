/**
 * The user's own combos as choices for Tab (tab_complete.js): one kept as a group of nodes is a piece of a workflow, and the
 * wires it waits for (`structure.open`) say where it goes. After a node that gives such a wire; before a sampler or a save that
 * takes one; where it gives the same kind on again (five LoRAs, an upscale), it goes into the line between what is there; one
 * that waits for nothing feeds a node's empty inputs, or begins a canvas. Each is a plan as tab_plan.js makes them: nothing on
 * the canvas changes, no value the user kept is touched. Pure: `group` comes from combo_structure.js.
 */

import { findPort } from './combo_slots.js';
import { planLoraInsertion } from './graph_splice.js';
import { feedRest, isEmpty, isSampler, NEGATIVE, OPPOSITE, stand } from './tab_plan.js';

const SDXL = new Set(['SDXL', 'Pony', 'Illustrious', 'NoobAI']);
/** Whether what is made for one base model goes with the other; so long as one is not known, yes. */
export const goTogether = (one, two) => !one || !two || one === two || (SDXL.has(one) && SDXL.has(two));

const ends = node => Boolean(node.constructor?.nodeData?.output_node);
const concrete = type => type.trim() !== '' && !/[*,]/.test(type);

/** The outputs of the group nothing in it takes; those of a save or a preview are none. */
function exits({ nodes, wires }) {
    return Object.values(nodes).filter(node => !ends(node)).flatMap(from => (from.outputs || []).flatMap((output, slot) => {
        const type = String(output.type);
        return concrete(type) && !wires.some(wire => wire.from === from && wire.slot === slot) ? [{ from, slot, type }] : [];
    }));
}

/** `start` and every node of the group it leads to. */
function below(wires, start) {
    const seen = new Set([start]);
    for (const node of seen) for (const wire of wires) if (wire.from === node) seen.add(wire.to);
    return seen;
}

/** The node of the group everything runs to: the last one that feeds nothing in it. */
export const last = ({ nodes, wires }) => Object.values(nodes).filter(node => !wires.some(wire => wire.from === node)).at(-1);

const linksOf = (g, node, slot) => (node.outputs[slot].links || []).map(id => g.getLink(id)).filter(Boolean)
    .map(link => ({ targetNode: g.getNodeById(link.target_id), targetSlot: link.target_slot })).filter(link => link.targetNode);

/** Where at `node` wires of `types` come from: { direction, outputs: [{ node, slot, type, links }] }, as planLoraInsertion says it; null when nowhere. */
function lineAt(g, node, types) {
    const given = ends(node) ? [] : (node.outputs || []).map(output => String(output.type));
    const direction = given.some(type => types.has(type)) ? 'after' : 'before';
    if (types.has('MODEL') && (direction === 'after' ? given.includes('MODEL') : isSampler(node))) {
        const way = planLoraInsertion(g, node, direction, { textEncoder: types.has('CLIP') });
        return way.supported ? way : null;
    }
    if (direction === 'after') {
        return { direction, outputs: given.flatMap((type, slot) => (types.has(type) ? [{ node, slot, type, links: linksOf(g, node, slot) }] : [])) };
    }
    const at = (node.inputs || []).findIndex(input => !input.widget && input.link != null && types.has(String(input.type)));
    const link = at < 0 ? null : g.getLink(node.inputs[at].link), from = link && g.getNodeById(link.origin_id);
    return from ? { direction, outputs: [{ node: from, slot: link.origin_slot, type: String(node.inputs[at].type), links: [{ targetNode: node, targetSlot: at }] }] } : null;
}

/** The inputs of the group that wait for a wire: [{ node, name, type, target }]. */
export const waiting = (structure, group) => (structure.open || [])
    .map(({ node: key, name, type }) => ({ node: group.nodes[key], name, type, target: findPort(group.nodes[key]?.inputs, name, -1, type) }))
    .filter(wait => wait.target >= 0);

/** Which of the inputs that wait take `node`'s wire: all of one name (two samplers' model), else the prompt's side its title says, else the first. */
export function entrances(waits, node) {
    if (new Set(waits.map(wait => wait.name)).size < 2) return waits;
    const side = waits.filter(wait => wait.name === (NEGATIVE.test(node.title || '') ? 'negative' : 'positive'));
    return [side[0] || waits[0]];
}

/** The one output of the group for `input` of a node there, a prompt going to its own side: { from, slot }; null when it has none or several. */
export function giver(structure, group, input) {
    const roles = new Map((structure.slots || []).filter(slot => slot.kind === 'text' && slot.role).map(slot => [group.nodes[slot.node], slot.role]));
    const side = from => roles.get(from) || (NEGATIVE.test(from.title || '') ? 'negative' : 'positive');
    const fit = exits(group).filter(exit => exit.type === input.type && (!OPPOSITE[input.name] || side(exit.from) === input.name));
    return fit.length === 1 ? fit[0] : null;
}

/** The group on the line at `node`: fed from it and, where it hands the same kind on, between it and what it fed. */
function onLine(g, node, group, waits) {
    const line = lineAt(g, node, new Set(waits.map(wait => wait.type)));
    if (!line) return null;
    const out = exits(group), wires = [];
    let through = null;
    for (const { node: from, slot, type, links } of line.outputs) {
        const into = entrances(waits.filter(wait => wait.type === type), from);
        wires.push(...into.map(wait => ({ from, slot, to: wait.node, target: wait.target })));
        const on = out.filter(exit => exit.type === type && into.some(wait => below(group.wires, wait.node).has(exit.from)));
        if (on.length !== 1) continue;
        through ||= on[0].from;
        wires.push(...links.map(link => ({ from: on[0].from, slot: on[0].slot, to: link.targetNode, target: link.targetSlot, replace: true })));
    }
    if (!wires.length || (line.direction === 'before' && !through)) return null;
    return { wires, left: line.direction === 'before', focus: through || last(group) };
}

/** A group that waits for nothing, wired to the empty inputs of `node` it has something for; a whole workflow is no feed. */
function feeding(node, group, structure) {
    if (isWhole(group)) return null;
    const wires = (node.inputs || []).flatMap((input, target) => {
        const fit = isEmpty(node, input) && giver(structure, group, input);
        return fit ? [{ from: fit.from, slot: fit.slot, to: node, target }] : [];
    });
    return wires.length ? { wires, left: true, focus: node } : null;
}

/** Combo `structure`, made off the canvas as `group`, at `node`: a plan, or null when it does not go there. */
export function planCombo(g, node, structure, group) {
    const waits = waiting(structure, group);
    const way = structure.open?.length ? waits.length && onLine(g, node, group, waits) : feeding(node, group, structure);
    if (!way) return null;
    const { wires, open } = feedRest(g, node, [...Object.values(group.nodes), ...(way.focus === node ? [node] : [])], [...group.wires, ...way.wires]);
    return { nodes: group.nodes, wires, open, values: {}, spots: stand(g, group.nodes, group.spots, node, way.left), focus: way.focus };
}

/** Whether a group is a workflow that runs: it ends in a save or a preview. */
export const isWhole = group => Object.values(group.nodes).some(ends);

/** A group that waits for nothing, put at `anchor` by itself; its positive prompt is picked, to write in. */
export function planWhole(g, anchor, structure, group) {
    const prompt = (structure.slots || []).find(slot => slot.kind === 'text' && slot.role === 'positive');
    return { nodes: group.nodes, wires: group.wires, open: [], values: {}, spots: stand(g, group.nodes, group.spots, anchor), focus: group.nodes[prompt?.node] || last(group) };
}

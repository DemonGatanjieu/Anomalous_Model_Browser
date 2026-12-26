/**
 * Prompt boxes on the live canvas: which text boxes of a node take a prompt, and whether
 * that prompt is positive or negative. A prompt box is a multiline STRING input by the
 * node's own definition (ComfyUI's object_info), whatever the box is called. Its role is
 * the box's name when the node's author named it positive / negative; otherwise it comes
 * from the wiring: the node's outputs are followed down to an input named positive or
 * negative (a guider's single conditioning input counts as positive). What the user marked a box as goes before both:
 * kept in the node's properties, so with the workflow; one marked 'ignored' is no prompt to AMB. A box whose text comes by a link from another
 * node is no place to write: what stands in it is not used. promptBoxes leaves it out unless asked, and promptPlaces
 * goes back along the link to the box the text is written in. No DOM here.
 */

import { NON_STATIC_TYPE, REROUTES } from './prompt_link_resolve.js';

const POSITIVE_NAME = /^(positive|positive_prompt|text_positive|正面|正向|正面提示词|正向提示词)$/i;
const NEGATIVE_NAME = /^(negative|negative_prompt|text_negative|负面|反向|负面提示词|反向提示词)$/i;
const MAX_HOPS = 16;
const MARKS_KEY = 'anomalous_prompt_roles'; // in node.properties: { box name: mark }

/** What a user can mark a box as. */
export const PROMPT_MARKS = Object.freeze(['positive', 'negative', 'ignored']);

/** The mark of `node`'s box `name` (no name: the one its marked boxes share), '' for none. */
export function promptMark(node, name = null) {
    const marks = Object.entries(node?.properties?.[MARKS_KEY] || {})
        .filter(([box, mark]) => (name === null || box === name) && PROMPT_MARKS.includes(mark)).map(([, mark]) => mark);
    return new Set(marks).size === 1 ? marks[0] : '';
}

/** Marks `node`'s box `name`; '' takes the mark off, AMB tells by itself again. */
export function markPrompt(node, name, mark) {
    const { [name]: _, ...marks } = node.properties?.[MARKS_KEY] || {};
    if (mark) marks[name] = mark;
    node.properties ||= {};
    if (Object.keys(marks).length) node.properties[MARKS_KEY] = marks;
    else delete node.properties[MARKS_KEY];
}

/** 'positive' | 'negative' | '' for a box (or serialized widget) name that says so itself. */
export function promptNameRole(name) {
    const trimmed = String(name || '').trim();
    if (POSITIVE_NAME.test(trimmed)) return 'positive';
    if (NEGATIVE_NAME.test(trimmed)) return 'negative';
    return '';
}

function definition(type) {
    return globalThis.LiteGraph?.registered_node_types?.[type]?.nodeData || null;
}

function inputSpec(nodeData, name) {
    const input = nodeData?.input || {};
    return input.required?.[name] || input.optional?.[name] || null;
}

const isMultilineString = (spec) => Array.isArray(spec) && spec[0] === 'STRING' && Boolean(spec[1]?.multiline);

/** Whether nodes of this type have a prompt box (by their definition). */
export function typeTakesPrompt(type) {
    const input = definition(type)?.input || {};
    return [...Object.values(input.required || {}), ...Object.values(input.optional || {})].some(isMultilineString);
}

export function isPromptBox(node, widget) {
    if (typeof widget?.value !== 'string') return false;
    if (node?.type === 'PrimitiveNode') return widget.type === 'customtext'; // ComfyUI's page makes its box from the one it feeds
    const nodeData = node?.constructor?.nodeData || definition(node?.type);
    return isMultilineString(inputSpec(nodeData, widget.name));
}

const linkOf = (graph, id) => graph?.getLink?.(id) ?? graph?.links?.[id] ?? null;
const linkedInputs = node => (node?.inputs || []).filter(input => input?.link != null);
/** The input that gives a node's box its text by a link, if one does. */
const feedOf = (node, name) => linkedInputs(node).find(input => (input.widget?.name ?? input.name) === name);

function downstream(node, graph, muted) {
    const found = [];
    for (const output of node.outputs || []) {
        for (const linkId of output.links || []) {
            const link = linkOf(graph, linkId);
            const target = link && graph.getNodeById(link.target_id);
            if (target && (muted || target.mode !== 2)) found.push({ target, input: String(target.inputs?.[link.target_slot]?.name || '') });
        }
    }
    return found;
}

/**
 * Where a node's output ends up: { role: 'positive' | 'negative' | 'both' | '', samplers }
 * with the ids of the nodes whose positive / negative input it reaches. Muted nodes count only when there is no other
 * way: a stage switched off keeps its prompts' roles, and has no say in those of the one that runs.
 */
export function wiredRole(node, graph = node?.graph, samplerRole = null) {
    const running = followRole(node, graph, samplerRole, false);
    return running.role ? running : followRole(node, graph, samplerRole, true);
}

function followRole(node, graph, samplerRole, muted) {
    const roles = new Set();
    const samplers = new Set();
    if (!node || !graph) return { role: '', samplers };
    const seen = new Set([node.id]);
    let frontier = [node];
    for (let hop = 0; hop < MAX_HOPS && frontier.length; hop++) {
        const next = [];
        for (const current of frontier) {
            for (const { target, input } of downstream(current, graph, muted)) {
                const guider = /guider/i.test(target.type) && /^(conditioning|cond\d*)$/i.test(input);
                const role = /positive/i.test(input) || guider ? 'positive' : /negative/i.test(input) ? 'negative' : '';
                if (role) {
                    roles.add(role);
                    if (!samplerRole || role === samplerRole) samplers.add(target.id);
                } else if (!seen.has(target.id)) {
                    seen.add(target.id);
                    next.push(target);
                }
            }
        }
        frontier = next;
    }
    return { role: roles.size === 2 ? 'both' : [...roles][0] || '', samplers };
}

/** A node's prompt boxes: [{ index, widget, name, role, fed, mark }], role '' when nothing tells. Those `fed` by a link or marked `ignored` only when asked for: to tell what a node is, never to write. */
export function promptBoxes(node, { fed = false, ignored = false } = {}) {
    const boxes = (node?.widgets || []).flatMap((widget, index) => (
        isPromptBox(node, widget) ? [{ index, widget, name: widget.name, role: '', fed: Boolean(feedOf(node, widget.name)), mark: promptMark(node, widget.name) }] : []
    )).filter(box => (fed || !box.fed) && (ignored || box.mark !== 'ignored'));
    let wired = null;
    for (const box of boxes) {
        if (box.mark !== 'ignored') box.role = box.mark || promptNameRole(box.name) || (wired ||= wiredRole(node)).role;
    }
    return boxes;
}

/** The nodes text is written in on the way to `node`, by its links back. */
function writersOf(node, graph) {
    const found = [];
    const seen = new Set([node]);
    for (let at = 0, queue = [node]; at < queue.length && at < 40; at++) {
        if (promptBoxes(queue[at]).length) found.push(queue[at]);
        for (const input of linkedInputs(queue[at])) {
            if (!/^(string|\*)?$/i.test(input.type || '')) continue;
            const from = graph.getNodeById(linkOf(graph, input.link)?.origin_id);
            if (from && !seen.has(from)) { seen.add(from); queue.push(from); }
        }
    }
    return found;
}

/**
 * Where the text of `node`'s box `name`, fed by a link, is written: { node, box } when it comes as it is written there,
 * through reroutes and nodes that are one text box and nothing else. Any other way `box` is null: it may be joined,
 * picked or changed (`node` the one it comes from, `writers` those it is written in), or it is from outside this graph
 * (`node` null: a subgraph's input).
 */
function textSource(node, name, graph) {
    let feed = feedOf(node, name);
    let from = null;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
        const link = linkOf(graph, feed.link);
        from = graph.getNodeById(link?.origin_id);
        if (!from) return { node: null, box: null, writers: [] };
        const inputs = linkedInputs(from);
        const reroute = REROUTES.has(String(from.type).toLowerCase());
        const widgets = (from.widgets || []).filter(widget => widget.type !== 'button');
        const [box] = promptBoxes(from, { fed: true, ignored: true });
        const plain = reroute || (box && widgets.length === 1 && !from.isSubgraphNode?.() && !NON_STATIC_TYPE.test(from.type)
            && /^(string|\*)?$/i.test(from.outputs?.[link.origin_slot]?.type || ''));
        const passes = reroute || box?.fed;
        if (!plain || from.mode === 2 || from.mode === 4 || inputs.length !== (passes ? 1 : 0)) break;
        if (!passes) return { node: from, box, writers: [from] };
        [feed] = inputs;
    }
    return { node: from, box: null, writers: writersOf(from, graph) };
}

/**
 * Where `node`'s prompts are written: [{ node, box, role }], for a box fed by a link the one its text comes from, with
 * `into`, the node fed (`box` null, and `writers`, where it cannot be written in one place; see textSource).
 */
export function promptPlaces(node) {
    const places = [];
    for (const box of promptBoxes(node, { fed: true })) {
        const place = box.fed ? { ...textSource(node, box.name, node.graph), into: node } : { node, box };
        place.role = place.box?.role || box.role;
        if (place.box?.mark === 'ignored') continue;
        if (!place.box || !places.some(item => item.box?.widget === place.box.widget)) places.push(place); // one text for two boxes: once
    }
    return places;
}

/**
 * Whether a run would draw from nothing with nothing asked for: among `nodes` (those a run takes) one makes
 * an empty latent, and every positive prompt (`texts`, the boxes' words) is empty.
 */
export function promptMissing(nodes, texts) {
    return texts.length > 0 && !texts.some(text => String(text).trim()) && nodes.some(node => /^Empty.*Latent/i.test(node?.type || ''));
}

/** The text of a prompt envelope ({ positive, negative, singleText, primaryRole }) for a box of `role`. */
export function textForRole(envelope, role) {
    if (role === 'negative') return envelope.negative || '';
    if (role === 'positive' || role === 'both') return envelope.positive || '';
    return envelope.primaryRole === 'negative' ? envelope.negative : (envelope.positive || envelope.singleText || envelope.negative || '');
}

/**
 * What filling `node` with an envelope writes: [{ index, value, role }]. With `box` (one of
 * the node's boxes, chosen by the user) only that box, with the text of its role, or the
 * envelope's main text when the envelope has none of that role. Without it: every box that
 * has text of its own role; a node with one box of unknown role takes the main text.
 */
export function planPromptFill(node, envelope, box = null) {
    if (box) {
        const value = textForRole(envelope, box.role) || textForRole(envelope, '');
        return value ? [{ index: box.index, value, role: box.role }] : [];
    }
    const boxes = promptBoxes(node);
    const known = boxes.filter(item => item.role && textForRole(envelope, item.role));
    if (known.length) return known.map(item => ({ index: item.index, value: textForRole(envelope, item.role), role: item.role }));
    if (boxes.length === 1 && !boxes[0].role) {
        const value = textForRole(envelope, '');
        return value ? [{ index: boxes[0].index, value, role: '' }] : [];
    }
    return [];
}

/**
 * The one box on another node that takes the opposite role for the same sampler as
 * `node`'s output, or null (none, or more than one). Marked by the user and no sampler to be seen: the one other so.
 */
export function partnerBox(node, role, graph = node?.graph) {
    if (!graph || (role !== 'positive' && role !== 'negative')) return null;
    const { samplers } = wiredRole(node, graph);
    if (!samplers.size && !promptMark(node)) return null;
    const wanted = role === 'positive' ? 'negative' : 'positive';
    const found = [];
    for (const other of graph._nodes || []) {
        if (other === node) continue;
        const boxes = promptBoxes(other).filter(box => box.role === wanted);
        if (!boxes.length) continue;
        const reach = wiredRole(other, graph).samplers;
        if (samplers.size ? [...reach].some(id => samplers.has(id)) : !reach.size && boxes.every(box => box.mark)) found.push(...boxes.map(box => ({ node: other, box })));
    }
    return found.length === 1 ? found[0] : null;
}

/** Change exactly one literal occurrence, keeping surrounding whitespace and punctuation. */
export function replaceFragment(old, find, replacement) {
    const at = old.indexOf(find);
    if (!find || at < 0 || old.lastIndexOf(find) !== at) {
        throw new Error('Need one exact match. Use a longer unique fragment or select the intended node_id.');
    }
    return old.slice(0, at) + replacement + old.slice(at + find.length);
}

export function activePositiveBoxes(graph) {
    return graph._nodes.filter(node => node.mode !== 2 && node.mode !== 4)
        .flatMap(node => promptBoxes(node).filter(box => box.role === 'positive').map(box => ({ node, widget: box.widget })));
}

export function hasTrigger(text, word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(text);
}

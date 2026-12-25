/**
 * Where a ready-made block (api/reference_blocks.py) goes on the canvas: the roles its links name,
 * found on the graph by their sockets, never by title or position. "$sampler" is the sampler
 * (model, positive, negative and latent_image in), "$decode" the node decoding its latent,
 * "$save" the output node that decode's picture reaches (past a stitch put in between). In a link,
 * ["$decode", 0] is that node's own output and ["$sampler.positive", "*"] whatever feeds that
 * input, a longer path ("$sampler.positive.clip") followed upstream one input at a time; wire_to
 * may be a role too. A node of the block "like" a role takes that node's settings of the same
 * name (a second sampler with the first one's steps and cfg); one that "replaces" a role, or what feeds
 * one ("$sampler.positive"), also takes its links in and out, and the old node goes (LanPaint's sampler in
 * the KSampler's place, a prompt box that sees a picture in the plain one's).
 * "$loader" is the node the sampler's model comes from, past its LoRAs (a second model loader "like" it).
 * A node "copy_of" a path ("$sampler.model") is a copy of the model line feeding it: its loader and
 * LoRAs as new nodes with their settings, past bypassed nodes and control patches (a Tile on the first
 * pass is not the second's); the block's key is the copy's last node, its loader titled as the node is
 * (a redraw's own model, which the AI swaps for a second one with set_model, the LoRAs kept).
 * A path ending in a model ("$sampler.model") stops before a control patch on it (a Tile LLLite is its pass's).
 * Several samplers: near_node_id names the one, else nothing changes and they are listed. A chain of
 * blocks (block_chain.py) also names the output node the next block goes on from (save_node_id): its
 * picture is the step before's, where a sampler's own decode would reach an older one.
 */

import { linkOf } from './mcp_canvas_brief.js';

const SAMPLER_INPUTS = ['model', 'positive', 'negative', 'latent_image'];
const OFF = new Set([2, 4]); // muted, bypassed
const CONTROL = /lllite|controlnet|t2iadapter|ipadapter/i;
const SIZE_BOUND = /lllite|controlnet|t2iadapter/i; // patches holding a picture of their pass's size (an IP-Adapter's fits any)

const upper = type => String(type ?? '').toUpperCase();
const inputNamed = (node, name) => (node?.inputs || []).find(item => String(item.name).toLowerCase() === name.toLowerCase());
const label = node => `#${node.id} ${node.title || node.type}`;

function numberWidget(node, name) {
    const value = Number(node?.widgets?.find(widget => widget.name === name)?.value);
    return Number.isInteger(value) && value >= 16 && value <= 4096 ? value : null;
}

/** A whole number (16–4096) in box `name` of `node`: its own value, or the number node wired into it. */
function sizeNumber(g, node, name) {
    const input = (node.inputs || []).find(item => (item.widget?.name ?? item.name) === name);
    const link = input?.link == null ? null : linkOf(g, input.link);
    if (!link) return numberWidget(node, name);
    const from = g.getNodeById(link.origin_id);
    const numbers = (from?.widgets || []).filter(widget => typeof widget.value === 'number');
    return numbers.length === 1 ? numberWidget(from, numbers[0].name) : null;
}

const SIZE_TEXT = /\b(\d{2,4})\s*[x×*]\s*(\d{2,4})\b/;

/** A size picked from a list ("832x1216 (portrait)"), as a resolution preset node offers it. */
function sizeText(node) {
    for (const widget of node.widgets || []) {
        const match = typeof widget.value === 'string' && SIZE_TEXT.exec(widget.value);
        const [width, height] = match ? [Number(match[1]), Number(match[2])] : [];
        if (width >= 16 && height >= 16 && width <= 4096 && height <= 4096) return { width, height };
    }
    return null;
}

/**
 * The size of the picture a sampler works on, up its latent: past reroutes, bypassed nodes and nodes passing a
 * latent on (an upscale by a factor scales it; another sampler there is a pass before this one) to the node
 * that sets it, by width and height (typed, or wired from a number node) or a "832x1216" picked from a list.
 * {width, height, passes} or {} when no such node is reached.
 */
export function latentSource(g, sampler) {
    const { width, height, passes } = latentOwner(g, sampler);
    return width ? { width, height, passes } : {};
}

/** latentSource with the node that sets the size, and what the nodes after it scale it by. */
function latentOwner(g, sampler) {
    let node = sampler, factor = 1, passes = 0;
    for (let hop = 0; hop < 24; hop++) {
        const pins = (node.inputs || []).filter(item => item.link != null && (node.type === 'Reroute' || upper(item.type) === 'LATENT'));
        if (pins.length !== 1) return {};
        const link = linkOf(g, pins[0].link);
        node = link ? g.getNodeById(link.origin_id) : null;
        if (!node || node.mode === 2) return {};
        if (node.type === 'Reroute' || node.mode === 4) continue;
        const width = sizeNumber(g, node, 'width'), height = sizeNumber(g, node, 'height');
        if (!width !== !height) return {};
        const own = width && height ? { width, height }
            : (node.inputs || []).some(item => upper(item.type) === 'LATENT') ? null : sizeText(node);
        if (own) return { node, factor, width: Math.round(own.width * factor), height: Math.round(own.height * factor), passes };
        if (SAMPLER_INPUTS.every(name => inputNamed(node, name))) passes += 1;
        const by = Number(node.widgets?.find(widget => widget.name === 'scale_by')?.value);
        if (Number.isFinite(by) && by > 0) factor *= by;
    }
    return {};
}

/** The node whose own width and height set the size `sampler` draws at, to change it there; an error when a wire, a list or an
 * earlier pass decides it. */
export function sizeNode(g, sampler) {
    const { node, factor, passes } = latentOwner(g, sampler);
    const typed = name => numberWidget(node, name) && !(node.inputs || []).some(item => (item.widget?.name ?? item.name) === name && item.link != null);
    if (node && factor === 1 && !passes && typed('width') && typed('height')) return node;
    throw new Error('The picture has another shape than the draft and its size is not typed into one node here: set the size to the draft\'s shape first. Nothing added.');
}

/** The size of the picture the sampler works on ({width, height}, see latentSource), or {}. */
export function latentSize(g, sampler) {
    const { width, height } = latentSource(g, sampler);
    return width ? { width, height } : {};
}

/** The words typed into the node feeding `sampler`'s positive prompt; '' when there are none or a wire brings them. */
export function positiveWords(g, sampler) {
    const link = linkOf(g, inputNamed(sampler, 'positive')?.link);
    const node = link && g.getNodeById(link.origin_id);
    const box = (node?.widgets || []).find(widget => /^(text|prompt)$/.test(widget.name) && typeof widget.value === 'string');
    const wired = box && (node.inputs || []).some(item => (item.widget?.name ?? item.name) === box.name && item.link != null);
    return box && !wired ? box.value : '';
}

function takers(g, node, slot) {
    return ((node.outputs || [])[slot]?.links || []).map(id => linkOf(g, id)).filter(Boolean)
        .map(link => g.getNodeById(link.target_id)).filter(item => item && !OFF.has(item.mode));
}

const isOutput = node => node.constructor?.nodeData?.output_node || !(node.outputs || []).length;

/** The output node the picture at `node`'s `slot` reaches, through nodes passing a picture on. */
function outputOf(g, node, slot, seen = new Set()) {
    for (const next of takers(g, node, slot)) {
        if (seen.has(next)) continue;
        seen.add(next);
        if (isOutput(next)) return next;
        const picture = (next.outputs || []).findIndex(item => upper(item.type) === 'IMAGE');
        const found = picture < 0 ? null : outputOf(g, next, picture, seen);
        if (found) return found;
    }
    return null;
}

/** A node's settings by name ({steps: 30, cfg: 5}), buttons left out. */
function settingsOf(node) {
    return Object.fromEntries((node.widgets || []).filter(item => item?.name && item.type !== 'button').map(item => [item.name, item.value]));
}

/** The node `node`'s model comes from, through the nodes passing a MODEL on (LoRAs): the loader. */
function loaderOf(g, node) {
    let at = node;
    for (let hop = 0; hop < 30; hop++) {
        const id = inputNamed(at, 'model')?.link;
        const link = id == null ? null : linkOf(g, id);
        const from = link && g.getNodeById(link.origin_id);
        if (!from) break;
        at = from;
    }
    return at === node ? null : at;
}

const samplersOf = g => (g._nodes || []).filter(node => !OFF.has(node.mode) && SAMPLER_INPUTS.every(name => inputNamed(node, name)));

/** The sampler with no other before it, where the picture begins and a draft goes in; null: none, or several. */
export function firstSampler(g) {
    const all = new Set(samplersOf(g));
    const first = [...all].filter((sampler) => {
        const seen = new Set([sampler]);
        for (const node of seen) for (const input of node.inputs || []) {
            const from = g.getNodeById(linkOf(g, input.link)?.origin_id);
            if (from) seen.add(from);
        }
        return ![...seen].some(node => node !== sampler && all.has(node));
    });
    return first.length === 1 ? first[0] : null;
}

/** The roles on graph `g`: {sampler, decode, save, loader}; decode, save and loader may be missing. `saveId`
 * names the output node itself (a chain's step before). */
export function findRoles(g, nearId = null, saveId = null) {
    const samplers = samplersOf(g);
    let sampler = nearId == null ? null : samplers.find(node => String(node.id) === String(nearId));
    if (!sampler) {
        if (samplers.length !== 1) {
            throw new Error(samplers.length
                ? `Several samplers on the canvas (${samplers.map(label).join(', ')}): near_node_id names the one this block goes with (a step after the others: the last one). Nothing added.`
                : 'No sampler (KSampler) on the canvas: open a workflow that makes the picture first (open_workflow). Nothing added.');
        }
        [sampler] = samplers;
    }
    const latent = (sampler.outputs || []).findIndex(item => upper(item.type) === 'LATENT');
    const decode = takers(g, sampler, latent).find(node => inputNamed(node, 'samples')
        && (node.outputs || []).some(item => upper(item.type) === 'IMAGE')) || null;
    const picture = decode ? decode.outputs.findIndex(item => upper(item.type) === 'IMAGE') : -1;
    const save = saveId != null ? g.getNodeById(saveId) : decode ? outputOf(g, decode, picture) || takers(g, decode, picture)[0] || null : null;
    if (saveId != null && !save) throw new Error(`No node #${saveId} on the canvas to go on from. Nothing added.`);
    return { sampler, decode, save, loader: loaderOf(g, sampler) };
}

function upstream(g, node, path, ref) {
    let at = node, slot = null;
    for (const name of path) {
        const id = inputNamed(at, name)?.link;
        const link = id == null ? null : linkOf(g, id);
        if (!link) throw new Error(`${ref}: nothing is wired into ${label(at)}'s ${name}. Nothing added.`);
        at = g.getNodeById(link.origin_id);
        slot = link.origin_slot;
    }
    // A control patch on a model line (a Tile LLLite) is its own pass's: its picture is that pass's size, and a
    // block's sampler drawing other sizes (an enlargement, a face's crop) would break on it. Take the model before it.
    while (path[path.length - 1] === 'model' && SIZE_BOUND.test(at?.type || '')) {
        const id = inputNamed(at, 'model')?.link;
        const link = id == null ? null : linkOf(g, id);
        if (!link) break;
        at = g.getNodeById(link.origin_id);
        slot = link.origin_slot;
    }
    return [`#${at.id}`, slot];
}

/** Group `nodes` (add_nodes' API form) with its roles resolved on graph `g`; a group naming none comes back as it is. */
export function placeRoles(g, nodes, nearId = null, saveId = null) {
    if (!JSON.stringify(nodes).includes('"$')) return nodes;
    const roles = findRoles(g, nearId, saveId);
    const role = (name, ref) => {
        const node = roles[name];
        const what = { decode: 'VAE Decode', save: 'Save Image', loader: 'model loader' }[name] || name;
        if (!node) throw new Error(`${ref}: no ${name} on the canvas (the sampler's ${what}). Nothing added.`);
        return node;
    };
    const link = (value) => {
        if (!Array.isArray(value) || typeof value[0] !== 'string' || !value[0].startsWith('$')) return value;
        const [name, ...path] = value[0].slice(1).split('.');
        return path.length ? upstream(g, role(name, value[0]), path, value[0]) : [`#${role(name, value[0]).id}`, value[1]];
    };
    const target = value => (typeof value === 'string' && value.startsWith('$') ? role(value.slice(1), value).id : value);
    // "like" a path ("$sampler.positive"): the node feeding it (a second prompt with the first one's text).
    const nodeAt = (ref) => {
        const [name, ...path] = ref.slice(1).split('.');
        return path.length ? g.getNodeById(Number(upstream(g, role(name, ref), path, ref)[0].slice(1))) : role(name, ref);
    };
    const gone = new Set(Object.values(nodes).filter(spec => spec.replaces).map(spec => nodeAt(spec.replaces)));
    return Object.fromEntries(Object.entries(nodes).flatMap(([key, { like, replaces, copy_of: copyOf, ...spec }]) => {
        if (copyOf) return modelCopy(g, key, nodeAt(copyOf), spec._meta?.title, copyOf);
        const inputs = Object.fromEntries(Object.entries(spec.inputs || {}).map(([name, value]) => [name, link(value)]));
        const placed = { ...spec, inputs,
            ...(spec.wire_to == null ? {} : { wire_to: Array.isArray(spec.wire_to) ? spec.wire_to.map(target) : target(spec.wire_to) }) };
        const model = like || replaces ? nodeAt(like || replaces) : null;
        if (model) placed.carry = settingsOf(model);
        if (replaces) Object.assign(placed, takenOver(g, model, inputs, gone));
        return [[key, placed]];
    }));
}

/** The model line ending at `last` as group entries [[key, spec]], loader first, the last one under `key`. */
function modelCopy(g, key, last, title, ref) {
    const line = [];
    for (let at = last, hop = 0; at && hop < 30; hop++) {
        if (!OFF.has(at.mode) && !CONTROL.test(at.type)) line.unshift(at);
        const id = inputNamed(at, 'model')?.link;
        const link = id == null ? null : linkOf(g, id);
        at = link ? g.getNodeById(link.origin_id) : null;
    }
    if (!line.length || inputNamed(line[0], 'model')) throw new Error(`${ref}: no model loader feeds it on the canvas. Nothing added.`);
    const keys = line.map((node, at) => (at === line.length - 1 ? key : `${key}_${at + 1}`));
    return line.map((node, at) => {
        const inputs = {};
        for (const input of node.inputs || []) {
            const link = input.link == null ? null : linkOf(g, input.link);
            if (String(input.name).toLowerCase() === 'model') inputs[input.name] = [keys[at - 1], 0];
            else if (link) inputs[input.name] = [`#${link.origin_id}`, link.origin_slot];
        }
        return [keys[at], { class_type: node.type, inputs, carry: settingsOf(node), ...(at === 0 && title ? { _meta: { title } } : {}) }];
    });
}

/** What a node replacing `old` takes from it: the links into it the block does not give (`kept`,
 * wired where the new node has that input), where its outputs went (`feeds`), and its id to remove. */
function takenOver(g, old, inputs, gone) {
    const kept = {}, feeds = [];
    for (const input of old.inputs || []) {
        const link = input.link == null ? null : linkOf(g, input.link);
        const from = link && g.getNodeById(link.origin_id);
        if (from && !gone.has(from) && !Object.keys(inputs).some(name => name.toLowerCase() === String(input.name).toLowerCase())) {
            kept[input.name] = [`#${from.id}`, link.origin_slot];
        }
    }
    (old.outputs || []).forEach((output, slot) => (output.links || []).map(id => linkOf(g, id)).filter(Boolean).forEach(link => {
        const to = g.getNodeById(link.target_id);
        if (to && !gone.has(to)) feeds.push({ output: output.name, to: to.id, input: to.inputs[link.target_slot].name });
    }));
    return { kept, feeds, replaces: old.id };
}

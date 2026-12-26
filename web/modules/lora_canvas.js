/**
 * The LoRAs on a canvas and the positive prompt their words belong in. LoRAs: every box that names one, in
 * whatever node pack's node (told by the box, not by the node: its name, or its list being ComfyUI's LoRA
 * list), a stack's rows each, and rgthree's Power Lora Loader's, with whether it is on, muted, bypassed or
 * a row switched off. A LoRA's prompt is found by the links, never by title or place: its model line (or
 * LoRA stack, or pipe) followed down to the samplers it reaches, then the positive prompt boxes wired into
 * those samplers (prompt_boxes.js). Where the links end in a node that cannot be read, the LoRA counts as
 * going with the prompt: nothing is said to be missing that may be there. Current node remembers the chosen
 * widget per loader; a disconnected widget is never a target.
 */

import { loraList, POWER_LORA, powerLoraRows } from './lora_nodes.js';
import { MODEL_FILE_PATTERN } from './model_picker.js';
import { promptBoxes, wiredRole } from './prompt_boxes.js';

const MAX_HOPS = 24;
const OFF = { 2: 'muted', 4: 'bypassed' };
const PLACEHOLDER = /^(none|null|undefined)?$/i;

const loraWidget = node => (node?.widgets || []).find(widget => widget.name === 'lora_name' && typeof widget.value === 'string');
const modelFileWidget = node => (node?.widgets || []).find(widget => typeof widget?.value === 'string' && MODEL_FILE_PATTERN.test(widget.value) && !isLoraBox(widget));
// What carries a LoRA on: the model, a stack of LoRAs, a loader's pipe.
const CARRIES_MODEL = /^\*$|MODEL|LORA|PIPE/i;

/** Whether a box holds a LoRA's file: by its name, or, whatever it is called, by its list being ComfyUI's LoRA list. */
function isLoraBox({ name, value, options }) {
    if (typeof value !== 'string') return false;
    if (/lora/i.test(name || '')) return name === 'lora_name' || PLACEHOLDER.test(value) || MODEL_FILE_PATTERN.test(value);
    const [values, all] = [options?.values, loraList()];
    return Array.isArray(values) && all.length > 0 && values.length >= all.length && values.at(-1) === all.at(-1);
}

/**
 * The LoRAs chosen in `node`: [{ name, row, on }], `row` null in a node with one box. A stack's rows go by the
 * number in their name: past the count the node shows (num_loras, lora_count) there is none, and one is off by its
 * own switch (switch_1) or the node's (toggle).
 */
function loraRows(node) {
    if (node.type === POWER_LORA) return powerLoraRows(node).map((row, index) => ({ name: row.lora || '', row: index, on: row.on })).filter(row => !PLACEHOLDER.test(row.name));
    const said = name => (node.widgets || []).find(widget => widget.name === name)?.value;
    const boxes = (node.widgets || []).filter(isLoraBox);
    const count = said('num_loras') ?? said('lora_count');
    return boxes.flatMap((box, index) => {
        const nth = Number(/\d+/.exec(box.name)?.[0]);
        if (PLACEHOLDER.test(box.value) || nth > count) return [];
        const off = said('toggle') === false || [false, 'Off'].includes(said(`switch_${nth}`));
        return [{ name: box.value, row: boxes.length > 1 ? index : null, on: !off }];
    });
}

/** Whether the node is a LoRA loader of ComfyUI's kind (one file in its lora_name box). */
export function isLoraLoader(node) {
    return Boolean(loraWidget(node)) && /lora/i.test(String(node?.type || ''));
}

/** Whether the node is a main-model loader (Checkpoint / UNet / Diffusion / GGUF) outputting MODEL, not one changing the model it is given (a LoRA stack, a control). */
export function isBaseModelLoader(node) {
    if (!node || node.type === POWER_LORA || isLoraLoader(node)) return false;
    if ((node.inputs || []).some(input => input?.name === 'model' && String(input.type || 'MODEL').toUpperCase() === 'MODEL')) return false;
    return (node.outputs || []).some(output => String(output?.type || '').toUpperCase() === 'MODEL');
}

/** [{ node, name, row, state }]: row is a stack's row (null in a node with one LoRA); state 'on' | 'muted' | 'bypassed' | 'off'. */
export function canvasLoras(graph) {
    return (graph?._nodes || []).flatMap(node => loraRows(node).map(({ name, row, on }) => ({ node, name, row, state: on ? OFF[node.mode] || 'on' : 'off' })));
}

/** The canvas of the workflow `graph` is in, and its subgraphs. */
function levelsOf(graph) {
    const root = graph?.rootGraph || graph;
    return [root, ...(root?.subgraphs?.values?.() || [])].filter(Boolean);
}

/** The names of the LoRAs anywhere in the workflow `graph` is in. */
export const workflowLoras = graph => levelsOf(graph).flatMap(canvasLoras).map(entry => entry.name);

const slashed = path => path.replace(/\\/g, '/').toLowerCase();

/** Whether a node anywhere in the workflow names the LoRA file `name` in a box not read as a LoRA's, or as <lora:name:1> in a text. */
export function isLoraNamed(graph, name) {
    const wanted = slashed(name);
    const stem = wanted.replace(MODEL_FILE_PATTERN, '');
    const written = text => [...text.matchAll(/<lora:([^:>]+)/gi)].map(match => slashed(match[1].trim()).replace(MODEL_FILE_PATTERN, ''));
    const says = text => slashed(text) === wanted || written(text).some(item => item === stem || item === stem.split('/').pop());
    return levelsOf(graph).some(level => (level._nodes || []).some(node => (node.widgets || []).some(({ value }) => (
        [value, ...(value && typeof value === 'object' ? Object.values(value) : [])].some(item => typeof item === 'string' && says(item))))));
}

/** [{ node, name, row: null, state }] of main-model loaders on `graph` holding a model file. */
export function canvasMainModels(graph) {
    const found = [];
    for (const node of graph?._nodes || []) {
        if (!isBaseModelLoader(node)) continue;
        const widget = modelFileWidget(node);
        if (widget && !PLACEHOLDER.test(widget.value)) found.push({ node, name: widget.value, row: null, state: OFF[node.mode] || 'on' });
    }
    return found;
}

function linkOf(graph, id) {
    return graph.getLink?.(id) ?? graph.links?.[id] ?? null;
}

/**
 * Where `node`'s model goes, through LoRAs, stacks, patches and reroutes: { samplers (their ids), lost }, `lost` when
 * a way ends in a node that is no sampler to be seen (a pack's own sampler on a pipe, a Set node, a subgraph's output).
 */
function modelWay(graph, node) {
    const samplers = new Set();
    let lost = false;
    const seen = new Set([node.id]);
    let frontier = [node];
    for (let hop = 0; hop < MAX_HOPS && frontier.length; hop++) {
        const next = [];
        for (const current of frontier) {
            const links = (current.outputs || []).filter(output => CARRIES_MODEL.test(output.type || '')).flatMap(output => output.links || []);
            if (!links.length && current !== node) lost = true;
            for (const id of links) {
                const link = linkOf(graph, id);
                const target = link && graph.getNodeById(link.target_id);
                if (link && !target) lost = true;
                if (!target || target.mode === 2 || seen.has(target.id)) continue;
                seen.add(target.id);
                const inputs = (target.inputs || []).map(input => String(input.name || '').toLowerCase());
                if (inputs.includes('positive') || /guider/i.test(target.type)) samplers.add(target.id);
                else next.push(target);
            }
        }
        frontier = next;
    }
    return { samplers, lost };
}

/**
 * The models a prompt node's words go with, main models first: those feeding a sampler `node`'s positive output
 * reaches and those whose way cannot be followed to one, or all of them when none does (no node, nothing wired). A
 * graph with no model of its own (a subgraph) gives those of the whole workflow. [{ node, name, row, state, main }].
 */
export function modelsFor(graph, node = null) {
    const on = level => [...canvasMainModels(level).map(entry => ({ ...entry, main: true })), ...canvasLoras(level).map(entry => ({ ...entry, main: false }))];
    const own = on(graph);
    if (!own.length) return levelsOf(graph).filter(level => level !== graph).flatMap(on);
    const samplers = node ? wiredRole(node, graph, 'positive').samplers : new Set();
    const near = samplers.size ? own.filter(entry => {
        const way = modelWay(graph, entry.node);
        return way.samplers.size ? [...way.samplers].some(id => samplers.has(id)) : way.lost;
    }) : [];
    return near.length ? near : own;
}

/** The positive prompt boxes [{ node, box }] for `node`'s LoRAs: those wired into the samplers its model reaches; none so, those the user marked whose way is not to be seen. */
export function promptTargets(graph, node) {
    const { samplers, lost } = modelWay(graph, node);
    if (!samplers.size && !lost) return [];
    const found = [];
    const marked = [];
    for (const other of graph._nodes || []) {
        if (other.mode === 2 || other.mode === 4) continue;
        const boxes = promptBoxes(other).filter(box => box.role === 'positive' || box.role === 'both');
        if (!boxes.length) continue;
        const reach = wiredRole(other, graph, 'positive').samplers;
        if ([...reach].some(id => samplers.has(id))) found.push(...boxes.map(box => ({ node: other, box })));
        else if (!reach.size) marked.push(...boxes.filter(box => box.mark).map(box => ({ node: other, box })));
    }
    return found.length ? found : marked;
}

const pickedBoxes = new WeakMap();
const preferenceKey = 'anomalous_lora_prompt_targets';

function workflowSlot(graph, node) {
    return typeof graph?.id === 'string' && graph.id ? JSON.stringify([graph.id, node.id, node.type]) : '';
}

function preferences() {
    try {
        const values = JSON.parse(globalThis.localStorage?.getItem(preferenceKey) || '[]');
        return Array.isArray(values) ? values : [];
    } catch { return []; }
}

export function chooseTarget(carrier, target) {
    pickedBoxes.set(carrier, target.box.widget);
    const slot = workflowSlot(carrier.graph, carrier);
    if (!slot) return;
    const kept = preferences().filter(row => row?.slot !== slot).slice(-63);
    kept.push({ slot, id: target.node.id, type: target.node.type, widget: target.box.name });
    try { globalThis.localStorage?.setItem(preferenceKey, JSON.stringify(kept)); } catch { /* session choice still applies */ }
}

/** Prefer the positive box being edited, then the loader's remembered, still-connected box. */
export function soleTarget(graph, node, preferred = null) {
    const targets = promptTargets(graph, node);
    if (targets.length === 1) return { target: targets[0], targets };
    const mine = preferred ? targets.filter(item => item.node === preferred) : [];
    if (mine.length === 1) return { target: mine[0], targets };
    const picked = targets.find(item => item.box.widget === pickedBoxes.get(node));
    if (picked) return { target: picked, targets };
    if (!targets.length) return { target: null, reason: 'none', targets };
    const slot = workflowSlot(graph, node);
    const saved = slot && preferences().find(row => row?.slot === slot);
    const match = saved && targets.find(item => item.node.id === saved.id && item.node.type === saved.type && item.box.name === saved.widget);
    if (match) pickedBoxes.set(node, match.box.widget);
    return { target: match || targets[0], targets };
}

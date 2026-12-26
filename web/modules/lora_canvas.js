/**
 * The LoRAs on a canvas and the positive prompt their words belong in. LoRAs: every LoRA loader's
 * chosen file (a node with a lora_name drop-down) and each row of rgthree's Power Lora Loader, with
 * whether it is on, muted, bypassed or a row switched off. A LoRA's prompt is found by the links, never
 * by title or place: its model line followed down to the samplers it reaches, then the positive
 * prompt boxes wired into those samplers (prompt_boxes.js). Current node remembers the chosen widget
 * per loader; a disconnected widget is never a target.
 */

import { POWER_LORA, powerLoraRows } from './lora_nodes.js';
import { MODEL_FILE_PATTERN } from './model_picker.js';
import { promptBoxes, wiredRole } from './prompt_boxes.js';

const MAX_HOPS = 24;
const OFF = { 2: 'muted', 4: 'bypassed' };
const PLACEHOLDER = /^(none|null|undefined)?$/i;

const loraWidget = node => (node?.widgets || []).find(widget => widget.name === 'lora_name' && typeof widget.value === 'string');
const modelFileWidget = node => (node?.widgets || []).find(widget => typeof widget?.value === 'string' && MODEL_FILE_PATTERN.test(widget.value));

/** Whether the node is a LoRA loader of ComfyUI's kind (one file in its lora_name box). */
export function isLoraLoader(node) {
    return Boolean(loraWidget(node)) && /lora/i.test(String(node?.type || ''));
}

/** Whether the node is a main-model loader (Checkpoint / UNet / Diffusion / GGUF) outputting MODEL. */
export function isBaseModelLoader(node) {
    if (!node || node.type === POWER_LORA || isLoraLoader(node)) return false;
    return (node.outputs || []).some(output => String(output?.type || '').toUpperCase() === 'MODEL');
}

/** [{ node, name, row, state }]: row is the Power Lora row's index (null for a loader); state 'on' | 'muted' | 'bypassed' | 'off'. */
export function canvasLoras(graph) {
    const found = [];
    for (const node of graph?._nodes || []) {
        const nodeState = OFF[node.mode] || 'on';
        if (node.type === POWER_LORA) {
            powerLoraRows(node).forEach((row, index) => {
                if (row.lora && !PLACEHOLDER.test(row.lora)) found.push({ node, name: row.lora, row: index, state: row.on ? nodeState : 'off' });
            });
        } else if (isLoraLoader(node)) {
            const name = loraWidget(node).value;
            if (!PLACEHOLDER.test(name)) found.push({ node, name, row: null, state: nodeState });
        }
    }
    return found;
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

/** The ids of the samplers `node`'s model output reaches, through LoRAs, patches and reroutes. */
export function samplersOf(graph, node) {
    const samplers = new Set();
    const seen = new Set([node.id]);
    let frontier = [node];
    for (let hop = 0; hop < MAX_HOPS && frontier.length; hop++) {
        const next = [];
        for (const current of frontier) {
            for (const output of current.outputs || []) {
                const type = String(output.type || '').toUpperCase();
                if (type !== 'MODEL' && type !== '*') continue;
                for (const id of output.links || []) {
                    const link = linkOf(graph, id);
                    const target = link && graph.getNodeById(link.target_id);
                    if (!target || target.mode === 2 || seen.has(target.id)) continue;
                    seen.add(target.id);
                    const inputs = (target.inputs || []).map(input => String(input.name || '').toLowerCase());
                    if (inputs.includes('positive') || /guider/i.test(target.type)) samplers.add(target.id);
                    else next.push(target);
                }
            }
        }
        frontier = next;
    }
    return samplers;
}

/**
 * The models a prompt node's words go with, main models first: those feeding a sampler `node`'s positive output
 * reaches, or all of them when none does (no node, nothing wired). A graph with no model of its own (a
 * subgraph) gives those of the whole workflow. [{ node, name, row, state, main }].
 */
export function modelsFor(graph, node = null) {
    const on = level => [...canvasMainModels(level).map(entry => ({ ...entry, main: true })), ...canvasLoras(level).map(entry => ({ ...entry, main: false }))];
    const own = on(graph);
    if (!own.length) {
        const root = graph?.rootGraph || graph;
        return [root, ...(root?.subgraphs?.values?.() || [])].filter(level => level && level !== graph).flatMap(on);
    }
    const samplers = node ? wiredRole(node, graph, 'positive').samplers : new Set();
    const near = samplers.size ? own.filter(entry => [...samplersOf(graph, entry.node)].some(id => samplers.has(id))) : [];
    return near.length ? near : own;
}

/** The positive prompt boxes [{ node, box }] for `node`'s LoRAs: those wired into the samplers its model reaches. */
export function promptTargets(graph, node) {
    const samplers = samplersOf(graph, node);
    if (!samplers.size) return [];
    const found = [];
    for (const other of graph._nodes || []) {
        if (other.mode === 2 || other.mode === 4) continue;
        const boxes = promptBoxes(other).filter(box => box.role === 'positive' || box.role === 'both');
        if (!boxes.length) continue;
        const reach = wiredRole(other, graph, 'positive').samplers;
        if ([...reach].some(id => samplers.has(id))) found.push(...boxes.map(box => ({ node: other, box })));
    }
    return found;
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

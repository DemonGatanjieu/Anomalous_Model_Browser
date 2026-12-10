/**
 * The LoRAs on a canvas and the positive prompt their words belong in. LoRAs: every LoRA loader's
 * chosen file (a node with a lora_name drop-down) and each row of rgthree's Power Lora Loader, with
 * whether it is on, muted, bypassed or a row switched off. A LoRA's prompt is found by the links, never
 * by title or place: its model line followed down to the samplers it reaches, then the positive
 * prompt boxes wired into those samplers (prompt_boxes.js). One box is an answer; none or several is
 * not, and nothing is written then. No ComfyUI imports, so it is tested on its own.
 */

import { POWER_LORA, powerLoraRows } from './lora_nodes.js';
import { promptBoxes, wiredRole } from './prompt_boxes.js';

const MAX_HOPS = 24;
const OFF = { 2: 'muted', 4: 'bypassed' };
const PLACEHOLDER = /^(none|null|undefined)?$/i;

const loraWidget = node => (node?.widgets || []).find(widget => widget.name === 'lora_name' && typeof widget.value === 'string');

/** Whether the node is a LoRA loader of ComfyUI's kind (one file in its lora_name box). */
export function isLoraLoader(node) {
    return Boolean(loraWidget(node)) && /lora/i.test(String(node?.type || ''));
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

/** The positive prompt boxes [{ node, box }] for `node`'s LoRAs: those wired into the samplers its model reaches. */
export function promptTargets(graph, node) {
    const samplers = samplersOf(graph, node);
    if (!samplers.size) return [];
    const found = [];
    for (const other of graph._nodes || []) {
        if (other.mode === 2 || other.mode === 4) continue;
        const boxes = promptBoxes(other).filter(box => box.role === 'positive' || box.role === 'both');
        if (!boxes.length) continue;
        const reach = wiredRole(other, graph).samplers;
        if ([...reach].some(id => samplers.has(id))) found.push(...boxes.map(box => ({ node: other, box })));
    }
    return found;
}

/**
 * The one box the words go in: { target } or { reason: 'none' | 'many', targets }. `preferred` (the node
 * Prompt Studio edits) settles several when it is one of them and has one positive box.
 */
export function soleTarget(graph, node, preferred = null) {
    const targets = promptTargets(graph, node);
    if (targets.length === 1) return { target: targets[0], targets };
    const mine = preferred ? targets.filter(item => item.node === preferred) : [];
    if (mine.length === 1) return { target: mine[0], targets };
    return { target: null, reason: targets.length ? 'many' : 'none', targets };
}

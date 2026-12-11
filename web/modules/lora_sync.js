/**
 * Puts a LoRA's words in its positive prompt, takes them out again, and sets its recommended strength,
 * all as plain text and numbers on ComfyUI's own nodes. Where the words go is lora_canvas.js's one box
 * (none found or several: no words are written). A word another LoRA still on also uses stays when
 * one is taken out. Every write goes through node_material_actions.js and the lot is one Ctrl+Z step,
 * with an undo of its own. `app` is passed in, so this is tested without ComfyUI.
 */

import { recordCanvasStep } from './canvas_history.js';
import { canvasLoras, isLoraLoader, soleTarget } from './lora_canvas.js';
import { swapWords } from './lora_words.js';
import { applyNodeMaterialValues } from './node_material_actions.js';

const STRENGTHS = ['strength_model', 'strength_clip'];

/**
 * The words of every LoRA on the canvas that is on, but `except` ({ node, row } entries), from `packs`
 * (name → { every } or { pack }; every pack of each, whichever is in): what taking other words out must leave.
 */
export function wordsStillUsed(graph, packs, except = []) {
    const skip = entry => except.some(item => item.node === entry.node && (item.row ?? null) === entry.row);
    return canvasLoras(graph).filter(entry => entry.state === 'on' && !skip(entry))
        .flatMap(entry => packs.get(entry.name)?.every || packs.get(entry.name)?.pack.words || []);
}

/** [{ index, value }] setting a ComfyUI LoRA loader's strengths to `weight`; [] when they already are or it has none. */
export function weightEntries(node, weight) {
    if (!isLoraLoader(node) || typeof weight !== 'number' || !Number.isFinite(weight)) return [];
    return (node.widgets || []).flatMap((widget, index) => (
        STRENGTHS.includes(widget.name) && typeof widget.value === 'number' && widget.value !== weight ? [{ index, value: weight }] : []));
}

/**
 * What a change would do: { target, reason, added, removed } for the words (`add`, `remove`, `keep` as in
 * lora_words.swapWords) on `carrier`'s positive box, `preferred` settling several boxes.
 */
export function previewWords(graph, carrier, { add = [], remove = [], keep = [], preferred = null }) {
    const { target, reason } = soleTarget(graph, carrier, preferred);
    if (!target) return { target: null, reason, added: [], removed: [] };
    const { added, removed } = swapWords(String(target.box.widget.value ?? ''), { add, remove, keep });
    return { target, reason: '', added, removed };
}

/**
 * Writes it: the words on `target` (from previewWords; read again now, so a box edited meanwhile is
 * edited as it is) and `weights` ([{ node, value }]) on their loaders. One Ctrl+Z step. Returns
 * { added, removed, weighted, undo() }; throws, with nothing left changed, when a write fails. `record`
 * false: the caller records the step (a LoRA swapped and its words, one Ctrl+Z).
 */
export function applyLoraChange(app, { target = null, add = [], remove = [], keep = [], weights = [], record = true }) {
    const undos = [];
    const result = { added: [], removed: [], weighted: false };
    try {
        if (target && (add.length || remove.length)) {
            const old = String(target.box.widget.value ?? '');
            const next = swapWords(old, { add, remove, keep });
            if (next.text !== old) {
                undos.push(applyNodeMaterialValues(app, target.node, [{ index: target.box.index, value: next.text }], { record: false }));
                Object.assign(result, { added: next.added, removed: next.removed });
            }
        }
        for (const weight of weights) {
            const entries = weightEntries(weight.node, weight.value);
            if (!entries.length) continue;
            undos.push(applyNodeMaterialValues(app, weight.node, entries, { record: false }));
            result.weighted = true;
        }
    } catch (error) {
        for (const done of undos.reverse()) done.undo();
        throw error;
    }
    if (undos.length && record) recordCanvasStep(app);
    return {
        ...result,
        changed: undos.length > 0,
        undo() {
            for (const done of [...undos].reverse()) done.undo();
            recordCanvasStep(app);
        },
    };
}

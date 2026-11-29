/**
 * Plain words for a node an AI put on the canvas, for the person reading its change (ui_canvas_changes.js):
 * the everyday nodes of a picture need none; a node with words in locales.js (nodeGuide_<class type>) says
 * what it does and whether it is safe to bypass; any other says it is not one AMB knows, and how to check it
 * (undo, or bypass it to compare). Only the page shows this: nothing here goes to the AI.
 */

import { translate as t } from './locales.js';

// The nodes of an ordinary picture: no word needed.
const COMMON = new Set(['KSampler', 'KSamplerAdvanced', 'CheckpointLoaderSimple', 'CLIPTextEncode', 'VAEDecode', 'VAEEncode', 'VAELoader',
    'SaveImage', 'PreviewImage', 'LoadImage', 'EmptyLatentImage', 'LoraLoader', 'LoraLoaderModelOnly', 'CLIPLoader', 'DualCLIPLoader',
    'UNETLoader', 'Note', 'MarkdownNote', 'Reroute', 'PrimitiveNode']);
// What kind of node it is: 'tune' changes how the picture comes out and can be bypassed to compare; the rest carry it.
const TUNES = new Set(['SkipLayerGuidanceDiTSimple', 'SkipLayerGuidanceDiT', 'SkipLayerGuidanceSD3', 'PerturbedAttentionGuidance',
    'SelfAttentionGuidance', 'FreeU', 'FreeU_V2', 'RescaleCFG', 'CFGZeroStar', 'APG', 'TomePatchModel', 'PatchModelAddDownscale',
    'DifferentialDiffusion', 'ModelSamplingDiscrete', 'ModelSamplingSD3', 'ModelSamplingAuraFlow', 'ModelSamplingFlux', 'FluxGuidance',
    'CLIPSetLastLayer', 'ControlNetApplyAdvanced', 'LatentBlend']);
// Settings that size the picture: a big one is slower and needs more memory.
const SIZE_WIDGETS = new Set(['width', 'height']);
const BIG_SIDE = 1536;

/** {text, tune, known} for a node of class `type`, or null for an everyday one. */
export function nodeGuide(type) {
    if (!type || COMMON.has(type)) return null;
    const key = `nodeGuide_${type}`;
    const words = t(key);
    if (words !== key) return { text: words, tune: TUNES.has(type), known: true };
    return { text: t('nodeGuideUnknown', { type }), tune: true, known: false };
}

/**
 * A word on sizes set by number, once a node: `changes` (one record's) → Map(change → words) for the last
 * width or height change of each node where one of them grew to `BIG_SIDE` or more ("1536×1536" when both).
 */
export function sizeNotes(changes) {
    const nodes = new Map(); // node → {width, height, grew, last}
    for (const change of changes) {
        if (change.kind !== 'changed' || !SIZE_WIDGETS.has(change.widget)) continue;
        const before = Number(change.before), after = Number(change.after);
        const seen = nodes.get(change.node) || {};
        seen[change.widget] = Number.isFinite(after) ? after : null;
        seen.grew ||= Number.isFinite(after) && after >= BIG_SIDE && !(Number.isFinite(before) && after <= before);
        seen.last = change;
        nodes.set(change.node, seen);
    }
    const out = new Map();
    for (const seen of nodes.values()) {
        if (!seen.grew) continue;
        out.set(seen.last, t('nodeGuideBigSize', { size: [seen.width, seen.height].filter(Boolean).join('×') }));
    }
    return out;
}

/** Whether a change's values are plain numbers: then they are shown whole, never marked digit by digit. */
export const bothNumbers = change => [change.before, change.after].every(value => value !== '' && value !== null && value !== undefined
    && Number.isFinite(Number(value)));

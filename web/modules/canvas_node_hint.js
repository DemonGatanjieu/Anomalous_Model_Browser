/**
 * Pure classification for the quiet header pill and rail dot when a single node is selected on
 * the ComfyUI canvas while AMB is open on another page (ui_canvas_node_hint.js). Reuses the
 * same node capability rules as shell_open_rules.js, lora_canvas.js, canvas_size.js, and
 * video_length.js so the suggested destination and plain-language action always match what
 * opening that page actually shows. No DOM, no app.js.
 */

import { sizeOf } from './canvas_size.js';
import { framesBox } from './video_length.js';
import { isBaseModelLoader, isLoraLoader } from './lora_canvas.js';
import { POWER_LORA } from './lora_nodes.js';
import { MODEL_FILE_PATTERN } from './model_picker.js';
import { promptBoxes } from './prompt_boxes.js';
import { pageForNode } from './shell_open_rules.js';

function hasModelWidget(node) {
    if (isLoraLoader(node) || isBaseModelLoader(node) || node?.type === POWER_LORA) return true;
    return (node?.widgets || []).some(
        widget => widget?.type === 'combo' && typeof widget.value === 'string' && MODEL_FILE_PATTERN.test(widget.value),
    );
}

/** The lone selected node on `canvas`, or null when nothing or multiple nodes are selected. */
export function selectedSingleNode(canvas) {
    const selected = canvas && typeof canvas === 'object' ? canvas.selected_nodes : null;
    if (!selected || typeof selected !== 'object') return null;
    const nodes = Object.values(selected).filter(Boolean);
    return nodes.length === 1 ? nodes[0] : null;
}

/**
 * Describes what AMB can do with `node`: `{ id, name, page, kind, actionKey }`, or null.
 * `kinds` optionally injects `{ takesPrompt, hasModel }` checks from the live canvas.
 */
export function describeCanvasNodeHint(node, kinds = null) {
    if (!node) return null;
    const takesPrompt = kinds?.takesPrompt ? Boolean(kinds.takesPrompt(node)) : promptBoxes(node, { fed: true }).length > 0;
    const hasModel = kinds?.hasModel ? Boolean(kinds.hasModel(node)) : hasModelWidget(node);
    const page = pageForNode(node, { takesPrompt: () => takesPrompt, hasModel: () => hasModel });
    if (!page) return null;

    let kind = 'node';
    let actionKey = 'canvasHintNode';
    if (page === 'prompts') {
        kind = 'prompt';
        actionKey = 'canvasHintPrompt';
    } else if (isLoraLoader(node) || node.type === POWER_LORA) {
        kind = 'lora';
        actionKey = 'canvasHintLora';
    } else if (isBaseModelLoader(node)) {
        kind = 'base-model';
        actionKey = 'canvasHintBaseModel';
    } else if (hasModel) {
        kind = 'model';
        actionKey = 'canvasHintModel';
    } else {
        const hasSize = Boolean(sizeOf(node));
        const hasVideo = Boolean(framesBox(node));
        if (hasSize && hasVideo) {
            kind = 'size-video';
            actionKey = 'canvasHintSizeVideo';
        } else if (hasVideo) {
            kind = 'video';
            actionKey = 'canvasHintVideo';
        } else if (hasSize) {
            kind = 'size';
            actionKey = 'canvasHintSize';
        }
    }

    const name = String(node.title || node.type || 'Node').trim() || 'Node';
    return { id: node.id ?? null, name, page, kind, actionKey };
}

/** Whether the non-intrusive hint should show while AMB is on `currentPage`. Current node has its own way to the Prompts page. */
export function shouldShowCanvasNodeHint(hint, currentPage) {
    return Boolean(hint && currentPage && currentPage !== hint.page && !(currentPage === 'assistant' && hint.page === 'prompts'));
}

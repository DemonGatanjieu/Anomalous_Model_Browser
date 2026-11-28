/**
 * An output image kept as a combo of its own nodes (image_keep.js keepImageAsCombo): the part
 * of its workflow that makes the sampler's model and prompts (sampler_inputs.js), laid on a
 * graph of its own, saved like nodes picked on the canvas (combo_structure.js) with every value
 * as the image had it: LoRA strengths, CLIP skip, the negative prompt. A combo never changes a
 * value (AGENTS.md, 功能原则). Models are looked up among this computer's files: one found
 * there is named by where it is here; one not found keeps the workflow's name and is reported.
 */

import { captureStructure } from './combo_structure.js';
import { NONE, STRUCTURED, slashes } from './combo_slots.js';
import { slotLabel } from './ui_combo_structure.js';
import { samplerSideNodes } from './sampler_inputs.js';

const MAIN_FOLDERS = new Set(['checkpoints', 'unet', 'diffusion_models']);
const relOf = model => [String(model.subfolder || '').replace(/^\/+|\/+$/g, ''), model.filename].filter(Boolean).join('/');

/**
 * The combo data of `graph`'s sampler side, or null when the workflow has no sampler to read
 * from. `localModels(paths, folders)` gives { path → this computer's model }. Returns { data:
 * { kind, structure, values, covers }, mainModel, loras, missing }.
 */
export async function keepGraphNodes(graph, localModels, picks = []) {
    const nodes = samplerSideNodes(graph);
    if (!nodes.length) return null;
    const { structure, values, nodeKeys } = await captureStructure(nodes, { labelFor: slotLabel });
    if (!structure) return null;
    // An empty row of a stack node is no slot (as when saving from the canvas, unticked).
    const slots = structure.slots.filter(slot => !(slot.optional && NONE.test(String(values[slot.id] ?? ''))));
    const kept = Object.fromEntries(slots.map(slot => [slot.id, values[slot.id]]));
    const covers = {};
    const missing = [];
    let mainModel = null;
    const loras = [];
    const models = slots.filter(slot => slot.kind === 'model' && !NONE.test(String(kept[slot.id] ?? '')));
    const selected = picks.map(pick => {
        const node = nodes.find(node => String(node.id) === String(pick.node_id));
        const slot = node && models.find(slot => slot.node === nodeKeys.get(node.id) && slot.widget === pick.widget);
        if (!slot || slashes(kept[slot.id]) !== slashes(pick.original)) throw new Error('output_selection_changed');
        return { ...pick, slot: slot.id };
    });
    const selectedIds = new Set(selected.map(pick => pick.slot));
    const storedNodes = new Map(structure.nodes.map(node => [node.key, node]));
    const unresolved = models.filter(slot => {
        const node = storedNodes.get(slot.node);
        if (selectedIds.has(slot.id) || node.mode === 2 || node.mode === 4) return false;
        return slot.field !== 'lora' || node.rows[Number(slot.widget.slice(5)) - 1].on;
    });
    const folders = [...new Set(unresolved.map(slot => slot.folder).filter(Boolean))];
    const found = await localModels([...new Set(unresolved.map(slot => kept[slot.id]))], folders);
    for (const slot of unresolved) {
        const model = found[kept[slot.id]];
        if (!model) {
            missing.push(kept[slot.id]);
            continue;
        }
        kept[slot.id] = relOf(model);
        if (model.preview_url) covers[slot.id] = model.preview_url;
        if (!mainModel && MAIN_FOLDERS.has(slot.folder)) mainModel = model;
        if (slot.folder === 'loras') loras.push(model);
    }
    return {
        selected,
        data: { kind: STRUCTURED, structure: { ...structure, slots }, values: kept, covers },
        mainModel,
        loras,
        missing,
    };
}

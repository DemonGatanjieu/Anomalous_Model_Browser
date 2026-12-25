/**
 * Saving a workflow the user changed, from the canvas or from its page: over its card (the server keeps the old
 * state among its versions), over one of its presets (the old file goes to the Recycle Bin), or as one preset
 * more. The card is read again first, so its name, notes, cover and reading view stay as they are now. No DOM.
 */

import { markCanvas } from './canvas_source.js';
import { json, post } from './http_json.js';
import { focusEntries } from './recipe_focus.js';
import { readWhole, valuesMark } from './save_back_changes.js';
import { nextSetName } from './ui_param_set_keys.js';

export const readCard = async filename => (await json(`/anomalous/recipe_full?filename=${encodeURIComponent(filename)}`, { cache: 'no-store' })).data;

/** The card's presets: [{ filename, name, data }]. */
export const readPresets = async filename => (await json(`/anomalous/parameters?recipe_filename=${encodeURIComponent(filename)}`, { cache: 'no-store' })).notebooks || [];

/** The open canvas (`graph`) is what card `card` or its preset `preset` holds from now on: only what is changed after is a change. */
export const canvasHolds = (graph, card, preset = '') => markCanvas(card, preset, valuesMark(readWhole(graph)));

/** The prompt boxes' roles the user set by hand, of the nodes still there as the same type. */
function keptRoles(params, workflow) {
    const types = new Map((workflow.nodes || []).map(node => [String(node?.id), node?.type]));
    return Object.fromEntries(Object.entries(params?.promptRoleOverrides || {})
        .filter(([id, role]) => types.has(id) && role && (!role.nodeType || role.nodeType === types.get(id))));
}

/** Puts `draft` (recipe_parser.js captureRecipeDraft) over card `filename`, which stays a whole workflow or a part, as it was. */
export async function saveToCard(filename, draft) {
    const card = await readCard(filename);
    const params = { ...draft.metadata };
    const roles = keptRoles(card.params, draft.workflow);
    const focus = focusEntries(card.params, draft.workflow);
    if (Object.keys(roles).length) params.promptRoleOverrides = roles;
    if (focus.length) params.focusParams = focus;
    await post('/anomalous/update_recipe', { ...card, params, workflow: draft.workflow, filename });
}

/** Puts `draft`'s values over preset `filename`; its name, tags and notes stay. */
export const saveToPreset = (filename, draft) => post('/anomalous/update_parameter', { filename, workflow: draft.workflow, params: draft.metadata });

/** Keeps `draft`'s values as a preset more of card `filename` (`card`: its data), named after it: { filename, name }. */
export async function savePreset(filename, card, draft) {
    const name = nextSetName(card, await readPresets(filename));
    const saved = await post('/anomalous/save_parameter', { name, tags: [], notes: '', params: draft.metadata, workflow: draft.workflow, recipe_filename: filename });
    return { filename: saved.filename, name };
}

export const renamePreset = (filename, name) => post('/anomalous/rename_parameter', { filename, name });

/** `workflow` with the values `own` has for the nodes both have: a preset's changed structure for its card, whose own values stay. */
export function keepingValues(workflow, own) {
    const had = new Map((own?.nodes || []).map(node => [`${node.id} ${node.type}`, node]));
    return { ...workflow, nodes: workflow.nodes.map((node) => {
        const was = had.get(`${node.id} ${node.type}`);
        if (!was) return node;
        const named = was.widgets_values_named ? { widgets_values_named: was.widgets_values_named } : {};
        return { ...node, ...(was.widgets_values ? { widgets_values: was.widgets_values } : {}), ...named, mode: was.mode ?? 0 };
    }) };
}

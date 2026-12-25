/**
 * Saving a workflow the user changed, from the canvas or from its page: over its card (the server keeps the old
 * state among its versions), over one of its presets (the old file goes to the Recycle Bin), or as one preset
 * more. The card is read again first, so its name, notes, cover and reading view stay as they are now. No DOM.
 */

import { markCanvas } from './canvas_source.js';
import { json, jsonOrNull, post } from './http_json.js';
import { readDetached } from './detached_graph.js';
import { editedOver, savedNode } from './page_edits.js';
import { focusEntries } from './recipe_focus.js';
import { captureRecipeDraft, withoutSaves } from './recipe_parser.js';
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

/**
 * `data` ({ workflow, params }), values changed on a workflow's page, as captureRecipeDraft gives the canvas: what its
 * nodes say of themselves read anew (another model's fingerprint, say), or, with a node this computer lacks, as `data` says it.
 */
export async function draftFrom(data) {
    await window.anomalous_hashes_ready;
    const inner = new Set((data.workflow.definitions?.subgraphs || []).map(graph => graph.id));
    const known = data.workflow.nodes.every(node => inner.has(node.type) || globalThis.LiteGraph?.registered_node_types?.[node.type]);
    const metadata = known ? readDetached(data.workflow, captureRecipeDraft).metadata : data.params;
    return { metadata, workflow: withoutSaves(data.workflow) };
}

/** The presets of `sets` still on a model that `found` (save_back_changes.js) took out, in the same boxes: [{ set, edits }], page_edits.js' edits that swap it there too. */
export function presetsLeftOn(sets, found) {
    const swaps = found.changes.filter(change => change.kind === 'model' && change.from && change.to)
        .flatMap(change => found.places.get(change).map(place => ({ from: change.from, to: change.to, place })));
    return sets.map(set => ({ set, edits: swaps.flatMap(({ from, to, place }) => {
        const node = savedNode(set.data?.workflow, place);
        const value = node?.widgets_values?.[place.row.index];
        const next = value === from ? to : value?.lora === from ? { ...value, lora: to } : null;
        return next ? [{ scope: place.scope, node: node.id, type: node.type, index: place.row.index, name: place.row.name, value: next }] : [];
    }) })).filter(({ edits }) => edits.length);
}

/** Saves the edits of presetsLeftOn into those presets. */
export async function swapInPresets(left) {
    for (const { set, edits } of left) await saveToPreset(set.filename, await draftFrom(editedOver(set.data, edits)));
}

/** Whether a picture in the output folder was made with exactly the values of `data` (a card or a preset). */
export async function hasPictures(data) {
    const signature = data?.parameter_signature?.value;
    const answer = signature && await jsonOrNull(`/anomalous/parameter_pictures?signatures=${signature}`);
    return Boolean(answer?.pictures?.[signature]?.count);
}

/** Puts `draft` (recipe_parser.js captureRecipeDraft) over card `filename`, which stays a part of a workflow, if it was one, until it runs by itself. */
export async function saveToCard(filename, draft) {
    const card = await readCard(filename);
    const params = { ...draft.metadata };
    const roles = keptRoles(card.params, draft.workflow);
    const focus = focusEntries(card.params, draft.workflow);
    if (Object.keys(roles).length) params.promptRoleOverrides = roles;
    if (focus.length) params.focusParams = focus;
    await post('/anomalous/update_recipe', { ...card, params, workflow: draft.workflow, filename, ...(draft.workflowScope === 'complete' ? { workflow_scope: 'complete' } : {}) });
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

/** `workflow` with the values `own` has for the nodes both have, inside its subgraphs too: a preset's changed structure for its card, whose own values stay. */
export function keepingValues(workflow, own) {
    const keep = (level, scope) => ({ ...level, nodes: (level.nodes || []).map((node) => {
        const was = savedNode(own, { scope, node: node.id });
        if (was?.type !== node.type) return node;
        const named = was.widgets_values_named ? { widgets_values_named: was.widgets_values_named } : {};
        return { ...node, ...(was.widgets_values ? { widgets_values: was.widgets_values } : {}), ...named, mode: was.mode ?? 0 };
    }) });
    const { definitions } = workflow;
    const inside = definitions?.subgraphs ? { definitions: { ...definitions, subgraphs: definitions.subgraphs.map(item => keep(item, item.id)) } } : {};
    return { ...keep(workflow, ''), ...inside };
}

/**
 * The models a preset names, in a workflow's details: looked up on this computer once per preset (its files
 * the workflow's own references lack go to ctx.reading.extra, the list of references asked about, so the
 * reading view, the values and the model links all find them), a model's name made a link to its details
 * when this computer has it (linkModel), and the model a preset puts in place of a reading view's models item
 * (presetItem: the preset's file in the same node's same slot, marked changed).
 */

import { translate as t } from './locales.js';
import { deriveRecipeModelReferences } from './recipe_identity.js';
import { flattenWorkflow } from './workflow_graph.js';
import { nodeValues } from './recipe_flow.js';
import { loadCurrentPreviews } from './ui_recipe_models.js';

const slot = value => (typeof value === 'string' ? value : value && typeof value === 'object' && typeof value.lora === 'string' ? value.lora : null);

/** Looks up the models of `notebook` (a preset shown) the details know nothing of yet, once; draws again when heard. */
export function lookUpPreset(ctx, notebook) {
    const workflow = notebook?.data?.workflow;
    if (!workflow || ctx.reading.presets?.has(notebook.data)) return;
    (ctx.reading.presets ||= new WeakSet()).add(notebook.data);
    let nodes = workflow.nodes || [];
    try {
        nodes = flattenWorkflow(workflow)?.nodes || nodes;
    } catch (error) {
        console.warn('Could not open the subgraphs of the preset:', error);
    }
    const known = [...ctx.references, ...ctx.reading.extra];
    const more = deriveRecipeModelReferences({ ...notebook.data, params: { ...(notebook.data.params || {}), model_references: [] } }, nodes)
        .filter(reference => !known.some(item => item.saved_value === reference.saved_value));
    if (!more.length) return;
    ctx.reading.extra.push(...more);
    loadCurrentPreviews(ctx.owner, more).then(() => ctx.rerender(), error => console.warn('Could not look up the models of the preset:', error));
}

/** The reference of model value `value` this computer has (the workflow's own, or one looked up), or null. */
export function localReference(ctx, value) {
    return [...ctx.references, ...ctx.reading.extra].find(reference => reference.saved_value === value && reference.localModel) || null;
}

/** Makes `element` (a model's name) open the model's details when this computer has `value`. */
export function linkModel(element, ctx, value) {
    const reference = typeof value === 'string' ? localReference(ctx, value) : null;
    if (!reference || !ctx.openModel) return;
    element.classList.add('anomalous-model-link');
    element.tabIndex = 0;
    element.setAttribute('role', 'link');
    element.title = `${t('recipeOpenLocalModel')} · ${value}`;
    const open = (event) => {
        event.stopPropagation();
        ctx.openModel(reference);
    };
    element.addEventListener('click', open);
    element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            open(event);
        }
    });
}

const placeIn = (node, file) => (Array.isArray(node?.widgets_values) ? node.widgets_values.findIndex(value => slot(value) === file) : -1);

/** Where `flow` holds models item `item`'s file: the item's node, else the one node holding it (an item may name
 * the node fed, say a control apply, while a loader holds the file); { id, at }, or null when unsure. */
function holder(flow, item) {
    const at = placeIn(flow.nodes.get(item.node), item.value);
    if (at >= 0) return { id: item.node, at };
    const holders = [...flow.nodes].filter(([, node]) => placeIn(node, item.value) >= 0);
    return holders.length === 1 ? { id: holders[0][0], at: placeIn(holders[0][1], item.value) } : null;
}

/** The box of `flow` that holds models item `item`'s file: { node, index, name, value }, or null when unsure. */
export function slotOf(flow, item) {
    const place = holder(flow, item);
    const node = place && flow.nodes.get(place.id);
    return node ? { node, index: place.at, name: nodeValues(node)[place.at]?.name || '', value: node.widgets_values[place.at] } : null;
}

/** A reading view's models item as the shown preset has it: its file in the same node's slot ({ ...item, value, changed }). */
export function presetItem(ctx, item, shown) {
    if (!ctx.notebook || shown.flow === shown.own) return item;
    const place = holder(shown.own, item);
    const values = place && shown.flow.nodes.get(place.id)?.widgets_values;
    const value = Array.isArray(values) ? slot(values[place.at]) : null;
    return value && value !== item.value ? { ...item, value, was: item.value, changed: true } : item;
}

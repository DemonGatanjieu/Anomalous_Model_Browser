/**
 * What was changed on a workflow's page and is not saved yet, kept in this browser by the card and the preset it was
 * changed on, so leaving the page loses nothing: only the values set (which node, which box, what), never a copy of
 * the workflow. The page shows the saved values with these over them (editedOver); an edit that sets what is saved
 * anyway, or whose node is gone, is none. pageValues gives a preset, or the workflow's own values, as the page shows
 * them. No DOM.
 */

import { translate as t } from './locales.js';
import { applyRecipeWidgetChanges } from './recipe_parser.js';

const KEY = 'anomalous_page_edits';
const KEPT = 30; // pages with unsaved changes; the oldest go first

let pages = null; // Map(page → [{ scope, node, type, index, name, value }]), the page last changed at the end
const shown = new WeakMap(); // the changed values → the preset-like thing the page shows, one object for one state
const made = new WeakMap(); // the saved values → { edits, over }: the page draws them again and again

const pageKey = (card, preset) => `${card}#${preset || ''}`;
const text = value => JSON.stringify(value);

function read() {
    if (pages) return pages;
    try {
        pages = new Map(JSON.parse(localStorage.getItem(KEY) || '[]'));
    } catch (error) {
        console.warn('[AMB] The unsaved changes of the workflow pages could not be read.', error);
        pages = new Map();
    }
    return pages;
}

function write(key, edits) {
    read().delete(key);
    if (edits.length) pages.set(key, edits);
    for (const oldest of [...pages.keys()].slice(0, Math.max(0, pages.size - KEPT))) pages.delete(oldest);
    try {
        localStorage.setItem(KEY, JSON.stringify([...pages]));
    } catch (error) {
        console.warn('[AMB] The unsaved changes are kept until this page is reloaded only.', error);
    }
}

/** The edits made on card `card` with its preset `preset` ('' or null: its own values) shown. */
export const editsOf = (card, preset) => read().get(pageKey(card, preset)) || [];

const boxKey = ({ scope = '', node, index }) => `${scope}:${node}:${index}`;

/** Sets `edits` ([{ scope, node, type, index, name, value }], `scope`: the subgraph the node is in, none for the workflow's own) there, each in place of an earlier one of its box. */
export function putEdits(card, preset, edits) {
    const sets = new Set(edits.map(boxKey));
    write(pageKey(card, preset), [...editsOf(card, preset).filter(edit => !sets.has(boxKey(edit))), ...edits]);
}

/** Forgets them all; `edits`: puts these there instead (what a dropped page had, asked back). */
export const dropEdits = (card, preset, edits = []) => write(pageKey(card, preset), edits);

/** The unsaved changes of page `from`, a ComfyUI workflow, go with it to card `to` made of it (comfy_card.js). */
export function moveEdits(from, to) {
    const edits = editsOf(from, '');
    if (!edits.length) return;
    dropEdits(to, '', edits);
    dropEdits(from, '');
}

/** The saved node of `workflow` that an edit, or a place of save_back_changes.js, is of; undefined when it is gone. */
export function savedNode(workflow, { scope, node }) {
    const nodes = scope ? workflow?.definitions?.subgraphs?.find(item => item?.id === scope)?.nodes : workflow?.nodes;
    return (nodes || []).find(item => String(item?.id) === String(node));
}

const boxOf = (workflow, edit) => {
    const node = savedNode(workflow, edit);
    return node?.type === edit.type && Array.isArray(node.widgets_values) && edit.index < node.widgets_values.length ? node : null;
};

/**
 * `data` (a card's or a preset's: { workflow, params, … }) with `edits` over it, the same object each time it is asked
 * for the same two; null when they change nothing. Its parameter signature, which finds the pictures made with it, is left out.
 */
export function editedOver(data, edits) {
    if (!data?.workflow || !edits.length) return null;
    if (made.get(data)?.edits === edits) return made.get(data).over;
    const real = edits.filter((edit) => {
        const node = boxOf(data.workflow, edit);
        return node && text(node.widgets_values[edit.index]) !== text(edit.value);
    });
    let over = null;
    if (real.length) {
        const { parameter_signature: _, ...rest } = data;
        over = { ...rest, workflow: structuredClone(data.workflow), params: structuredClone(data.params || {}) };
        for (const edit of real) {
            const node = boxOf(over.workflow, edit);
            const change = { nodeId: node.id, nodeType: node.type, widgetIndex: edit.index, widgetName: edit.name, value: edit.value, previousValue: node.widgets_values[edit.index] };
            if (!edit.scope) applyRecipeWidgetChanges(over.params, over.workflow, [change]); // the summary knows the workflow's own nodes only
            node.widgets_values[edit.index] = structuredClone(edit.value);
            if (node.widgets_values_named && Object.hasOwn(node.widgets_values_named, edit.name)) node.widgets_values_named[edit.name] = structuredClone(edit.value);
        }
    }
    made.set(data, { edits, over });
    return over;
}

/** Preset `saved` (null: the workflow's own values) as the page `ctx` shows it: with the changes not saved yet over it ({ …, draft: true, saved }). */
export function pageValues(ctx, saved) {
    const data = editedOver(saved ? saved.data : ctx.recipe, editsOf(ctx.filename, saved?.filename));
    if (!data) return saved;
    if (!shown.has(data)) shown.set(data, { ...(saved || { filename: null, name: t('workflowOwnValues') }), data, draft: true, saved });
    return shown.get(data);
}

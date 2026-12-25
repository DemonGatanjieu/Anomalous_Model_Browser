/**
 * What a preset sets unlike its workflow's own values, as facts to say in words (ui_preset_cards.js): the
 * size, a node switched on or off, another model, other values, other words; in that order, so the few a
 * card has room for are the ones one asks about. A seed, which every run changes, is no difference.
 * Between two versions of a workflow (ui_recipe_versions.js) also the nodes: structureBetween.
 */

import { compareParams, isLongText } from './param_compare.js';
import { shownValue } from './reading_view.js';
import { isModelFile } from './workflow_stages.js';
import { nodeName } from './node_labels.js';
import { widgetLabel } from './widget_labels.js';
import { translate as t } from './locales.js';

const ORDER = ['size', 'switch', 'model', 'value', 'text'];
const SIZE = ['width', 'height'];
const STRENGTH = /^strength/;

const valueOf = (node, name) => node?.widgets.find(widget => widget.name === name)?.value;
const sizeOf = node => SIZE.map(name => valueOf(node, name)).join('×');
const loraOf = value => (value && typeof value === 'object' && typeof value.lora === 'string' ? value : null);

/** A row of a LoRA stack: another file, switched, or another strength. */
function stackChange(a, b) {
    if (a?.lora !== b?.lora) return { kind: 'model', label: 'LoRA', from: a?.lora || '', to: b?.lora || '' };
    if ((a.on !== false) !== (b.on !== false)) return { kind: 'switch', file: b.lora, on: b.on !== false };
    return { kind: 'value', file: b.lora, from: shownValue(a.strength), to: shownValue(b.strength) };
}

function rowChange(node, mine, row, labelOf) {
    if (row.mode) return { kind: 'switch', label: nodeName(node), on: row.b === 0 };
    if (loraOf(row.a) || loraOf(row.b)) return stackChange(loraOf(row.a), loraOf(row.b));
    if (isModelFile(row.a) || isModelFile(row.b)) return { kind: 'model', label: widgetLabel(row.name) || nodeName(node), from: row.a, to: row.b };
    if (row.role || row.name === 'text' || isLongText(row)) {
        const role = { positive: 'recipePromptRolePositive', negative: 'recipePromptRoleNegative' }[row.role];
        return { kind: 'text', label: role ? t(role) : widgetLabel(row.name) || nodeName(node), was: row.aText, now: row.bText };
    }
    const change = { kind: 'value', label: labelOf(node, row.name), from: shownValue(row.a), to: shownValue(row.b) };
    // a strength is said of the model it is for
    const file = STRENGTH.test(row.name) && mine.widgets.map(widget => widget.value).find(isModelFile);
    return file ? { ...change, label: '', file } : change;
}

/**
 * The changes from `own` to `set` (both from param_compare.js readParams): [{ kind, label, file, from, to, on }]
 * (words: `was` and `now` whole).
 * `file`: the model a strength or a switch is of, instead of a label. labelOf(node, widget) names a plain value.
 */
export function changesBetween(own, set, labelOf = (node, widget) => widgetLabel(widget) || `${nodeName(node)} · ${widget}`) {
    const changes = [];
    for (const node of compareParams(own, set).nodes) {
        const mine = set.get(node.bId);
        const rows = node.rows.filter(row => !row.volatile && !row.same);
        const size = rows.filter(row => SIZE.includes(row.name));
        const whole = size.length && SIZE.every(name => valueOf(mine, name) !== undefined);
        if (whole) changes.push({ kind: 'size', label: t('recipeDetailResolution'), from: sizeOf(own.get(node.aId)), to: sizeOf(mine) });
        for (const row of rows) {
            if (whole && size.includes(row)) continue;
            const change = rowChange(node, mine, row, labelOf);
            // a LoRA's two strengths moved together are one change
            if (!changes.some(item => item.file && item.file === change.file && item.kind === change.kind && item.to === change.to)) changes.push(change);
        }
    }
    return changes.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** The nodes of `after` that `before` has not (`added`), the other way round (`removed`), each { label, file } (its model), or else the wiring. */
export function structureBetween(before, after) {
    const { onlyA, onlyB, rewired } = compareParams(before, after);
    const named = (nodes, side) => nodes.map(node => ({
        label: nodeName(node),
        file: side.get(node.id)?.widgets.map(widget => loraOf(widget.value)?.lora || widget.value).find(isModelFile),
    }));
    const changes = [{ kind: 'added', nodes: named(onlyB, after) }, { kind: 'removed', nodes: named(onlyA, before) }].filter(change => change.nodes.length);
    return changes.length || !rewired.length ? changes : [{ kind: 'wiring' }];
}

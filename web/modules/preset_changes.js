/**
 * What a preset sets unlike its workflow's own values, as facts to say in words (ui_preset_cards.js): the
 * size, a node switched on or off, another model, other values, other words; in that order, so the few a
 * card has room for are the ones one asks about. A seed, which every run changes, is no difference. A model
 * whose file only moved or was renamed is no other model (kind 'place'): by the hashes known (`proven`),
 * else, for a move, by its file name, or where the caller holds the two for likely one (`likely`).
 * Between two versions of a workflow (ui_recipe_versions.js) also the nodes: structureBetween.
 */

import { compareParams, isLongText } from './param_compare.js';
import { shownValue } from './reading_view.js';
import { isModelFile } from './workflow_stages.js';
import { nodeName } from './node_labels.js';
import { modelKind, recordedHash } from './recipe_identity.js';
import { indexedModel, likelyOneFile } from './model_names.js';
import { fileName } from './workflow_model_fix.js';
import { widgetLabel } from './widget_labels.js';
import { translate as t } from './locales.js';

const ORDER = ['size', 'switch', 'model', 'value', 'text', 'place'];
const SIZE = ['width', 'height'];
const STRENGTH = /^strength/;

const valueOf = (node, name) => node?.widgets.find(widget => widget.name === name)?.value;
const sizeOf = node => SIZE.map(name => valueOf(node, name)).join('×');
const loraOf = value => (value && typeof value === 'object' && typeof value.lora === 'string' ? value : null);

/**
 * Another model file in a box, or the same one under another path ('place', `how`: 'spelling', 'folder',
 * 'name'). `hashes`: the ones known for `from` and `to`; two that differ are two files whatever their names.
 * `likely`: whether the two are likely one file where a hash is not known.
 */
export function modelChange(label, from, to, hashes = [], likely = () => false) {
    const [a, b] = hashes;
    const sameName = fileName(from).toLowerCase() === fileName(to).toLowerCase();
    if (!from || !to || (a && b ? a !== b : !sameName && !likely(from, to))) return { kind: 'model', label, from, to };
    const spelling = from.replace(/\\/g, '/').toLowerCase() === to.replace(/\\/g, '/').toLowerCase();
    return { kind: 'place', label, file: to, from, to, how: spelling ? 'spelling' : sameName ? 'folder' : 'name', proven: Boolean(a && b) };
}

const STACK_PART = { model: 'lora', place: 'lora', switch: 'on', value: 'strength' };

/** A row of a LoRA stack: another file, switched, another strength. */
function stackChanges(a, b, model) {
    const changes = a?.lora === b?.lora ? [] : [model('LoRA', a?.lora || '', b?.lora || '')];
    if (!a || !b) return changes;
    if ((a.on !== false) !== (b.on !== false)) changes.push({ kind: 'switch', file: b.lora, on: b.on !== false });
    else if (a.strength !== b.strength) changes.push({ kind: 'value', file: b.lora, from: shownValue(a.strength), to: shownValue(b.strength) });
    return changes;
}

function rowChanges(node, mine, row, labelOf, model) {
    if (row.mode) return [{ kind: 'switch', label: nodeName(node), on: row.b === 0 }];
    if (loraOf(row.a) || loraOf(row.b)) return stackChanges(loraOf(row.a), loraOf(row.b), model);
    if (isModelFile(row.a) || isModelFile(row.b)) {
        const label = widgetLabel(row.name) || modelKind(node.type, row.name) || nodeName(node);
        return [isModelFile(row.a) && isModelFile(row.b) ? model(label, row.a, row.b) : { kind: 'model', label, from: row.a, to: row.b }];
    }
    if (row.role || row.name === 'text' || isLongText(row)) {
        const role = { positive: 'recipePromptRolePositive', negative: 'recipePromptRoleNegative' }[row.role];
        return [{ kind: 'text', label: role ? t(role) : widgetLabel(row.name) || nodeName(node), was: row.aText, now: row.bText }];
    }
    const change = { kind: 'value', label: labelOf(node, row.name), from: shownValue(row.a), to: shownValue(row.b) };
    // a strength is said of the model it is for
    const file = STRENGTH.test(row.name) && mine.widgets.map(widget => widget.value).find(isModelFile);
    return [file ? { ...change, label: '', file } : change];
}

/**
 * What tells the model files of cards (or presets, versions) `was` and `now` apart, for modelChange: for
 * either, (node id, file) → the hash it recorded, else the one another of `cards` recorded for that file,
 * else that of the file there now; and whether the names Civitai has for them make two likely one.
 * `index`: model_names.js modelIndex, undefined until read.
 */
export function filesBetween(was, now, cards, index) {
    const hashOf = [was, now].map(data => (node, file) => recordedHash(data, node, file)
        || cards.map(card => recordedHash(card, null, file)).find(Boolean) || indexedModel(index, file)?.sha256 || '');
    return { hashOf, likely: (one, two) => likelyOneFile(index, one, two) };
}

/** Said once: a LoRA's two strengths moved together, one model put in place in two nodes. */
const saidTwice = (one, two) => one.kind === two.kind && one.to === two.to
    && (one.file ? one.file === two.file : one.kind === 'model' && one.from === two.from && one.label === two.label);

/**
 * The changes from `own` to `set` (both from param_compare.js readParams): [{ kind, label, file, from, to, on }]
 * (words: `was` and `now` whole).
 * `file`: the model a strength or a switch is of, instead of a label. labelOf(node, widget) names a plain value.
 * `files`: what tells one model file from another (filesBetween). `places` (a Map) is told where each change is, for
 * putting it back: [{ node, row, part }] of `set`; `part`: of a LoRA stack's row only its 'lora', 'on' or 'strength'.
 */
export function changesBetween(own, set, labelOf = (node, widget) => widgetLabel(widget) || `${nodeName(node)} · ${widget}`, { hashOf = [() => '', () => ''], likely } = {}, places = new Map()) {
    const changes = [];
    const say = (change, node, rows) => {
        const said = changes.find(item => saidTwice(item, change)) || change;
        if (said === change) changes.push(change);
        const part = row => (loraOf(row.a) && loraOf(row.b) ? STACK_PART[change.kind] : undefined);
        places.set(said, [...(places.get(said) || []), ...rows.map(row => ({ node: node.bId, row, part: part(row) }))]);
    };
    for (const node of compareParams(own, set).nodes) {
        const mine = set.get(node.bId);
        const rows = node.rows.filter(row => !row.volatile && !row.same);
        const size = rows.filter(row => SIZE.includes(row.name));
        const whole = size.length && SIZE.every(name => valueOf(mine, name) !== undefined);
        const model = (label, from, to) => modelChange(label, from, to, [hashOf[0](node.aId, from), hashOf[1](node.bId, to)], likely);
        if (whole) say({ kind: 'size', label: t('recipeDetailResolution'), from: sizeOf(own.get(node.aId)), to: sizeOf(mine) }, node, size);
        for (const row of rows) {
            if (whole && size.includes(row)) continue;
            for (const change of rowChanges(node, mine, row, labelOf, model)) say(change, node, [row]);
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

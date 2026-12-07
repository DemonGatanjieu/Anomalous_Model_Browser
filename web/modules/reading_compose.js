/**
 * Putting a workflow's reading view together (阅读视图拼装), without DOM: the parts the editor's tray
 * offers from the workflow itself (models, steps bound to its stages, key values grouped by stage with
 * the values that change on every run left out unless asked, its pictures, a text block), which of them
 * are already on the paper, and every change the editor makes to the view (reading_view.js's
 * { version, blocks }): a part dropped between two blocks makes a block of its own there, one dropped
 * into a block of its kind goes in at that place, a click puts it in the last block of its kind with room
 * (else a new one where that kind reads best), blocks and the entries inside them move and go. Blocks of
 * one kind may come more than once (a note between steps and pictures). Every change works on a copy
 * and keeps the limits (LIMITS); `dropSpot` and `gapSpot` turn a pointer and the boxes on the page into
 * the place a drop lands, so the page only measures.
 */

import { translate as t } from './locales.js';
import { BLOCK_TYPES, LIMITS, modelChoices, paramChoices, stepTargets } from './reading_view.js';
import { stageMark } from './recipe_flow.js';
import { stageJob, stageTag } from './workflow_summary.js';

/** The block each kind of part goes in. */
export const PART_BLOCK = { idea: 'idea', step: 'flow', model: 'models', param: 'params', picture: 'pictures' };
const LIST_KEY = { flow: 'steps', models: 'items', params: 'items', pictures: 'items' };
const LIST_LIMIT = { flow: LIMITS.steps, models: LIMITS.models, params: LIMITS.params, pictures: LIMITS.pictures };
const MAX_PICTURE_PARTS = 24;

// values a workflow changes on every run (a new seed each time): no key value to read a recipe by
const NOISE = /^(?:seed|noise_seed|control_after_generate|control_before_generate|control_after_generate_\w+)$|(?:^|_)seed$/i;

/** Whether `widget` is a value that changes on every run (a seed and what moves it), hidden from the tray by default. */
export const isNoiseWidget = widget => NOISE.test(String(widget || ''));

/** The list a block keeps its entries in (steps or items), or null for a block without one (an idea). */
export const entriesOf = block => (LIST_KEY[block?.type] ? block[LIST_KEY[block.type]] || (block[LIST_KEY[block.type]] = []) : null);

const kindOfBlock = type => Object.keys(PART_BLOCK).find(kind => PART_BLOCK[kind] === type);

/** What says two entries are the same part: a model by its value, a key value by node and widget, a picture by place, a bound step by its stage. */
export function partKey(kind, item) {
    if (kind === 'model') return item?.value ? `m|${item.value}` : '';
    if (kind === 'param') return item?.node && item?.widget ? `p|${item.node}|${item.widget}` : '';
    if (kind === 'picture') return item?.filename ? `i|${item.subfolder || ''}/${item.filename}` : '';
    if (kind === 'step') return item?.stage ? `s|${item.stage}` : '';
    return '';
}

/** Where a part already sits on the paper ({ block, index }), or null. */
export function findPlaced(view, kind, item) {
    const key = partKey(kind, item);
    if (!key) return null;
    for (const [at, block] of (view?.blocks || []).entries()) {
        if (block.type !== PART_BLOCK[kind]) continue;
        const index = (entriesOf(block) || []).findIndex(entry => partKey(kind, entry) === key);
        if (index >= 0) return { block: at, index };
    }
    return null;
}

/** The keys of every part on the paper (partKey), for the tray's 已放. */
export function placedKeys(view) {
    const keys = new Set();
    for (const block of view?.blocks || []) {
        const kind = kindOfBlock(block.type);
        for (const entry of entriesOf(block) || []) {
            const key = partKey(kind, entry);
            if (key) keys.add(key);
        }
    }
    return keys;
}

/** A new block of `type` holding `entry` (an idea holds none). */
function blockWith(type, entry) {
    if (type === 'idea') return { type, title: '', text: '' };
    return { type, title: '', [LIST_KEY[type]]: entry ? [entry] : [] };
}

/** Where a new block of `type` reads best: an idea at the top (a second one at the end), any other after the last block of its kind or one before it in the reading order. */
export function homeFor(view, type) {
    const blocks = view?.blocks || [];
    if (type === 'idea') return blocks.some(block => block.type === 'idea') ? blocks.length : 0;
    const order = BLOCK_TYPES.indexOf(type);
    let at = 0;
    blocks.forEach((block, index) => { if (BLOCK_TYPES.indexOf(block.type) <= order) at = index + 1; });
    return at;
}

const fresh = (kind, item) => {
    if (kind === 'model') return { node: String(item.node ?? ''), value: item.value, why: item.why || '' };
    if (kind === 'param') return { node: String(item.node), widget: item.widget, note: item.note || '' };
    if (kind === 'picture') return { filename: item.filename, subfolder: item.subfolder || '', caption: item.caption || '' };
    if (kind === 'step') return { title: item.title || '', text: item.text || '', stage: item.stage || '' };
    return null;
};

/** Whether block `block` of `view` takes one more entry of `kind` (a block of its kind, with room, or the entry already in it moving). */
export function takes(view, block, kind, moving = null) {
    const target = view?.blocks?.[block];
    if (!target || target.type !== PART_BLOCK[kind] || kind === 'idea') return false;
    if (moving && moving.block === block) return true;
    return entriesOf(target).length < LIST_LIMIT[target.type];
}

/**
 * `view` with a drag dropped on `target` ({ gap } between blocks, or { block, index } inside one). A drag
 * is a new part ({ kind, item }), an entry moving ({ kind, from: { block, index } }) or a block moving
 * ({ move: block }). A part already on the paper moves from where it is. Returns { view, at } (where it
 * landed: { block, index }) or { view, refused } ('blocks', 'full', 'same' for a drop where it already is).
 */
export function applyDrop(view, drag, target) {
    const next = structuredClone(view || { version: 1, blocks: [] });
    next.blocks ||= [];
    const blocks = next.blocks;
    if (drag.move !== undefined) {
        const from = drag.move;
        if (target.gap === undefined || target.gap === from || target.gap === from + 1 || !blocks[from]) return { view, refused: 'same' };
        const [block] = blocks.splice(from, 1);
        const at = target.gap > from ? target.gap - 1 : target.gap;
        blocks.splice(at, 0, block);
        return { view: next, at: { block: at, index: -1 } };
    }
    const kind = drag.kind;
    const from = drag.from || (drag.item ? findPlaced(next, kind, drag.item) : null);
    if (target.block !== undefined && !takes(next, target.block, kind, from)) return { view, refused: 'full' };
    if (target.gap !== undefined && blocks.length >= LIMITS.blocks && !(from && entriesOf(blocks[from.block]).length === 1)) return { view, refused: 'blocks' };
    // work on the blocks themselves, so taking an entry (and an emptied block) out never shifts the target
    const into = target.block !== undefined ? blocks[target.block] : null;
    let before = target.gap !== undefined ? blocks[target.gap] || null : null;
    let index = target.index ?? 0;
    let entry;
    if (from) {
        const source = blocks[from.block];
        const list = entriesOf(source);
        if (into === source && (index === from.index || index === from.index + 1)) return { view, refused: 'same' };
        [entry] = list.splice(from.index, 1);
        if (into === source && from.index < index) index -= 1;
        if (!list.length && source !== into) {
            if (before === source) before = blocks[from.block + 1] || null;
            blocks.splice(from.block, 1);
        }
    } else entry = fresh(kind, drag.item || {});
    if (into) {
        const list = entriesOf(into);
        index = Math.max(0, Math.min(index, list.length));
        list.splice(index, 0, entry);
        return { view: next, at: { block: blocks.indexOf(into), index } };
    }
    const at = before ? blocks.indexOf(before) : blocks.length;
    blocks.splice(at, 0, blockWith(PART_BLOCK[kind], entry));
    return { view: next, at: { block: at, index: entry ? 0 : -1 } };
}

/**
 * `view` with a part put in by a click: one already on the paper stays where it is (at, placed: true);
 * else the last block of its kind with room, else a new block where its kind reads best (homeFor).
 */
export function addPart(view, kind, item) {
    const placed = kind === 'idea' ? null : findPlaced(view, kind, item);
    if (placed) return { view, at: placed, placed: true };
    const blocks = view?.blocks || [];
    if (kind !== 'idea') {
        for (let at = blocks.length - 1; at >= 0; at -= 1) {
            if (takes(view, at, kind)) return applyDrop(view, { kind, item }, { block: at, index: entriesOf(blocks[at]).length });
        }
    }
    return applyDrop(view, { kind, item }, { gap: homeFor(view, PART_BLOCK[kind]) });
}

/** `view` with block `at` moved `by` places (a key press); null when it cannot go further. */
export function moveBlockBy(view, at, by) {
    const to = at + by;
    if (!view?.blocks?.[at] || to < 0 || to >= view.blocks.length) return null;
    return applyDrop(view, { move: at }, { gap: by > 0 ? to + 1 : to }).view;
}

/** `view` with entry `index` of block `at` moved `by` places inside its block; null when it cannot go further. */
export function moveEntryBy(view, at, index, by) {
    const list = entriesOf(view?.blocks?.[at]);
    const to = index + by;
    if (!list || !list[index] || to < 0 || to >= list.length) return null;
    const next = structuredClone(view);
    const moved = entriesOf(next.blocks[at]);
    [moved[index], moved[to]] = [moved[to], moved[index]];
    return next;
}

/** `view` without block `at`. */
export function removeBlock(view, at) {
    const next = structuredClone(view);
    next.blocks.splice(at, 1);
    return next;
}

/** `view` without entry `index` of block `at` (the block stays, empty, waiting for parts). */
export function removeEntry(view, at, index) {
    const next = structuredClone(view);
    entriesOf(next.blocks[at])?.splice(index, 1);
    return next;
}

/**
 * The place in a run of boxes (wrapping rows or one column, in reading order) where a drop at `point`
 * lands: before the first box the point is above, or on whose row and left of whose middle it is; the
 * end when none. `rects`: { left, top, right, bottom } of each box.
 */
export function dropSpot(rects, point) {
    for (const [at, rect] of rects.entries()) {
        if (point.y < rect.top) return at;
        if (point.y <= rect.bottom && point.x < (rect.left + rect.right) / 2) return at;
    }
    return rects.length;
}

/** The gap between blocks (0 = before the first) nearest to height `y`, from the blocks' boxes in order. */
export function gapSpot(rects, y) {
    for (const [at, rect] of rects.entries()) if (y < (rect.top + rect.bottom) / 2) return at;
    return rects.length;
}

/**
 * The parts the tray offers for `flow` (readFlow of the workflow): models (with the references the
 * page looks covers up by), steps (one per stage and finishing part, then a blank one), key values
 * grouped by stage (values that change on every run only when `all`), pictures (the workflow's own
 * first) and a text block; each { kind, item, key, placed } (a key value also its label, the short one
 * read under its stage's heading, and its value). `names(type)`: widget names by node type.
 */
export function trayParts({ flow, view, references = [], images = [], sourceImage = null, names, all = false }) {
    const placed = placedKeys(view);
    const part = (kind, item, extra = {}) => ({ kind, item, key: partKey(kind, item), placed: placed.has(partKey(kind, item)), ...extra });
    const models = modelChoices(flow, references).map(choice => part('model', { node: choice.node, value: choice.value }, { modelKind: choice.kind }));
    const steps = stepTargets(flow).map((target) => {
        const stage = flow.stages.find(entry => entry.sampler === target.id);
        const title = stage ? stageJob(stage, flow) : target.label;
        return part('step', { title, text: stage ? stageTag(stage) : '', stage: target.id }, { label: target.label });
    });
    const choices = paramChoices(flow, names);
    const hidden = choices.filter(choice => isNoiseWidget(choice.widget)).length;
    const groups = [];
    for (const choice of choices) {
        if (!all && isNoiseWidget(choice.widget)) continue;
        const stage = flow.stages.find(entry => entry.n === choice.stage);
        const label = stage ? `${stageMark(stage.n)} ${stageJob(stage, flow)}` : t('readingTrayOther');
        let group = groups.find(entry => entry.label === label);
        if (!group) groups.push(group = { label, parts: [] });
        // under its stage's heading a value needs no stage number of its own ("① 步数" reads "步数")
        const mark = stage ? `${stageMark(stage.n)} ` : '';
        const short = mark && choice.label.startsWith(mark) ? choice.label.slice(mark.length) : choice.label;
        group.parts.push(part('param', { node: choice.node, widget: choice.widget }, { label: choice.label, short, value: choice.value }));
    }
    const seen = new Set();
    const pictures = [];
    for (const image of [sourceImage, ...images]) {
        if (!image?.filename || (image.type && image.type !== 'output') || pictures.length >= MAX_PICTURE_PARTS) continue;
        const item = { filename: image.filename, subfolder: image.subfolder || '' };
        if (seen.has(partKey('picture', item))) continue;
        seen.add(partKey('picture', item));
        pictures.push(part('picture', item));
    }
    return { models, steps, params: groups, hiddenParams: hidden, pictures };
}

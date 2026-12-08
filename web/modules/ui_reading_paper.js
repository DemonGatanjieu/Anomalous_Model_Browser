/**
 * The paper of the reading view's assembly table (ui_reading_edit.js): every block drawn as it reads
 * (ui_reading_view.js's look: the idea, the steps ① → ②, model cards with covers, key value cards read
 * live, pictures), with its words typed in place in quiet boxes that look like the text (a grey hint
 * where it is empty): the idea's title and text, each block's small heading, each step's name and
 * sentence, each model's why, each key value's note, each picture's caption. Typing writes into the
 * copy being edited (ctx.reading.edit) and nothing else. Each block and each entry has a grip (a press
 * drags it, ↑ ↓ ← → move it, ui_reading_drag.js) and a quiet ✕; a block without entries waits for
 * parts. Blocks carry data-amb-rv-block and entries data-amb-rv-entry, the boxes a drop is placed by.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { LIMITS, liveValue, paramLabel, shownValue, stepTarget, stepTargets } from './reading_view.js';
import { entriesOf, moveBlockBy, moveEntryBy, removeBlock, removeEntry } from './reading_compose.js';
import { stageMark } from './recipe_flow.js';
import { outputImageUrl } from './ui_recipe_gallery.js';
import { lookUpModels, modelFace } from './ui_reading_model_card.js';
import { makeDraggable } from './ui_reading_drag.js';

const KEYS = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

/** A quiet box writing into `target[key]` as one types; a long one grows with its text. */
function field(parent, target, key, { max, hint, long = false, className = '' }) {
    const input = document.createElement(long ? 'textarea' : 'input');
    if (long) input.rows = 1;
    else input.type = 'text';
    input.className = `anomalous-rv-field${long ? ' is-long' : ''}${className ? ` ${className}` : ''}`;
    input.maxLength = max;
    input.placeholder = hint;
    input.setAttribute('aria-label', hint);
    input.value = target[key] || '';
    input.oninput = () => { target[key] = input.value; };
    parent.appendChild(input);
    return input;
}

/** A grip: a press drags, the arrow keys move by one (`move(by)` gives the moved view, or null at an end). */
function grip(parent, kit, { name, drag, label, move, focusKey }) {
    const handle = button(parent, '⠿', 'anomalous-rv-grip');
    handle.dataset.ambRvGrip = focusKey;
    handle.title = t('readingGripHint');
    handle.setAttribute('aria-label', t('readingGripLabel', { name }));
    makeDraggable(handle, kit.table, drag, () => label);
    handle.onkeydown = (event) => {
        const by = KEYS[event.key];
        if (!by || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        const moved = move(by);
        if (moved) kit.change(moved.view, moved.focus, t('readingMoved', { n: moved.position }));
    };
    return handle;
}

function removeButton(parent, label, run) {
    const remove = button(parent, '✕', 'anomalous-rv-remove');
    remove.title = label;
    remove.setAttribute('aria-label', label);
    remove.onclick = run;
}

/** The grip and ✕ of entry `index` in block `at`, in a corner of their own, or in `parent`'s row around `middle(parent)`. */
function entryTools(parent, kit, at, index, { kind, name, label, removeLabel, ordinal, middle = null }) {
    const working = kit.view();
    const tools = middle ? parent : appendText(parent, 'span', '', 'anomalous-rv-entry-tools');
    const handleSlot = ordinal ? appendText(tools, 'span', '', 'anomalous-rv-step-handle') : tools;
    if (ordinal) appendText(handleSlot, 'span', ordinal, 'anomalous-rv-step-mark').setAttribute('aria-hidden', 'true');
    grip(handleSlot, kit, {
        name, label, focusKey: `${at}-${index}`,
        drag: () => ({ kind, from: { block: at, index } }),
        move: (by) => {
            const view = moveEntryBy(working, at, index, by);
            return view && { view, focus: `${at}-${index + by}`, position: index + by + 1 };
        },
    });
    middle?.(tools);
    removeButton(tools, removeLabel, () => kit.change(removeEntry(working, at, index), null));
    return tools;
}

function emptySlot(section, type) {
    appendText(section, 'p', t('readingDropHere', { what: t(`readingBlock_${type}`) }), 'anomalous-rv-empty').dataset.ambRvEmpty = '1';
}

function flowEntries(section, block, at, kit) {
    const list = appendText(section, 'ol', '', 'anomalous-rv-steps');
    const targets = stepTargets(kit.flow);
    block.steps.forEach((step, index) => {
        if (index) appendText(list, 'li', '→', 'anomalous-rv-arrow').setAttribute('aria-hidden', 'true');
        const item = appendText(list, 'li', '', 'anomalous-rv-step-item');
        item.dataset.ambRvEntry = String(index);
        const card = appendText(item, 'div', '', 'anomalous-rv-step is-editing');
        const top = appendText(card, 'span', '', 'anomalous-rv-step-top');
        entryTools(top, kit, at, index, {
            kind: 'step', name: step.title || stageMark(index + 1), label: step.title || stageMark(index + 1),
            removeLabel: t('readingStepRemove'), ordinal: stageMark(index + 1),
            middle: row => field(row, step, 'title', { max: LIMITS.stepTitle, hint: t('readingStepTitle'), className: 'is-step-title' }),
        });
        field(card, step, 'text', { max: LIMITS.stepText, hint: t('readingStepText'), className: 'is-step-text' });
        const target = stepTarget(kit.flow, step.stage);
        if (target) appendText(card, 'span', t('readingStepBound', { step: targets.find(entry => entry.id === step.stage)?.label || '' }), 'anomalous-rv-step-bound');
    });
    if (block.steps.length < LIMITS.steps) {
        const add = button(appendText(list, 'li', '', 'anomalous-rv-step-item is-add'), `+ ${t('readingStepAdd')}`, 'anomalous-rv-add');
        add.onclick = () => {
            const view = structuredClone(kit.view());
            view.blocks[at].steps.push({ title: '', text: '', stage: '' });
            kit.change(view, null);
        };
    }
}

function modelEntries(section, block, at, kit) {
    lookUpModels(kit.ctx, block.items, kit.flow);
    const grid = appendText(section, 'div', '', 'anomalous-rv-models');
    block.items.forEach((item, index) => {
        const card = appendText(grid, 'article', '', 'anomalous-rv-model is-editing');
        card.dataset.ambRvEntry = String(index);
        const body = modelFace(card, item, kit.ctx, kit.flow, false);
        const name = body.querySelector('.anomalous-rv-model-name').textContent; // as painted: AMB's name
        entryTools(card, kit, at, index, { kind: 'model', name, label: name, removeLabel: t('readingEntryRemove') });
        field(card, item, 'why', { max: LIMITS.why, hint: t('readingModelWhy'), long: true, className: 'is-why' });
    });
}

function paramEntries(section, block, at, kit) {
    const grid = appendText(section, 'div', '', 'anomalous-rv-params');
    block.items.forEach((item, index) => {
        const row = appendText(grid, 'div', '', 'anomalous-rv-param is-editing');
        row.dataset.ambRvEntry = String(index);
        const label = paramLabel(kit.flow, item.node, item.widget);
        const top = appendText(row, 'div', '', 'anomalous-rv-param-top');
        appendText(top, 'span', label, 'anomalous-rv-param-name');
        entryTools(top, kit, at, index, { kind: 'param', name: label, label, removeLabel: t('readingEntryRemove') });
        const value = liveValue(kit.flow, item.node, item.widget);
        appendText(row, 'span', value === undefined ? t('readingValueGone') : shownValue(value), `anomalous-rv-param-value${value === undefined ? ' is-gone' : ''}`);
        field(row, item, 'note', { max: LIMITS.note, hint: t('readingParamNote'), className: 'is-note' });
    });
}

function pictureEntries(section, block, at, kit) {
    const grid = appendText(section, 'div', '', `anomalous-rv-pictures${block.items.length === 1 ? ' is-single' : ''}`);
    block.items.forEach((item, index) => {
        const figure = appendText(grid, 'figure', '', 'anomalous-rv-picture is-editing');
        figure.dataset.ambRvEntry = String(index);
        const frame = appendText(figure, 'div', '', 'anomalous-rv-picture-open');
        const image = document.createElement('img');
        image.src = outputImageUrl({ ...item, type: 'output' });
        image.alt = item.caption || '';
        image.draggable = false;
        image.onerror = () => {
            figure.classList.add('is-missing');
            frame.replaceChildren();
            appendText(frame, 'span', t('readingPictureMissing'), 'anomalous-rv-picture-missing');
        };
        frame.append(image);
        const label = t('readingPictureN', { n: index + 1 });
        entryTools(figure, kit, at, index, { kind: 'picture', name: label, label, removeLabel: t('readingEntryRemove') });
        field(figure, item, 'caption', { max: LIMITS.caption, hint: t('readingPictureCaption'), className: 'is-caption' });
    });
}

/** Draws the blocks of the view being edited into `paper`. `kit`: { ctx, flow, table, view(), change(view, focusKey, said) }. */
export function renderPaper(paper, kit) {
    const working = kit.view();
    if (!working.blocks.length) appendText(paper, 'p', t('readingPaperEmpty'), 'anomalous-rv-paper-empty');
    working.blocks.forEach((block, at) => {
        const section = appendText(paper, 'section', '', `anomalous-rv-block is-${block.type} is-editing`);
        section.dataset.ambRvBlock = String(at);
        const head = appendText(section, 'div', '', 'anomalous-rv-block-head');
        const name = t(`readingBlock_${block.type}`);
        if (block.type === 'idea') appendText(head, 'span', name, 'anomalous-rv-heading is-quiet');
        else field(head, block, 'title', { max: LIMITS.title, hint: name, className: 'is-heading' });
        grip(head, kit, {
            name, label: name, focusKey: String(at),
            drag: () => ({ move: at }),
            move: (by) => {
                const view = moveBlockBy(working, at, by);
                return view && { view, focus: String(at + by), position: at + by + 1 };
            },
        });
        removeButton(head, t('readingBlockRemove'), () => kit.change(removeBlock(working, at), null));
        if (block.type === 'idea') {
            field(section, block, 'title', { max: LIMITS.title, hint: t('readingIdeaTitle'), className: 'is-title' });
            field(section, block, 'text', { max: LIMITS.idea, hint: t('readingIdeaText'), long: true, className: 'is-text' });
            return;
        }
        if (!entriesOf(block).length) {
            emptySlot(section, block.type);
            return;
        }
        ({ flow: flowEntries, models: modelEntries, params: paramEntries, pictures: pictureEntries })[block.type](section, block, at, kit);
    });
}

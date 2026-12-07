/**
 * Editing a workflow's reading view (ui_reading_view.js hands it over on 编辑): the blocks one under
 * another, each with ↑ ↓ ✕; the idea's title and text; the steps (a title, a sentence, the stage it is
 * bound to, its own ↑ ↓ ✕, + a step); the models, key values and pictures ticked from the workflow's own
 * (reading_view.js modelChoices / paramChoices, its pictures), each ticked one with its why, note or
 * caption; + a block; 按当前工作流重新起稿 for a fresh draft. Typing writes into the copy being edited
 * (ctx.reading.edit) and nothing else; 保存 sends it tidied (tidyReadingView) to
 * /anomalous/recipe_reading_view, which checks it again and keeps it in the recipe; 取消 drops the copy.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { BLOCK_TYPES, LIMITS, emptyBlock, modelChoices, paramChoices, shownValue, stepTargets, tidyReadingView } from './reading_view.js';
import { shortName, stageMark } from './recipe_flow.js';
import { paintModelName } from './ui_model_name_switch.js';
import { shownFlow } from './ui_recipe_flow.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { anomalousAlert } from './ui_dialog.js';

const MAX_PICTURE_CHOICES = 24;

/** A text box writing into `target[key]` as one types; a long one grows with its text. */
function field(parent, target, key, { max, placeholder, multiline = false, className = '' }) {
    const input = document.createElement(multiline ? 'textarea' : 'input');
    if (!multiline) input.type = 'text';
    else input.rows = 2;
    input.className = `anomalous-rv-input${multiline ? ' is-long' : ''}${className ? ` ${className}` : ''}`;
    input.maxLength = max;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.value = target[key] || '';
    input.oninput = () => { target[key] = input.value; };
    parent.appendChild(input);
    return input;
}

const move = (list, at, by) => {
    const to = at + by;
    if (to < 0 || to >= list.length) return false;
    [list[at], list[to]] = [list[to], list[at]];
    return true;
};

/** The ↑ ↓ ✕ of an entry in `list` at `at`; `redraw` after each. */
function orderTools(parent, list, at, redraw, labels) {
    const tools = appendText(parent, 'span', '', 'anomalous-rv-tools');
    const tool = (text, title, run, disabled = false) => {
        const item = button(tools, text, 'anomalous-wf-icon-btn anomalous-rv-tool');
        item.title = title;
        item.setAttribute('aria-label', title);
        item.disabled = disabled;
        item.onclick = () => { if (run() !== false) redraw(); };
    };
    tool('↑', labels.up, () => move(list, at, -1), at === 0);
    tool('↓', labels.down, () => move(list, at, 1), at === list.length - 1);
    tool('✕', labels.remove, () => { list.splice(at, 1); });
}

function flowEditor(card, block, flow, redraw) {
    const targets = stepTargets(flow);
    block.steps.forEach((step, at) => {
        const row = appendText(card, 'div', '', 'anomalous-rv-edit-step');
        appendText(row, 'span', stageMark(at + 1), 'anomalous-rv-step-mark');
        field(row, step, 'title', { max: LIMITS.stepTitle, placeholder: t('readingStepTitle') });
        field(row, step, 'text', { max: LIMITS.stepText, placeholder: t('readingStepText'), className: 'is-wide' });
        const select = document.createElement('select');
        select.className = 'anomalous-rv-select';
        select.setAttribute('aria-label', t('readingStepBind'));
        for (const [id, label] of [['', t('readingStepUnbound')], ...targets.map(target => [target.id, target.label])]) {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = label;
            select.appendChild(option);
        }
        if (step.stage && !targets.some(target => target.id === step.stage)) step.stage = '';
        select.value = step.stage || '';
        select.onchange = () => { step.stage = select.value; };
        row.appendChild(select);
        orderTools(row, block.steps, at, redraw, { up: t('readingMoveUp'), down: t('readingMoveDown'), remove: t('readingStepRemove') });
    });
    const add = button(card, `+ ${t('readingStepAdd')}`, 'anomalous-rv-add');
    add.disabled = block.steps.length >= LIMITS.steps;
    add.onclick = () => {
        block.steps.push({ title: '', text: '', stage: '' });
        redraw();
    };
}

/** A tick for each choice; a ticked one adds an item to `block.items` (found again by `same`), then its own box. */
function picks(card, block, choices, { same, make, label, box, limit, redraw }) {
    const list = appendText(card, 'div', '', 'anomalous-rv-picks');
    const full = block.items.length >= limit;
    for (const choice of choices) {
        const item = block.items.find(entry => same(entry, choice));
        const row = appendText(list, 'div', '', `anomalous-rv-pick${item ? ' is-on' : ''}`);
        const tick = document.createElement('label');
        tick.className = 'anomalous-rv-pick-tick';
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = Boolean(item);
        check.disabled = !item && full;
        check.onchange = () => {
            if (check.checked) block.items.push(make(choice));
            else block.items.splice(block.items.indexOf(item), 1);
            redraw();
        };
        tick.appendChild(check);
        label(tick, choice);
        row.appendChild(tick);
        if (item) box(row, item);
    }
    if (full) appendText(card, 'p', t('readingPickFull', { count: limit }), 'anomalous-wfd-muted');
}

function modelsEditor(card, block, flow, ctx, redraw) {
    const choices = modelChoices(flow, ctx.references);
    for (const item of block.items) if (!choices.some(choice => choice.value === item.value)) choices.push({ node: item.node, value: item.value, kind: 'model' });
    picks(card, block, choices, {
        limit: LIMITS.models, redraw,
        same: (item, choice) => item.value === choice.value,
        make: choice => ({ node: choice.node, value: choice.value, why: '' }),
        label: (tick, choice) => {
            paintModelName(appendText(tick, 'span', shortName(choice.value), 'anomalous-rv-pick-name'), choice.value);
            appendText(tick, 'span', choice.kind === 'lora' ? 'LoRA' : t(choice.kind === 'control' ? 'readingKindControl' : 'readingKindModel'), 'anomalous-rv-pick-note');
        },
        box: (row, item) => field(row, item, 'why', { max: LIMITS.why, placeholder: t('readingModelWhy'), multiline: true }),
    });
}

function paramsEditor(card, block, flow, redraw) {
    const choices = paramChoices(flow);
    for (const item of block.items) {
        if (!choices.some(choice => choice.node === item.node && choice.widget === item.widget)) choices.push({ node: item.node, widget: item.widget, value: undefined, label: item.widget });
    }
    picks(card, block, choices, {
        limit: LIMITS.params, redraw,
        same: (item, choice) => item.node === choice.node && item.widget === choice.widget,
        make: choice => ({ node: choice.node, widget: choice.widget, note: '' }),
        label: (tick, choice) => {
            appendText(tick, 'span', choice.label, 'anomalous-rv-pick-name');
            appendText(tick, 'span', choice.value === undefined ? t('readingValueGone') : shownValue(choice.value), 'anomalous-rv-pick-note');
        },
        box: (row, item) => field(row, item, 'note', { max: LIMITS.note, placeholder: t('readingParamNote') }),
    });
}

function pictureChoices(ctx, block) {
    const seen = new Set();
    const choices = [];
    for (const image of [ctx.recipe.source_image, ...block.items, ...(ctx.gallery.images || [])]) {
        // a picked one first among them, so it stays in reach however many pictures the workflow made
        if (!image?.filename || (image.type && image.type !== 'output')) continue;
        const key = `${image.subfolder || ''}/${image.filename}`;
        if (seen.has(key) || choices.length >= MAX_PICTURE_CHOICES) continue;
        seen.add(key);
        choices.push({ filename: image.filename, subfolder: image.subfolder || '' });
    }
    return choices;
}

function picturesEditor(card, block, ctx, redraw) {
    const choices = pictureChoices(ctx, block);
    if (!choices.length) {
        appendText(card, 'p', t(ctx.gallery.status === 'loading' ? 'recipeGalleryLoading' : 'readingNoPictures'), 'anomalous-wfd-muted');
        return;
    }
    const same = (item, choice) => item.filename === choice.filename && item.subfolder === choice.subfolder;
    const grid = appendText(card, 'div', '', 'anomalous-rv-pick-pictures');
    const full = block.items.length >= LIMITS.pictures;
    for (const choice of choices) {
        const item = block.items.find(entry => same(entry, choice));
        const tick = appendText(grid, 'label', '', `anomalous-rv-pick-picture${item ? ' is-on' : ''}`);
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = Boolean(item);
        check.disabled = !item && full;
        check.setAttribute('aria-label', choice.filename);
        check.onchange = () => {
            if (check.checked) block.items.push({ ...choice, caption: '' });
            else block.items.splice(block.items.indexOf(item), 1);
            redraw();
        };
        const image = document.createElement('img');
        image.src = outputThumbnailUrl(choice);
        image.alt = '';
        image.loading = 'lazy';
        tick.append(check, image);
    }
    block.items.forEach((item, at) => {
        const row = appendText(card, 'div', '', 'anomalous-rv-edit-caption');
        appendText(row, 'span', t('readingPictureN', { n: at + 1 }), 'anomalous-rv-pick-note');
        field(row, item, 'caption', { max: LIMITS.caption, placeholder: t('readingPictureCaption'), className: 'is-wide' });
    });
}

async function saveView(ctx, view) {
    const response = await fetch('/anomalous/recipe_reading_view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: ctx.owner.recipeDetailFilename, reading_view: view }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.status !== 'success') throw new Error(payload.message || `HTTP ${response.status}`);
    return payload.reading_view || null;
}

/** Draws the editor for ctx.reading.edit into `main`. `writeDraft()`: a fresh draft from the workflow. */
export function renderReadingEditor(main, ctx, { writeDraft }) {
    const working = ctx.reading.edit;
    const flow = shownFlow(ctx, null).flow;
    const redraw = () => {
        const top = main.scrollTop;
        ctx.rerender();
        main.scrollTop = top;
    };
    const bar = appendText(main, 'div', '', 'anomalous-rv-edit-bar');
    const save = button(bar, t('readingSave'), 'anomalous-wfd-primary');
    const cancel = button(bar, t('readingCancel'), 'anomalous-rv-button');
    const again = button(bar, t('readingRedraft'), 'anomalous-rv-button');
    again.title = t('readingRedraftHint');
    cancel.onclick = () => {
        ctx.reading.edit = null;
        ctx.rerender();
    };
    again.onclick = async () => {
        again.disabled = true;
        try {
            ctx.reading.edit = await writeDraft();
        } finally {
            redraw();
        }
    };
    save.onclick = async () => {
        save.disabled = true;
        try {
            const kept = await saveView(ctx, tidyReadingView(working));
            if (kept) ctx.recipe.reading_view = kept;
            else delete ctx.recipe.reading_view;
            ctx.reading.edit = null;
            ctx.reading.draft = null;
            ctx.rerender();
        } catch (error) {
            console.error('Could not save the reading view:', error);
            save.disabled = false;
            await anomalousAlert(`${t('readingSaveError')}\n${error.message || ''}`);
        }
    };
    const list = appendText(main, 'div', '', 'anomalous-rv-edit');
    working.blocks.forEach((block, at) => {
        const card = appendText(list, 'section', '', `anomalous-rv-edit-block is-${block.type}`);
        const head = appendText(card, 'div', '', 'anomalous-rv-edit-head');
        appendText(head, 'span', t(`readingBlock_${block.type}`), 'anomalous-rv-heading');
        orderTools(head, working.blocks, at, redraw, { up: t('readingMoveUp'), down: t('readingMoveDown'), remove: t('readingBlockRemove') });
        if (block.type === 'idea') {
            field(card, block, 'title', { max: LIMITS.title, placeholder: t('readingIdeaTitle') });
            field(card, block, 'text', { max: LIMITS.idea, placeholder: t('readingIdeaText'), multiline: true });
            return;
        }
        field(card, block, 'title', { max: LIMITS.title, placeholder: t('readingBlockTitle') });
        if (block.type === 'flow') flowEditor(card, block, flow, redraw);
        else if (block.type === 'models') modelsEditor(card, block, flow, ctx, redraw);
        else if (block.type === 'params') paramsEditor(card, block, flow, redraw);
        else picturesEditor(card, block, ctx, redraw);
    });
    const add = button(main, `+ ${t('readingBlockAdd')}`, 'anomalous-rv-add is-block');
    add.disabled = working.blocks.length >= LIMITS.blocks;
    add.onclick = () => openPopupMenu(add, BLOCK_TYPES.map(type => ({
        label: t(`readingBlock_${type}`),
        run: () => {
            working.blocks.push(emptyBlock(type));
            redraw();
        },
    })));
}

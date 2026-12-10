/**
 * A workflow's reading view in its details (ui_recipe_detail.js): the flat 阅读 | 参数 switch on top and,
 * on 阅读, the blocks (reading_view.js) one under another like a recipe card, nothing to type into: the
 * idea, the steps as ① → ② (a step bound to a stage jumps to it on 参数, picked in the flow), the models
 * with their covers, AMB names (following "Show file names") and whether this computer has them, the
 * key values as the shown values set them (the workflow's own or a preset, chosen above them), and the
 * pictures, a click opening one large. The details open on the mode last chosen with the switch (kept in
 * this browser), before any choice on 阅读 when a reading view is saved, else on 参数; 阅读 without a saved
 * view shows a draft written from the workflow (not saved until 编辑 saves it). 编辑 hands the view to
 * ui_reading_edit.js; 交给 AI 整理 / 让 AI 润色 beside it and an AI's view waiting or shown: ui_reading_ai.js.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { draftReadingView, liveValue, paramLabel, shownValue, stepTarget } from './reading_view.js';
import { shortName, stageMark } from './recipe_flow.js';
import { modelIndex, nameForValue } from './model_names.js';
import { shownFlow } from './ui_recipe_flow.js';
import { listedSets } from './ui_recipe_sets.js';
import { openGalleryImageDetail, outputImageUrl } from './ui_recipe_gallery.js';
import { lookUpModels, modelFace } from './ui_reading_model_card.js';
import { renderReadingEditor, stopEditing } from './ui_reading_edit.js';
import { renderStaleBar } from './ui_preset_stale.js';
import { lookUpPreset, presetItem } from './ui_preset_models.js';
import { FRAME_WIDGETS, framesIn } from './video_length.js';
import { aiShownView, renderAiBar, renderAiHand } from './ui_reading_ai.js';

const MODE_KEY = 'anomalous_wfd_mode'; // 阅读 or 参数, as the person last chose it on any workflow

/** The mode this browser last chose with the switch ('read' | 'params'), or null when none was chosen yet. */
export function rememberedMode() {
    try {
        const mode = localStorage.getItem(MODE_KEY);
        return mode === 'read' || mode === 'params' ? mode : null;
    } catch (error) {
        return null;
    }
}

function rememberMode(mode) {
    try {
        localStorage.setItem(MODE_KEY, mode);
    } catch (error) {
        console.warn('Could not remember the workflow details mode:', error);
    }
}

/**
 * The reading state of a details page: on the mode last chosen with the switch (阅读 drafts a view for a
 * workflow that has none saved); before any choice, on 阅读 when `recipe` has a saved reading view, else on 参数.
 */
export function createReading(recipe) {
    // extra: references asked about for models the recipe's own references lack (asked once each)
    return { mode: rememberedMode() || (recipe?.reading_view ? 'read' : 'params'), edit: null, draft: null, drafting: false, extra: [] };
}

/** The draft for ctx's workflow from its own values (models by AMB's names once the index is read). */
export async function writeDraft(ctx) {
    const found = await modelIndex().catch(() => null);
    return draftReadingView({
        recipe: ctx.recipe, flow: shownFlow(ctx, null).flow, references: ctx.references, images: ctx.gallery.images,
        nameOf: file => nameForValue(found, file) || shortName(file),
    });
}

const shownView = ctx => aiShownView(ctx) || ctx.recipe.reading_view || ctx.reading.draft;

/** The flat 阅读 | 参数 switch, with 编辑 on the right while reading. */
export function renderReadingSwitch(main, ctx) {
    const { reading } = ctx;
    const row = appendText(main, 'div', '', 'anomalous-rv-switch');
    const modes = appendText(row, 'div', '', 'anomalous-rv-modes');
    modes.setAttribute('role', 'tablist');
    for (const mode of ['read', 'params']) {
        const item = button(modes, t(mode === 'read' ? 'readingModeRead' : 'readingModeParams'), `anomalous-rv-mode${reading.mode === mode ? ' is-active' : ''}`);
        item.setAttribute('role', 'tab');
        item.setAttribute('aria-selected', String(reading.mode === mode));
        item.onclick = () => {
            if (reading.mode === mode) return;
            stopEditing(ctx);
            reading.mode = mode;
            reading.edit = null;
            rememberMode(mode);
            ctx.rerender();
        };
    }
    if (reading.mode !== 'read' || reading.edit) return;
    const view = shownView(ctx);
    if (!ctx.recipe.reading_view && view) appendText(row, 'span', t('readingDraftNote'), 'anomalous-rv-draft-note');
    const edit = button(row, t('readingEdit'), 'anomalous-rv-button anomalous-rv-edit-open');
    edit.disabled = !view || Boolean(aiShownView(ctx));
    edit.onclick = () => {
        reading.edit = structuredClone(view);
        ctx.rerender();
    };
    renderAiHand(row, ctx);
}

function heading(section, text) {
    appendText(section, 'h3', text, 'anomalous-rv-heading');
}

function ideaBlock(parent, block) {
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-idea');
    if (block.title) appendText(section, 'h2', block.title, 'anomalous-rv-title');
    if (block.text) appendText(section, 'p', block.text, 'anomalous-rv-text');
}

/** Goes to 参数 with the stage or part of node `id` picked in the flow (ui_recipe_flow.js), its values under it. */
function jumpTo(ctx, id) {
    ctx.reading.mode = 'params';
    ctx.parameterState.editor = null;
    ctx.parameterState.flowPick = id;
    ctx.select('set');
}

function flowBlock(parent, block, ctx, flow) {
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-flow');
    heading(section, block.title || t('readingBlock_flow'));
    const list = appendText(section, 'ol', '', 'anomalous-rv-steps');
    block.steps.forEach((step, at) => {
        if (at) appendText(list, 'li', '→', 'anomalous-rv-arrow').setAttribute('aria-hidden', 'true');
        const item = appendText(list, 'li', '', 'anomalous-rv-step-item');
        const target = stepTarget(flow, step.stage);
        const card = target ? button(item, '', 'anomalous-rv-step is-bound') : appendText(item, 'div', '', 'anomalous-rv-step');
        if (target) {
            card.title = t('readingStepJump');
            card.onclick = () => jumpTo(ctx, step.stage);
        }
        const top = appendText(card, 'span', '', 'anomalous-rv-step-top');
        appendText(top, 'span', stageMark(at + 1), 'anomalous-rv-step-mark');
        appendText(top, 'strong', step.title, 'anomalous-rv-step-title');
        if (step.text) appendText(card, 'span', step.text, 'anomalous-rv-step-text');
    });
}

/** The models, each as the preset shown has it (another file in its slot is marked: ui_preset_models.js presetItem). */
function modelsBlock(parent, block, ctx, shown) {
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-models');
    heading(section, block.title || t('readingBlock_models'));
    lookUpPreset(ctx, ctx.notebook);
    const items = block.items.map(item => presetItem(ctx, item, shown));
    lookUpModels(ctx, items, shown.flow);
    const grid = appendText(section, 'div', '', 'anomalous-rv-models');
    for (const item of items) {
        const card = appendText(grid, 'article', '', `anomalous-rv-model${item.changed ? ' is-changed' : ''}`);
        const body = modelFace(card, item, ctx, shown.flow);
        if (item.changed) {
            const note = appendText(body, 'span', t('readingModelByPreset'), 'anomalous-rv-model-preset');
            note.title = item.was;
        }
        if (item.why) appendText(card, 'p', item.why, 'anomalous-rv-model-why');
    }
}

/** The chips to read the key values by: the workflow's own values, then each preset. */
function presetChips(section, ctx) {
    const sets = listedSets(ctx.recipe, ctx.parameterState.notebooks);
    if (!sets.length) return;
    const row = appendText(section, 'div', '', 'anomalous-rv-presets');
    appendText(row, 'span', t('readingValuesBy'), 'anomalous-rv-presets-label');
    for (const [file, label] of [[null, t('workflowOwnValuesShort')], ...sets.map(set => [set.filename, set.name || t('recipeParameterUntitled')])]) {
        const chip = button(row, label, `anomalous-rv-preset${ctx.view.filename === file ? ' is-active' : ''}`);
        chip.setAttribute('aria-pressed', String(ctx.view.filename === file));
        chip.onclick = () => ctx.select('set', file);
    }
    renderStaleBar(section, ctx);
}

function paramsBlock(parent, block, ctx, shown) {
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-params');
    heading(section, block.title || t('readingBlock_params'));
    presetChips(section, ctx);
    const list = appendText(section, 'dl', '', 'anomalous-rv-params');
    for (const item of block.items) {
        const row = appendText(list, 'div', '', 'anomalous-rv-param');
        appendText(row, 'dt', paramLabel(shown.flow, item.node, item.widget), 'anomalous-rv-param-name');
        const value = liveValue(shown.flow, item.node, item.widget);
        const changed = ctx.view.filename && JSON.stringify(value) !== JSON.stringify(liveValue(shown.own, item.node, item.widget));
        const strong = appendText(row, 'dd', value === undefined ? t('readingValueGone') : shownValue(value), `anomalous-rv-param-value${value === undefined ? ' is-gone' : ''}${changed ? ' is-changed' : ''}`);
        if (changed) strong.title = t('readingValueChanged');
        if (FRAME_WIDGETS.includes(item.widget) && Number.isFinite(value)) {
            appendText(row, 'dd', framesIn(value, shown.flow.video), 'anomalous-rv-param-note');
        }
        if (item.note) appendText(row, 'dd', item.note, 'anomalous-rv-param-note');
    }
}

function picturesBlock(parent, block, ctx) {
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-pictures');
    heading(section, block.title || t('readingBlock_pictures'));
    const grid = appendText(section, 'div', '', `anomalous-rv-pictures${block.items.length === 1 ? ' is-single' : ''}`);
    const images = block.items.map(item => ({ filename: item.filename, subfolder: item.subfolder, type: 'output' }));
    block.items.forEach((item, at) => {
        const figure = appendText(grid, 'figure', '', 'anomalous-rv-picture');
        const url = outputImageUrl(images[at]);
        const open = button(figure, '', 'anomalous-rv-picture-open');
        open.title = t('galleryOpenPicture');
        open.onclick = () => openGalleryImageDetail(ctx.owner, images, images[at], url);
        const image = document.createElement('img');
        image.src = url;
        image.alt = item.caption || '';
        image.onerror = () => {
            figure.classList.add('is-missing');
            open.replaceChildren();
            open.disabled = true;
            appendText(open, 'span', t('readingPictureMissing'), 'anomalous-rv-picture-missing');
        };
        open.append(image);
        if (item.caption) appendText(figure, 'figcaption', item.caption, 'anomalous-rv-caption');
    });
}

/** Draws 阅读 into `main`: the editor while editing, else the blocks of the saved view or the draft. */
export function renderReading(main, ctx) {
    const { reading } = ctx;
    if (reading.edit) {
        renderReadingEditor(main, ctx, { writeDraft: () => writeDraft(ctx) });
        return;
    }
    stopEditing(ctx);
    const view = shownView(ctx);
    if (!view) {
        appendText(main, 'p', t('readingDrafting'), 'anomalous-wfd-muted');
        // the draft waits for the workflow's pictures (the details draw again once they are read) to pick one
        if (!reading.drafting && !['idle', 'loading'].includes(ctx.gallery.status)) {
            reading.drafting = true;
            writeDraft(ctx).then((draft) => {
                reading.draft = draft;
            }, (error) => {
                console.error('Could not draft the reading view:', error);
                reading.draft = { version: 1, blocks: [] };
            }).finally(() => {
                reading.drafting = false;
                ctx.rerender();
            });
        }
        return;
    }
    const shown = shownFlow(ctx, ctx.notebook);
    renderAiBar(main, ctx);
    const article = appendText(main, 'article', '', `anomalous-rv${aiShownView(ctx) ? ' is-ai-peek' : ''}`);
    if (!view.blocks.length) appendText(article, 'p', t('readingEmpty'), 'anomalous-wfd-muted');
    for (const block of view.blocks) {
        if (block.type === 'idea') ideaBlock(article, block);
        else if (block.type === 'flow') flowBlock(article, block, ctx, shown.flow);
        else if (block.type === 'models') modelsBlock(article, block, ctx, shown);
        else if (block.type === 'params') paramsBlock(article, block, ctx, shown);
        else if (block.type === 'pictures') picturesBlock(article, block, ctx);
    }
}

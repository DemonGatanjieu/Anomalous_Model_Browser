/**
 * The blocks of a workflow's reading view as one reads them (ui_reading_view.js), nothing to type into: the
 * idea, the steps as ① → ② (a step bound to a stage jumps to it on 参数, picked in the flow), the models
 * with their covers and AMB names (one a preset puts in place marked), the key values as the shown values
 * set them (what a preset changes in orange, the own value struck), and after them always the prompts.
 */

import { translate as t } from './locales.js';
import { appendCopyButton, appendText, button } from './ui_recipe_detail_dom.js';
import { liveValue, paramLabel, shownValue, stepTarget } from './reading_view.js';
import { stageMark } from './recipe_flow.js';
import { lookUpModels, modelFace } from './ui_reading_model_card.js';
import { lookUpPreset, presetItem, slotOf } from './ui_preset_models.js';
import { renderPresetCards } from './ui_preset_cards.js';
import { promptValues } from './ui_recipe_parameters.js';
import { promptRoleLabel } from './ui_recipe_parameter_utils.js';
import { FRAME_WIDGETS, framesIn } from './video_length.js';
import { nodeValues } from './recipe_flow.js';
import { addPromptMeaning } from './ui_prompt_meaning.js';
import { editableValue, modelTools } from './ui_value_edit.js';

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
            const note = appendText(body, 'span', t(ctx.notebook.filename ? 'readingModelByPreset' : 'readingModelJustChanged'), 'anomalous-rv-model-preset');
            note.title = item.was;
        }
        const held = slotOf(shown.flow, item);
        if (held) modelTools(ctx, body, { ...held, label: t('recipeDetailModel') });
        if (item.why) appendText(card, 'p', item.why, 'anomalous-rv-model-why');
    }
}

function paramsBlock(parent, block, ctx, shown) {
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-params');
    heading(section, block.title || t('readingBlock_params'));
    const list = appendText(section, 'dl', '', 'anomalous-rv-params');
    for (const item of block.items) {
        const row = appendText(list, 'div', '', 'anomalous-rv-param');
        appendText(row, 'dt', paramLabel(shown.flow, item.node, item.widget), 'anomalous-rv-param-name');
        const value = liveValue(shown.flow, item.node, item.widget);
        const own = liveValue(shown.own, item.node, item.widget);
        const changed = ctx.notebook && JSON.stringify(value) !== JSON.stringify(own);
        const cell = appendText(row, 'dd', '', `anomalous-rv-param-value${value === undefined ? ' is-gone' : ''}${changed ? ' is-changed' : ''}`);
        const said = appendText(cell, 'span', value === undefined ? t('readingValueGone') : shownValue(value));
        const node = shown.flow.nodes.get(String(item.node));
        const index = node ? nodeValues(node).findIndex(entry => entry.name === item.widget) : -1;
        if (index >= 0 && value !== undefined) editableValue(ctx, said, { node, index, name: item.widget, label: paramLabel(shown.flow, item.node, item.widget), value });
        if (changed) appendText(cell, 's', shownValue(own), 'anomalous-wfd-flow-was').title = t('readingValueChanged');
        if (FRAME_WIDGETS.includes(item.widget) && Number.isFinite(value)) {
            appendText(row, 'dd', framesIn(value, shown.flow.video), 'anomalous-rv-param-note');
        }
        if (item.note) appendText(row, 'dd', item.note, 'anomalous-rv-param-note');
    }
}

/** The box of node `id` holding exactly `text`: { node, index, name }, or null. */
function promptBox(flow, id, text) {
    const node = flow.nodes.get(String(id));
    const index = node ? nodeValues(node).findIndex(entry => entry.value === text) : -1;
    return index < 0 ? null : { node, index, name: nodeValues(node)[index].name };
}

/** The prompts of the values shown, to read, copy and have in the reader's language; one a preset changed says so in orange. */
function promptsBlock(parent, ctx, shown) {
    const { recipe, notebook } = ctx;
    const { positive, negative, entries } = promptValues(notebook?.data?.workflow ? notebook.data : recipe, recipe);
    const own = notebook ? promptValues(recipe) : null;
    const texts = [...positive.map(text => ['positive', text]), ...negative.filter(text => !positive.includes(text)).map(text => ['negative', text])];
    if (!texts.length) return;
    const section = appendText(parent, 'section', '', 'anomalous-rv-block is-prompts');
    heading(section, t('recipeDetailPrompts'));
    for (const [role, text] of texts) {
        const box = appendText(section, 'div', '', `anomalous-rv-prompt is-${role}${own && !own[role].includes(text) ? ' is-changed' : ''}`);
        const head = appendText(box, 'div', '', 'anomalous-rv-prompt-head');
        appendText(head, 'span', promptRoleLabel(role), 'anomalous-rv-prompt-role');
        const words = appendText(box, 'p', text, 'anomalous-rv-prompt-text');
        addPromptMeaning(head, box, text);
        appendCopyButton(head, text);
        const held = promptBox(shown.flow, entries.find(entry => entry.text === text)?.id, text);
        if (held) editableValue(ctx, words, { ...held, label: promptRoleLabel(role), value: text });
    }
}

/**
 * Draws the blocks of `view` into `article` in its order, then the prompts. The pictures stand beside them
 * (ui_recipe_side.js); the presets come before the first block they change, the models or the values.
 */
export function renderReadingBlocks(article, view, ctx, shown) {
    const blocks = view.blocks.filter(block => block.type !== 'pictures');
    const drawn = { idea: ideaBlock, flow: (parent, block) => flowBlock(parent, block, ctx, shown.flow), models: modelsBlock, params: paramsBlock };
    const at = blocks.findIndex(block => block.type === 'models' || block.type === 'params');
    blocks.forEach((block, n) => {
        if (n === at) renderPresetCards(article, ctx);
        drawn[block.type]?.(article, block, ctx, shown);
    });
    if (at < 0) renderPresetCards(article, ctx);
    promptsBlock(article, ctx, shown);
}

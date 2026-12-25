/**
 * 参数, the values of a workflow's details: the presets (ui_preset_cards.js), what one does with the one shown
 * and what it sets otherwise in words, the flow (ui_recipe_flow.js), then every node's values by the stage that
 * uses them (ui_recipe_flow_pick.js), the prompts, the models and the workflow's own notes and tags.
 */

import { translate as t } from './locales.js';
import { applyRecipeParametersToCanvas } from './recipe_actions.js';
import { appendText, button, dateText } from './ui_recipe_detail_dom.js';
import { renderPromptSection } from './ui_recipe_parameters.js';
import { renderParameterNotebookEditor } from './ui_preset_editor.js';
import { renderRecipeInfo } from './ui_recipe_info.js';
import { renderRecipeModels } from './ui_recipe_models.js';
import { missingCounts } from './workflow_model_fix.js';
import { deleteSet, editNewSet, renameSet } from './ui_recipe_sets.js';
import { openParamCompare } from './ui_param_compare.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { focusTest } from './recipe_focus.js';
import { drawFocus, focusStars } from './ui_recipe_focus.js';
import { handWorkflowToAi } from './ui_ai_handoff.js';
import { lookUpPreset } from './ui_preset_models.js';
import { paintChange, presetChanges, renderPresetCards } from './ui_preset_cards.js';
import { renderFlow, shownFlow } from './ui_recipe_flow.js';
import { renderStageParameters } from './ui_recipe_flow_pick.js';

const FOLDS_KEY = 'anomalous_wfd_folds';

/** This browser's memory of the details (folds left open, tips seen); without storage it just forgets. */
function stored(key, fallback) {
    try {
        const value = localStorage.getItem(key);
        return value === null ? fallback : JSON.parse(value);
    } catch (error) {
        return fallback;
    }
}

function store(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (error) {
        console.warn('Could not remember a workflow details choice:', error);
    }
}

/**
 * A folded section: its body is drawn the first time it opens. It opens as the viewer last left
 * it (`name`), or anyway when `open`; `note` ({ text, warn }) follows the title.
 */
function foldedSection(parent, { title, name, note = null, open = false }, draw) {
    const box = document.createElement('details');
    box.className = 'anomalous-wfd-section is-folded';
    const summary = appendText(box, 'summary', title);
    if (note) appendText(summary, 'span', note.text, `anomalous-wfd-fold-note${note.warn ? ' is-warn' : ''}`);
    summary.addEventListener('click', () => store(FOLDS_KEY, { ...stored(FOLDS_KEY, {}), [name]: !box.open }));
    let drawn = false;
    const drawOnce = () => {
        if (drawn || !box.open) return;
        drawn = true;
        draw(box);
    };
    box.addEventListener('toggle', drawOnce);
    parent.appendChild(box);
    box.open = open || Boolean(stored(FOLDS_KEY, {})[name]);
    drawOnce();
}

/** The models' state after the title: how many are missing, or that all are here (once checked). */
function modelsNote(references) {
    if (!references.some(ref => ref.currentAvailability)) return null;
    const { missing, found } = missingCounts(references);
    return missing ? { text: t(found ? 'recipeStatusMissingFound' : 'recipeStatusMissing', { count: missing, found }), warn: true } : { text: t('recipeStatusReady') };
}

/** Writes `source`'s values onto the canvas's matching nodes and says how it went. */
function applyToCanvas(source, applyButton, status) {
    applyButton.disabled = true;
    status.classList.remove('is-error');
    try {
        const result = applyRecipeParametersToCanvas(source);
        status.textContent = t('recipeParameterApplied', { count: result.widgets });
    } catch (error) {
        console.error('Could not apply parameter set:', error);
        const key = {
            recipe_parameter_skeleton_mismatch: 'recipeParameterSkeletonMismatch',
            recipe_parameter_widget_mismatch: 'recipeParameterWidgetMismatch',
            recipe_parameter_node_unavailable: 'recipeParameterNodeUnavailable',
        }[error.code] || 'recipeParameterApplyError';
        status.textContent = `${t(key)} ${error.message || ''}`.trim();
        status.classList.add('is-error');
    } finally {
        applyButton.disabled = false;
    }
}

function setHead(main, ctx, notebook, source) {
    const { recipe } = ctx;
    const name = notebook ? notebook.name || t('recipeParameterUntitled') : t('workflowOwnValues');
    const head = document.createElement('div');
    head.className = 'anomalous-wfd-set-head';
    const titles = document.createElement('div');
    titles.className = 'anomalous-wfd-set-titles';
    const heading = appendText(titles, 'h2', name, 'anomalous-wfd-set-title');
    if (notebook) heading.title = dateText(notebook.timestamp);
    const actions = document.createElement('div');
    actions.className = 'anomalous-wfd-actions';
    const status = document.createElement('small');
    status.className = 'anomalous-wfd-apply-status';
    // Quiet: the details' one strong button is Open / Append in the bar above.
    const apply = button(actions, t('recipeParameterApply'), 'anomalous-wf-filter anomalous-wfd-apply');
    apply.title = t('recipeParameterApplyHint');
    apply.onclick = () => applyToCanvas(source, apply, status);
    const own = { workflow: recipe.workflow, label: t('workflowOwnValues') };
    const mine = { workflow: source.workflow, label: name };
    const hand = button(actions, `✦ ${t('aiHand')}`, 'anomalous-wf-filter');
    hand.title = t('workflowHandHint');
    // the AI runs it by name: run_workflow(workflow="workflow / preset") applies the preset (api/mcp_fill.py)
    hand.onclick = () => void handWorkflowToAi(notebook ? `${recipe.name} / ${notebook.name}` : recipe.name);
    const compare = button(actions, `⇄ ${t('workflowCompare')}`, 'anomalous-wf-filter');
    compare.onclick = () => {
        openPopupMenu(compare, [
            ...(notebook ? [{ label: t('compareWithDefault'), run: () => openParamCompare(own, mine, { focus: focusTest(recipe) }) }] : []),
            { label: t('compareWithCanvas'), run: () => openParamCompare(mine, { canvas: true }, { focus: focusTest(recipe) }) },
        ]);
    };
    const more = button(actions, '⋯', 'anomalous-wf-icon-btn');
    more.title = t('notebookMore');
    more.onclick = () => openPopupMenu(more, [
        { label: t('workflowSetCopy'), run: () => editNewSet(ctx, source) },
        ...(notebook ? [
            { label: t('recipeParameterRename'), run: () => renameSet(ctx, notebook) },
            { label: t('recipeParameterDelete'), danger: true, run: () => deleteSet(ctx, notebook) },
        ] : []),
    ]);
    head.append(titles, actions);
    main.append(head, status);
}

/** What preset `notebook` sets unlike the workflow's own values, all of it in words, own value struck. */
function changesLine(main, ctx, notebook) {
    const changes = presetChanges(ctx, notebook);
    if (!changes?.length) return;
    const line = appendText(main, 'p', '', 'anomalous-wfd-changes');
    appendText(line, 'span', t('presetChangesTitle'), 'anomalous-wfd-muted');
    for (const change of changes) paintChange(line, change);
}

/** Draws the set view into `main`. ctx: owner, recipe, parameterState, references, notebook, openModel, rerender. */
export function renderSetView(main, ctx) {
    const { owner, recipe, parameterState, references, notebook } = ctx;
    renderPresetCards(main, ctx, { add: true });
    if (parameterState.editor) {
        renderParameterNotebookEditor(appendText(main, 'div', ''), owner, recipe, parameterState, ctx.rerender);
        return;
    }
    const source = notebook?.data?.workflow ? notebook.data : recipe;
    setHead(main, ctx, notebook, source);
    const notes = notebook?.notes || notebook?.data?.notes;
    if (notes) appendText(main, 'p', notes, 'anomalous-wfd-summary');
    if (notebook) changesLine(main, ctx, notebook);
    const map = renderFlow(ctx, notebook);
    if (map) main.append(map);
    const focusSlot = appendText(main, 'div', '', 'anomalous-wfd-focus-slot');
    drawFocus(focusSlot, ctx, source);
    lookUpPreset(ctx, notebook);
    renderStageParameters(main, ctx, notebook, focusStars(ctx, focusSlot, source));
    foldedSection(main, { title: t('recipeDetailPrompts'), name: 'prompts' }, box => renderPromptSection(box, owner, recipe, source, ctx.rerender));
    if (notebook) return;
    const note = modelsNote(references);
    foldedSection(main, {
        title: `${t('recipeDetailModelComposition')} (${references.length})`,
        name: 'models',
        note,
        open: Boolean(note?.warn),
    }, (box) => {
        renderRecipeModels(appendText(box, 'div', ''), owner, recipe, references, ctx.openModel, ctx.fixModel);
    });
    renderRecipeInfo(main, owner, recipe, shownFlow(ctx, null).flow);
}

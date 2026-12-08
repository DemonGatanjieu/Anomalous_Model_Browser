/** Preset actions, summary and main values; the stage list and the remaining workflow details. */

import { translate } from './locales.js';
import { applyRecipeParametersToCanvas } from './recipe_actions.js';
import { appendText, button, dateText } from './ui_recipe_detail_dom.js';
import { formatRecipeResolution } from './ui_recipe_parameter_utils.js';
import { renderPromptSection } from './ui_recipe_parameters.js';
import { renderParameterNotebookEditor } from './ui_preset_editor.js';
import { renderImageGrid } from './ui_recipe_gallery.js';
import { renderRecipeInfo } from './ui_recipe_info.js';
import { renderRecipeModels } from './ui_recipe_models.js';
import { missingCounts } from './workflow_model_fix.js';
import { deleteSet, editNewSet, renameSet } from './ui_recipe_sets.js';
import { openParamCompare } from './ui_param_compare.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { focusTest } from './recipe_focus.js';
import { drawFocus, focusStars } from './ui_recipe_focus.js';
import { handWorkflowToAi } from './ui_ai_handoff.js';
import { paintModelName } from './ui_model_name_switch.js';
import { linkModel, lookUpPreset } from './ui_preset_models.js';
import { paintFlowSummary, pickedIn, shownFlow } from './ui_recipe_flow.js';
import { renderStageParameters } from './ui_recipe_flow_pick.js';

const t = (key, params) => translate(key, params);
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

function section(parent, title, className = '') {
    const box = document.createElement('section');
    box.className = `anomalous-wfd-section ${className}`.trim();
    const head = document.createElement('div');
    head.className = 'anomalous-wfd-section-head';
    appendText(head, 'h3', title);
    box.appendChild(head);
    parent.appendChild(box);
    return box;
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
    hand.onclick = () => void handWorkflowToAi(ctx.owner, notebook ? `${recipe.name} / ${notebook.name}` : recipe.name);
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
    return { own, mine };
}

/** The compact saved summary. Each field uses the same formatting on both sides of a comparison. */
function mainValues(main, params, own, ctx) {
    const fields = values => [
        ['recipeDetailSteps', values.steps],
        ['recipeDetailCFG', values.cfg],
        ['recipeDetailSampler', values.sampler_name || values.samplers],
        ['recipeDetailScheduler', values.scheduler],
        ['recipeDetailResolution', formatRecipeResolution(values.resolution)],
        ['recipeDetailDenoise', values.denoise],
    ];
    const models = values => {
        const base = values.baseModel || values.baseModels || [];
        const rows = [].concat(base).filter(Boolean).map(file => ({ label: t('recipeDetailBaseModel'), file }));
        for (const lora of Array.isArray(values.loras) ? values.loras : []) {
            const file = typeof lora === 'string' ? lora : lora?.name;
            if (file) rows.push({ label: 'LoRA', file, weight: typeof lora === 'object' ? `${lora.strength_model ?? 1} / ${lora.strength_clip ?? 1}` : '' });
        }
        return rows;
    };
    const box = section(main, t('workflowMainValues'));
    const tiles = appendText(box, 'div', '', 'anomalous-wfd-stats');
    const before = new Map(fields(own || params));
    const shown = value => Array.isArray(value) ? value.join(', ') : String(value ?? '');
    for (const [key, value] of fields(params)) {
        const now = shown(value), old = shown(before.get(key));
        if (!now && !old) continue;
        const tile = appendText(tiles, 'div', '', 'anomalous-wfd-stat');
        appendText(tile, 'span', t(key), 'anomalous-wfd-stat-label');
        appendText(tile, 'strong', now || '—', 'anomalous-wfd-stat-value').title = now;
        if (old !== now) {
            tile.classList.add('is-changed');
            appendText(tile, 's', old || '—', 'anomalous-wfd-flow-was');
        }
    }
    const previous = models(own || params);
    const current = models(params);
    // Match files first, so reordering a LoRA does not turn it into two replacements.
    const pairs = current.map(row => {
        const at = previous.findIndex(old => old.label === row.label && old.file === row.file);
        return { row, old: at < 0 ? null : previous.splice(at, 1)[0] };
    });
    for (const pair of pairs.filter(pair => !pair.old)) {
        const at = previous.findIndex(old => old.label === pair.row.label);
        if (at >= 0) pair.old = previous.splice(at, 1)[0];
    }
    for (const { row, old } of [...pairs, ...previous.map(old => ({ old }))]) {
        const tile = appendText(tiles, 'div', '', 'anomalous-wfd-stat is-model');
        appendText(tile, 'span', (row || old).label, 'anomalous-wfd-stat-label');
        const name = appendText(tile, 'strong', row?.file || '—', 'anomalous-wfd-stat-value');
        if (row) {
            paintModelName(name, row.file);
            linkModel(name, ctx, row.file);
        }
        if (row?.weight) appendText(tile, 'small', row.weight, 'anomalous-wfd-muted');
        if (row?.file !== old?.file || row?.weight !== old?.weight) {
            tile.classList.add('is-changed');
            const was = appendText(tile, 's', '', 'anomalous-wfd-flow-was');
            if (old?.file !== row?.file && old) paintModelName(appendText(was, 'span', old.file), old.file);
            if (old?.weight || !old) appendText(was, 'span', old?.weight || '—');
        }
    }
    if (!tiles.childElementCount) box.remove();
}

/**
 * The pictures made with these values, each ⇄ to compare (with the workflow's own values too, for a set).
 * None yet: no empty box (the tab row's All pictures (0) already says it).
 */
function pictures(main, ctx, sides) {
    const { owner, parameterGallery, notebook } = ctx;
    if (parameterGallery.status === 'ready' && !parameterGallery.images.length) return;
    const count = parameterGallery.status === 'ready' ? ` (${parameterGallery.images.length})` : '';
    const box = section(main, `${t('workflowSetPictures')}${count}`);
    if (parameterGallery.status === 'ready' && parameterGallery.images.length) {
        renderImageGrid(box, owner, parameterGallery.images, {
            compareOthers: notebook ? [{ label: t('compareWithDefault'), side: sides.own }] : [],
            focus: focusTest(ctx.recipe),
        });
        return;
    }
    appendText(box, 'p', t(parameterGallery.status === 'error' ? 'recipeGalleryLoadError' : 'recipeGalleryLoading'), 'anomalous-wfd-muted');
}

/** Draws the set view into `main`. ctx: owner, recipe, parameterState, parameterGallery, references, notebook, openModel, rerender. */
export function renderSetView(main, ctx) {
    const { owner, recipe, parameterState, references, notebook } = ctx;
    main.replaceChildren();
    if (parameterState.editor) {
        renderParameterNotebookEditor(main, owner, recipe, parameterState, ctx.rerender);
        return;
    }
    const source = notebook?.data?.workflow ? notebook.data : recipe;
    const sides = setHead(main, ctx, notebook, source);
    const focusSlot = document.createElement('div');
    focusSlot.className = 'anomalous-wfd-focus-slot';
    const { flow } = shownFlow(ctx, notebook);
    const summary = appendText(main, 'p', '', 'anomalous-wfd-summary');
    if (notebook?.notes || notebook?.data?.notes) summary.textContent = notebook.notes || notebook.data.notes;
    else if (!paintFlowSummary(summary, flow)) summary.remove();
    main.appendChild(focusSlot);
    drawFocus(focusSlot, ctx, source);
    lookUpPreset(ctx, notebook);
    if (!pickedIn(flow, parameterState.flowPick)) mainValues(main, source.params || {}, notebook ? recipe.params || {} : null, ctx);
    renderStageParameters(main, ctx, notebook, focusStars(ctx, focusSlot, source));
    if (!notebook) renderRecipeInfo(main, owner, recipe, flow);
    foldedSection(main, { title: t('recipeDetailPrompts'), name: 'prompts' }, box => renderPromptSection(box, owner, recipe, source, ctx.rerender));
    pictures(main, ctx, sides);
    if (!notebook) {
        const note = modelsNote(references);
        foldedSection(main, {
            title: `${t('recipeDetailModelComposition')} (${references.length})`,
            name: 'models',
            note,
            open: Boolean(note?.warn),
        }, (box) => {
            const list = document.createElement('div');
            box.appendChild(list);
            renderRecipeModels(list, owner, recipe, references, ctx.openModel, ctx.fixModel);
        });
    }
}

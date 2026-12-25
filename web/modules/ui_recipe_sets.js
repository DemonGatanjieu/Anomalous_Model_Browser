/**
 * The presets of a workflow: which are worth listing, and what one does with them (save the canvas as
 * one, a new one to edit, rename, delete). Their cards: ui_preset_cards.js.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { assertRecipeSkeleton } from './recipe_actions.js';
import { captureRecipeDraft } from './recipe_parser.js';
import { cloneJson } from './ui_recipe_parameter_utils.js';
import { nextSetName } from './ui_param_set_keys.js';

const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
}).then(async (response) => {
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || (payload.status && payload.status !== 'success')) throw new Error(payload.message || `HTTP ${response.status}`);
    return payload;
});

/** The saved sets worth listing: those whose values differ from the workflow's own (saving it keeps one equal). */
export function listedSets(recipe, notebooks) {
    const own = recipe?.parameter_signature?.value;
    return (notebooks || []).filter(notebook => !own || notebook?.data?.parameter_signature?.value !== own);
}

/** Saves the canvas's values as a new set of this workflow, when its nodes match; selects it. */
export async function saveCanvasAsSet(ctx) {
    const { owner, recipe, parameterState } = ctx;
    try {
        if (!app.graph?.serialize) throw new Error('recipe_parameter_canvas_unavailable');
        const current = captureRecipeDraft(app.graph);
        assertRecipeSkeleton(recipe.workflow, current.workflow);
        const { filename } = await post('/anomalous/save_parameter', {
            name: nextSetName(recipe, parameterState.notebooks),
            tags: recipe.tags || [],
            notes: recipe.notes || '',
            params: current.metadata,
            workflow: current.workflow,
            recipe_filename: owner.recipeDetailFilename,
        });
        parameterState.selectedFilename = filename || null;
        await parameterState.refresh?.(true);
        ctx.select('set', filename || null);
    } catch (error) {
        console.error('Could not save the canvas as a parameter set:', error);
        await anomalousAlert(error.code === 'recipe_parameter_skeleton_mismatch'
            ? t('recipeParameterSkeletonMismatch')
            : t('recipeParameterReadCurrentError'));
    }
}

/** A new set to edit, from `source`'s values (the workflow's own when none). */
export function editNewSet(ctx, source) {
    const { recipe, parameterState } = ctx;
    const draft = cloneJson({ workflow: (source || recipe).workflow, params: (source || recipe).params || {} });
    if (!draft?.workflow) return;
    parameterState.editor = { draft, name: nextSetName(recipe, parameterState.notebooks) };
    ctx.select('set', parameterState.selectedFilename);
}

export async function renameSet(ctx, notebook) {
    const current = notebook.name || t('recipeParameterUntitled');
    const name = (await anomalousPrompt(t('recipeParameterRenamePrompt'), current))?.trim();
    if (!name || name === current) return;
    try {
        await post('/anomalous/rename_parameter', { filename: notebook.filename, name });
        await ctx.parameterState.refresh?.(true);
    } catch (error) {
        console.error('Could not rename parameter set:', error);
        await anomalousAlert(t('recipeParameterRenameError'));
    }
}

export async function deleteSet(ctx, notebook) {
    const name = notebook.name || t('recipeParameterUntitled');
    if (!await anomalousConfirm(t('recipeParameterDeleteConfirm', { name }))) return;
    const { parameterState } = ctx;
    try {
        await post('/anomalous/delete_parameter', { filename: notebook.filename });
        if (parameterState.selectedFilename === notebook.filename) parameterState.selectedFilename = null;
        parameterState.editor = null;
        await parameterState.refresh?.(true);
        ctx.select('set', parameterState.selectedFilename);
    } catch (error) {
        console.error('Could not delete parameter set:', error);
        await anomalousAlert(t('recipeParameterDeleteError'));
    }
}

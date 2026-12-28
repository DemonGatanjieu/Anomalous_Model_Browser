/**
 * A Workflow Recipe's card on the Workflows page: its cover (a dot when its models are all
 * here, words when some are missing; 功能模块 marks a partial workflow), its name, a line of
 * its steps, sampler, LoRAs and size, and its model. Its foot is the one every saved-asset card has
 * (asset_card_foot.js): Open in new canvas (Append to canvas, for a partial one) and ⋯ (hand to AI,
 * its name and cover, a copy to ComfyUI, export, delete); its cover is changed in its corner (ui_recipe_cover.js); a press
 * anywhere else, or Enter, opens its details, and the card drags onto the canvas. The page lays cards as a grid or a list (styles/28-workflows.css).
 */

import { app } from "../../../scripts/app.js";
import { translate as t } from "./locales.js";
import { anomalousAlert, anomalousConfirm } from "./ui_dialog.js";
import { bindMaterialDrag } from "./material_drag.js";
import { applyRecipeToCanvas, showRecipeDetail } from "./ui_recipe_detail.js";
import { exportRecipePackage } from "./ui_recipe_package.js";
import { appendText } from "./ui_recipe_detail_dom.js";
import { appendRecipeCover, outputImageUrl, previewIsVideo, recipeAssetUrl, safeThumbnail } from "./ui_recipe_media.js";
import { assetCardFoot } from "./asset_card_foot.js";
import { handWorkflowToAi } from "./ui_ai_handoff.js";
import { paintModelName } from "./ui_model_name_switch.js";
import { modelFileStem } from "./model_picker.js";
import { offerToComfy } from "./ui_comfy_workflows.js";
import { coverCorner, ownPictures } from "./ui_recipe_cover.js";


async function runRecipeCardAction(actionButton, action, errorKey) {
    if (!actionButton || actionButton.disabled) return;
    actionButton.disabled = true;
    actionButton.classList.add('is-busy');
    try {
        await action();
    } catch (error) {
        console.error('Workflow Recipe action failed:', error);
        await anomalousAlert(t(errorKey));
    } finally {
        actionButton.disabled = false;
        actionButton.classList.remove('is-busy');
    }
}

function formatRecipeResolution(res) {
    if (!res) return '';
    if (typeof res === 'string' || typeof res === 'number') return String(res);
    if (Array.isArray(res) && res.length >= 2) return `${res[0]}×${res[1]}`;
    if (typeof res === 'object') {
        const w = res.width ?? res.w ?? res.x;
        const h = res.height ?? res.h ?? res.y;
        if (w && h) return `${w}×${h}`;
    }
    return '';
}

/** The line of how a recipe draws: steps, sampler, LoRAs, size. */
/** A saved workflow's settings in a line: steps, sampler, LoRAs, size. */
export function recipeMetaLine(params) {
    if (!params || typeof params !== 'object') return '';
    const loras = Array.isArray(params.loras) ? params.loras : [];
    return [
        params.steps ? t('workflowsSteps', { count: params.steps }) : '',
        params.sampler_name || '',
        loras.length ? `${loras.length} LoRA` : '',
        formatRecipeResolution(params.resolution),
    ].filter(Boolean).join(' · ');
}

export function getRecipeReadiness(recipeData) {
    const refs = recipeData?.params?.model_references;
    if (!Array.isArray(refs) || !refs.length) {
        return { status: 'ready', label: t('recipeStatusReady') };
    }
    let missing = 0;
    let unverified = 0;
    for (const ref of refs) {
        const status = ref?.currentAvailability;
        if (status === 'unavailable' || status === 'missing' || ref?.identity?.status === 'unavailable') {
            missing++;
        } else if (status === 'available' || ref?.localModel) {
            // ready
        } else if (status !== 'available') {
            unverified++;
        }
    }
    if (missing > 0) {
        // With its count, so English says "2 models missing" (the {count|model|models} form needs it).
        return { status: 'missing', label: t('recipeStatusMissing', { count: missing }) };
    }
    if (unverified > 0) {
        return { status: 'warning', label: `${unverified} ${t('recipeStatusUnverified')}` };
    }
    return { status: 'ready', label: t('recipeStatusReady') };
}

/** The models' state on the cover: a dot when all is well, words when something is missing. */
function readinessMark(data) {
    const readiness = getRecipeReadiness(data);
    const label = readiness.label.replace(/^[🟢🟡🔴⏳]\s*/u, '');
    const mark = document.createElement('span');
    mark.className = `anomalous-wf-status is-${readiness.status}`;
    mark.title = `${label} — ${t('recipeReadinessHint')}`;
    if (readiness.status === 'missing') mark.textContent = label;
    else mark.setAttribute('aria-label', label);
    return mark;
}

async function deleteRecipe(owner, recipe) {
    if (!await anomalousConfirm(t('recipeDeleteConfirm'))) return;
    const response = await fetch('/anomalous/delete_recipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: recipe.filename }),
    });
    if (!response.ok) throw new Error('recipe deletion failed');
    await owner.refreshRecipes();
}

/** The card's foot: Open (Append, for a partial one) and ⋯ (hand to AI, its name and cover, a copy to ComfyUI, export, delete). */
function cardFoot(owner, recipe, services, isPartial) {
    const name = recipe?.data?.name || t('recipeUntitled');
    const foot = assetCardFoot({
        label: t(isPartial ? 'recipeAppendCanvas' : 'recipeOpenCanvas'),
        title: t(isPartial ? 'recipeCardPrimaryActionTooltipPartial' : 'recipeCardPrimaryActionTooltipComplete'),
        onUse: open => runRecipeCardAction(open, async () => {
            const graph = app.graph;
            const fullRecipe = await services.fetchRecipeData(recipe.filename);
            if (app.graph !== graph) throw new Error('materialTargetChanged');
            await applyRecipeToCanvas(owner, fullRecipe, recipe.filename);
        }, isPartial ? 'recipeAppendError' : 'recipeOpenError'),
        menu: () => [
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => void handWorkflowToAi(name) },
            { label: t('recipeEdit'), title: t('recipeEditTip'), run: () => runRecipeCardAction(more, () => services.editRecipe(owner, recipe.filename), 'recipeLoadError') },
            ...(isPartial ? [] : [{ label: t('comfyCopy'), title: t('comfyCopyTip'), run: () => runRecipeCardAction(more,
                async () => offerToComfy(owner, name, (await services.fetchRecipeData(recipe.filename)).workflow), 'comfyCopyError') }]),
            { label: t('recipeExport'), title: t('recipeExportTip'), run: () => exportRecipePackage(recipe) },
            { label: t('recipeDelete'), danger: true, run: () => runRecipeCardAction(more, () => deleteRecipe(owner, recipe), 'recipeDeleteError') },
        ],
    });
    const more = foot.querySelector('.anomalous-asset-more');
    return foot;
}

/** The model's line; the parameter set count joins it on the right (ui_param_set_keys.js). */
function modelLine(params) {
    const line = document.createElement('div');
    line.className = 'anomalous-wf-extras';
    const value = params?.baseModel || params?.baseModels;
    const model = modelFileStem(value);
    const name = appendText(line, 'span', model, 'anomalous-wf-model');
    name.title = model;
    paintModelName(name, value); // its AMB name and version when the file is here
    return line;
}

/** A saved workflow's cover: its chosen cover, else its thumbnail or the picture it was saved from. */
export function recipeCoverUrl(recipe) {
    const data = recipe?.data || {};
    const sourceImageUrl = outputImageUrl(data.source_image);
    const savedCover = recipeAssetUrl(recipe?.filename, data.presentation?.cover_asset_id);
    return savedCover || (previewIsVideo(sourceImageUrl) ? sourceImageUrl : safeThumbnail(data.thumbnail) || sourceImageUrl);
}

/**
 * Builds the reusable visual card face of a saved Workflow Recipe (cover thumbnail/video,
 * readiness mark, scope pill, title, meta line and model row) shared by the Workflows page and
 * workflow pickers (`ui_workflow_pick.js`).
 */
export function createRecipeCardFace(recipe, { coverExtra = null, infoExtra = null, dragHint = false } = {}) {
    const data = recipe?.data || {};
    const isPartial = data.workflow_scope === 'partial';
    const card = document.createElement('article');
    card.className = 'anomalous-wf-card';
    card.title = dragHint
        ? `${data.name || t('recipeUntitled')} — ${t('recipeCardDragHint')}`
        : (data.name || t('recipeUntitled'));

    const cover = document.createElement('div');
    cover.className = 'anomalous-wf-cover';
    appendRecipeCover(cover, recipeCoverUrl(recipe), data.name || t('recipeThumbnail'), recipe?.filename || data.name);
    cover.append(readinessMark(data));
    if (isPartial) appendText(cover, 'span', t('recipeScopePill_partial'), 'anomalous-wf-kind');
    if (coverExtra) cover.append(coverExtra);
    card.append(cover);

    const info = document.createElement('div');
    info.className = 'anomalous-wf-info';
    const title = appendText(info, 'h3', data.name || t('recipeUntitled'), 'anomalous-wf-title');
    title.title = data.name || t('recipeUntitled');
    const meta = appendText(info, 'div', recipeMetaLine(data.params), 'anomalous-wf-meta');
    meta.title = meta.textContent;
    const extras = modelLine(data.params);
    if (infoExtra) extras.append(infoExtra);
    info.append(extras);
    card.append(info);
    return { card, cover, info, extras, isPartial };
}

export function createRecipeCard(owner, recipe, services) {
    const data = recipe?.data || {};
    const { card, cover, info, isPartial } = createRecipeCardFace(recipe, { dragHint: true });
    cover.append(coverCorner(owner, { name: data.name || t('recipeUntitled'), own: () => ownPictures({ filename: recipe.filename }), card: () => recipe.filename }));
    info.append(cardFoot(owner, recipe, services, isPartial));
    card.tabIndex = 0;
    card.onkeydown = (event) => {
        if (event.target === card && ['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            card.click();
        }
    };

    card.onclick = () => runRecipeCardAction(card, async () => {
        const bundle = await services.fetchRecipeBundle(recipe.filename);
        await showRecipeDetail(owner, { recipe: bundle.data, filename: recipe.filename, history: bundle.history });
    }, 'recipeLoadError');

    // Dragged onto the canvas, the card opens its workflow like a dropped ComfyUI picture.
    bindMaterialDrag(card, owner, {
        payload: () => ({
            type: 'recipe',
            filename: recipe.filename,
            scope: data.workflow_scope || 'complete',
            dragHint: t('recipeDragHint'),
            dragTargetHint: t('recipeDragTargetCanvas'),
        }),
        accepts: () => false,
        dropOnCanvas: async (event, dragData, graph) => {
            const fullRecipe = await services.fetchRecipeData(dragData.filename);
            if (app.graph !== graph) throw new Error('materialTargetChanged');
            await applyRecipeToCanvas(owner, fullRecipe, dragData.filename);
        },
    });

    return card;
}
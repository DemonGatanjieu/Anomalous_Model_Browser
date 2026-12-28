/**
 * The models a recipe uses, on its overview: each one's preview, name, whether this
 * computer has it under the saved name, its size, note and download page. The missing ones
 * come first and are marked, each with the file found here in its place
 * (workflow_model_fix.js) and the button that puts it in. Also the recipe cover.
 */

import { translate as t } from "./locales.js";
import { formatIdentitySize, normaliseIdentity, recipeReferenceKey, referenceFolderTypes } from "./recipe_identity.js";
import { usableSourceUrl } from "./model_source_data.js";
import { anomalousAlert, anomalousPrompt } from "./ui_dialog.js";
import { appendText, button } from "./ui_recipe_detail_dom.js";
import { outputImageUrl } from "./ui_recipe_gallery.js";
import { updateRecipeMetadata } from "./ui_recipe_metadata.js";
import { paintModelName } from "./ui_model_name_switch.js";
import { previewIsVideo } from "./ui_recipe_media.js";

export function modelDisplayName(value) {
    const path = String(value || '').replace(/\\/g, '/');
    const filename = path.split('/').pop() || t('recipeDetailUnavailable');
    return filename.replace(/\.(?:safetensors|ckpt|pt|pth|bin|sft|gguf)$/i, '');
}

export function appendRecipeCover(parent, owner, recipe) {
    const sourceUrl = outputImageUrl(recipe?.source_image);
    const savedCover = recipeAssetUrl(owner, recipe?.presentation?.cover_asset_id);
    const url = savedCover || (previewIsVideo(sourceUrl) ? sourceUrl : recipe?.thumbnail || sourceUrl);
    if (!url) return false;
    if (previewIsVideo(url)) {
        const video = document.createElement('video');
        video.src = url;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.onpointerenter = () => video.play().catch(() => {});
        video.onpointerleave = () => {
            video.pause();
            video.currentTime = 0;
        };
        parent.appendChild(video);
    } else {
        const image = document.createElement('img');
        image.src = url;
        image.alt = recipe.name || t('recipeThumbnail');
        image.loading = 'lazy';
        parent.appendChild(image);
    }
    return true;
}

function recipeAssetUrl(owner, assetId) {
    if (!owner?.recipeDetailFilename || !assetId) return '';
    return `/anomalous/recipe_asset?filename=${encodeURIComponent(owner.recipeDetailFilename)}&asset=${encodeURIComponent(assetId)}`;
}

function appendModelPreview(parent, owner, reference, onActivate = null) {
    const preview = document.createElement('div');
    preview.className = 'anomalous-recipe-model-preview';
    if (onActivate) {
        preview.classList.add('is-clickable');
        preview.title = t('recipeOpenLocalModel');
        preview.onclick = onActivate;
    }
    const snapshotUrl = recipeAssetUrl(owner, reference?.preview?.snapshot_asset_id);
    const url = snapshotUrl || reference?.currentPreviewUrl;
    if (!url) {
        preview.classList.add('empty');
        appendText(preview, 'span', String(reference?.category || t('recipeDetailModel')).slice(0, 3).toUpperCase());
        parent.appendChild(preview);
        return;
    }
    if (previewIsVideo(url)) {
        const video = document.createElement('video');
        video.src = url;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.onpointerenter = () => video.play().catch(() => {});
        video.onpointerleave = () => video.pause();
        preview.appendChild(video);
    } else {
        const image = document.createElement('img');
        image.src = url;
        image.alt = modelDisplayName(reference.saved_value);
        image.loading = 'lazy';
        preview.appendChild(image);
    }
    parent.appendChild(preview);
}

const ASKED_AT_ONCE = 16; // the route answers this many context requests at a time

/** Looks each model up here by its saved name in its folders (every folder when they are not known); what is not found is missing. */
export async function loadCurrentPreviews(owner, references) {
    const contextRequests = references
        .filter((reference) => typeof reference?.saved_value === 'string' && reference.saved_value)
        .map((reference) => ({
            key: recipeReferenceKey(reference),
            path: reference.saved_value,
            folder_types: referenceFolderTypes(reference) || undefined,
            exact_only: true,
        }));
    if (!contextRequests.length) return;

    const models = {};
    for (let at = 0; at < contextRequests.length; at += ASKED_AT_ONCE) {
        const response = await fetch('/anomalous/resolve_paths_to_previews', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths: [], exact_only: true, context_requests: contextRequests.slice(at, at + ASKED_AT_ONCE) }),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error('recipe preview request failed');
        Object.assign(models, payload.context_models || {});
    }
    for (const reference of references) {
        const model = models[recipeReferenceKey(reference)];
        reference.currentAvailability = model ? 'available' : 'missing';
        reference.localModel = model || null;
        reference.currentPreviewUrl = model?.preview_url || '';
    }
}

export function openLocalModel(owner, model) {
    if (!model || typeof owner?.showDetail !== 'function') return false;
    owner.historyStack = [];
    owner.currentType = model.type || owner.currentType;
    owner.currentPathIdx = model.path_idx ?? model.path_index ?? 0;
    owner.currentSubfolder = model.subfolder || '/';
    owner.currentDetailModel = model;
    // The recipe workspace is a child overlay of the main browser modal. Closing
    // the browser here also hides the detail panel we are navigating to.
    owner.modal?.classList.add('visible');
    for (const panel of [
        owner.grid,
        owner.galleryPanel,
        owner.doctorPanel,
        owner.assistantPanel,
        owner.paramPanel,
        owner.nbPanel,
    ]) {
        if (panel) panel.style.display = 'none';
    }
    owner.showDetail(model);
    return true;
}

function sameStoredModelReference(candidate, reference) {
    return String(candidate?.node_id ?? '') === String(reference?.node_id ?? '')
        && Number(candidate?.widget_index) === Number(reference?.widget_index)
        && String(candidate?.category || '') === String(reference?.category || '')
        && candidate?.saved_value === reference?.saved_value;
}

async function updateRecipeModelNote(owner, recipe, reference, note) {
    const params = JSON.parse(JSON.stringify(recipe.params || {}));
    if (!Array.isArray(params.model_references)) params.model_references = [];
    let stored = params.model_references.find((candidate) => sameStoredModelReference(candidate, reference));
    if (!stored) {
        stored = {
            node_id: reference.node_id,
            node_type: reference.node_type,
            node_title: reference.node_title,
            widget_index: reference.widget_index,
            widget_name: reference.widget_name,
            saved_value: reference.saved_value,
            category: reference.category,
            base_model: reference.base_model,
            identity: normaliseIdentity(reference.identity),
        };
        params.model_references.push(stored);
    }
    const cleanNote = String(note || '').trim();
    if (cleanNote) stored.user_note = cleanNote;
    else delete stored.user_note;
    await updateRecipeMetadata(owner, recipe, { params });
    recipe.params = params;
    reference.user_note = cleanNote;
}

const isBaseReference = (reference) => ['checkpoint', 'unet'].includes(String(reference?.category || '').toLowerCase());

/** The name a workflow's model goes by where this computer has no name of its own for it. */
export const savedModelName = reference => reference.origin?.model_name || modelDisplayName(reference.saved_value);

/** Under a missing model: the file found here in its place and why, if any, and the button to put it in (the very same file, at once) or to choose one. */
function appendFix(details, reference, fixModel) {
    const { candidate } = reference;
    const same = candidate?.via === 'hash';
    const line = document.createElement('div');
    line.className = 'anomalous-recipe-model-fix';
    appendText(line, 'span', t(candidate ? 'mfixFound' : 'recipeDetailMissing'));
    if (candidate) {
        paintModelName(appendText(line, 'strong', modelDisplayName(candidate.to)), candidate.to);
        appendText(line, 'span', t(`mfixVia_${candidate.via}`), `anomalous-mfix-via is-${candidate.via}`);
    }
    const fix = button(line, t(same ? 'recipeModelUseFound' : 'valueModelChange'), 'anomalous-wf-filter');
    fix.title = t('mfixOpenHint');
    fix.onclick = async () => {
        if (!same) return fixModel(reference);
        fix.disabled = true;
        try {
            await fixModel(reference, true);
        } catch (error) {
            console.error('Could not put the found model into the workflow:', error);
            fix.disabled = false;
            await anomalousAlert(t('mfixFailed', { message: error.message }));
        }
    };
    details.appendChild(line);
}

/** A model's row; a missing one opens what was saved and how to fix it (`fixModel`, ui_model_fix_panel.js). */
function modelRow(owner, recipe, reference, { openModel, fixModel }, rerender) {
    const local = Boolean(reference.localModel);
    const fixes = !local && reference.currentAvailability === 'missing';
    const card = document.createElement('article');
    card.className = `anomalous-recipe-model-reference ${local ? 'is-local' : 'is-unresolved'}${fixes ? ' is-fixable' : ''}`;
    const body = document.createElement('div');
    body.className = 'anomalous-recipe-model-reference-body';
    const open = local ? () => openModel(reference) : fixes ? () => fixModel(reference) : null;
    appendModelPreview(body, owner, reference, open);
    if (fixes) body.firstChild.title = t('mfixOpenHint');

    const details = document.createElement('div');
    details.className = 'anomalous-recipe-model-reference-details';
    const top = document.createElement('div');
    top.className = 'anomalous-recipe-model-reference-top';
    if (fixes) appendText(top, 'span', t('recipeModelLacks'), 'anomalous-recipe-model-lacks');
    const name = savedModelName(reference);
    // A model here goes by its AMB name and version (model_names.js), like everywhere else.
    if (local) paintModelName(button(top, name, 'anomalous-recipe-model-name is-resolved'), reference.saved_value).onclick = open;
    else if (fixes) Object.assign(button(top, name, 'anomalous-recipe-model-name is-unresolved is-fixable'), { onclick: open, title: t('mfixOpenHint') });
    else appendText(top, 'strong', name, 'anomalous-recipe-model-name is-unresolved');
    appendText(top, 'span', reference.node_title || reference.node_type || t('recipeDetailModel'), 'anomalous-recipe-detail-muted');
    details.appendChild(top);
    appendText(details, 'small', reference.saved_value || '', 'anomalous-recipe-model-subtitle').title = reference.saved_value || '';
    if (fixes) appendFix(details, reference, fixModel);

    const meta = document.createElement('div');
    meta.className = 'anomalous-recipe-model-reference-meta';
    if (!fixes) appendText(meta, 'span', t(reference.currentAvailability === 'available' ? 'recipeDetailAvailable' : 'recipeDetailAvailabilityNotChecked'));
    const size = formatIdentitySize(normaliseIdentity(reference.identity).size);
    if (size) appendText(meta, 'span', size);
    const url = usableSourceUrl(reference.origin?.model_url);
    if (url) {
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.className = 'anomalous-recipe-civitai-btn';
        link.textContent = t('recipeModelDownloadPage');
        meta.appendChild(link);
    }
    // A note only when there is one; else a small "+ Note", not a button and a "no note" line on every model.
    if (reference.user_note) appendText(meta, 'small', reference.user_note, 'anomalous-recipe-model-note anomalous-recipe-detail-muted').title = reference.user_note;
    const noteButton = button(meta, t(reference.user_note ? 'recipeModelNoteEdit' : 'recipeModelNoteAdd'), 'anomalous-recipe-model-note-btn');
    noteButton.onclick = async () => {
        const note = await anomalousPrompt(t('recipeModelNotePrompt'), reference.user_note || '', t('recipeModelNoteTitle'),
            { multiline: true, maxLength: 1000, rows: 6 });
        if (note === null) return;
        noteButton.disabled = true;
        try {
            await updateRecipeModelNote(owner, recipe, reference, note);
            rerender();
        } catch (error) {
            console.error('Could not update recipe model note:', error);
            noteButton.disabled = false;
            await anomalousAlert(t('recipeModelNoteError'));
        }
    };
    details.appendChild(meta);
    body.appendChild(details);
    card.appendChild(body);
    return card;
}

/** The model list, the missing first, then base models; `openModel(reference)` opens a model this computer has, `fixModel(reference)` a missing one's fix, with true after it puts the found one in at once. */
export function renderRecipeModels(container, owner, recipe, references, openModel, fixModel) {
    container.replaceChildren();
    if (!references.length) {
        appendText(container, 'p', t('recipeDetailNoModelReferences'), 'anomalous-recipe-detail-muted');
        return;
    }
    const rerender = () => renderRecipeModels(container, owner, recipe, references, openModel, fixModel);
    const list = document.createElement('div');
    list.className = 'anomalous-recipe-model-reference-list';
    const place = reference => (reference.currentAvailability === 'missing' ? 0 : isBaseReference(reference) ? 1 : 2);
    const ordered = [...references].sort((a, b) => place(a) - place(b));
    for (const reference of ordered) list.appendChild(modelRow(owner, recipe, reference, { openModel, fixModel }, rerender));
    container.appendChild(list);
}

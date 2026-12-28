/**
 * Saving the canvas as a workflow, in the window of its card (ui_recipe_dialogs.js): the cover is the canvas, a recent
 * picture or none, picked under it. Resolves the details, or null.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { appendText } from './ui_recipe_detail_dom.js';
import { outputImageUrl, safeThumbnail } from './ui_recipe_media.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { cardWindow, formatRecipeText } from './ui_recipe_dialogs.js';

const RECENT_PICTURES = 9;

/** The canvas's workflow name when ComfyUI has saved it under one. */
function canvasWorkflowName() {
    const workflow = app.extensionManager?.workflow?.activeWorkflow;
    if (!workflow || workflow.isTemporary) return '';
    return String(workflow.filename || '').trim();
}

/** The models without a saved fingerprint, and whether to work them out while saving. */
function verificationBox(parent, missing) {
    if (!missing.length) return null;
    const box = appendText(parent, 'div', '', 'anomalous-wfs-verify');
    appendText(box, 'strong', formatRecipeText('recipeVerificationMissing', { count: missing.length }));
    appendText(box, 'small', missing.map((reference) => reference.saved_value).join(t('listSeparator')), 'anomalous-wfs-hint');
    const choice = appendText(box, 'label', '', 'anomalous-wfs-check');
    const input = document.createElement('input');
    input.type = 'checkbox';
    choice.append(input, document.createTextNode(t('recipeVerifyOnSave')));
    appendText(box, 'small', t('recipeVerifyOnSaveHint'), 'anomalous-wfs-hint');
    return input;
}

/**
 * The cover side: the chosen cover large, the choices under it. `selection` holds the choice
 * ({ thumbnail, sourceImage }); recent pictures load after the dialog shows.
 */
function coverSide(parent, selection, canvasThumbnail) {
    const side = appendText(parent, 'div', '', 'anomalous-wfs-cover-side');
    const preview = appendText(side, 'div', '', 'anomalous-wfs-cover');
    const image = document.createElement('img');
    image.alt = t('recipeThumbnail');
    const empty = appendText(preview, 'span', t('recipeNoImage'), 'anomalous-wfs-cover-empty');
    preview.prepend(image);
    appendText(side, 'span', t('recipeBindImage'), 'anomalous-wfs-label');
    const choices = appendText(side, 'div', '', 'anomalous-wfs-choices');
    const status = appendText(side, 'small', t('recipeLoadingRecentImages'), 'anomalous-wfs-hint');

    const show = (url) => {
        image.hidden = !url;
        empty.hidden = Boolean(url);
        if (url) image.src = url;
        else image.removeAttribute('src');
    };
    const choice = (title, url, pick, selected = false) => {
        const tile = appendText(choices, 'button', '', `anomalous-wfs-choice${selected ? ' is-selected' : ''}`);
        tile.type = 'button';
        tile.title = title;
        tile.setAttribute('aria-label', title);
        if (url) {
            const thumb = document.createElement('img');
            thumb.loading = 'lazy';
            thumb.alt = '';
            thumb.src = url;
            tile.appendChild(thumb);
        } else {
            appendText(tile, 'span', '∅');
        }
        tile.onclick = () => {
            choices.querySelectorAll('.is-selected').forEach((other) => other.classList.remove('is-selected'));
            tile.classList.add('is-selected');
            pick();
        };
        return tile;
    };

    const canvasUrl = safeThumbnail(canvasThumbnail);
    choice(t('recipeNoImage'), '', () => {
        Object.assign(selection, { sourceImage: null, thumbnail: null });
        show('');
    }, !canvasUrl);
    if (canvasUrl) {
        choice(t('recipeCanvasPreview'), canvasUrl, () => {
            Object.assign(selection, { sourceImage: null, thumbnail: canvasUrl });
            show(canvasUrl);
        }, true);
    }
    show(canvasUrl);

    fetch(`/anomalous/gallery_images?page=1&limit=${RECENT_PICTURES}`)
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('image list failed')))
        .then((payload) => {
            status.textContent = '';
            for (const picture of payload.images || []) {
                const source = { filename: picture.filename, subfolder: picture.subfolder || '', type: 'output' };
                if (!outputImageUrl(source)) continue;
                const thumb = outputThumbnailUrl(source);
                choice(picture.filename, thumb, () => {
                    Object.assign(selection, { sourceImage: source, thumbnail: null });
                    show(thumb);
                });
            }
        })
        .catch((error) => {
            console.warn('Could not load recent recipe images:', error);
            status.textContent = t('recipeRecentImagesUnavailable');
        });
}

export async function showRecipeSaveDialog(owner, { canvasThumbnail, workflowScope, modelAudit }) {
    const selection = { thumbnail: safeThumbnail(canvasThumbnail), sourceImage: null };
    let verify = null;
    const details = await cardWindow(owner, {
        title: t('recipeSaveTitle'),
        hint: t(workflowScope === 'partial' ? 'recipeScopePartialSaveHint' : 'recipeScopeCompleteSaveHint'),
        ok: t('recipeSave'),
        values: { name: canvasWorkflowName() || t('recipeDefaultName') },
        cover: body => coverSide(body, selection, canvasThumbnail),
        more: (fields) => { verify = verificationBox(fields, modelAudit?.verifiableMissing || []); },
    });
    return details && {
        ...details, ...selection,
        saveModelPreviewSnapshots: true, // what makes the cover portable in an export
        verifyModelIdentities: Boolean(verify?.checked),
    };
}

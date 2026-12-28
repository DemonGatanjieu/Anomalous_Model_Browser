/**
 * A workflow's pictures: one output image as a card (a thumbnail; the picture opens the image
 * workbench, large with its parameters; ⇄ the parameter comparison), used beside its details for the
 * values shown (ui_recipe_side.js) too, and the "all pictures" view of a workflow's details. Any of them can be
 * made the workflow's cover.
 */

import { translate as t } from './locales.js';
import { showImageWorkbench } from './ui_gallery_detail.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { isComparePicked, pressCompare } from './ui_param_compare.js';
import { focusTest } from './recipe_focus.js';
import { post } from './http_json.js';
import { anomalousAlert } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { cardFile } from './ui_recipe_metadata.js';

export function outputImageUrl(image) {
    if (!image || image.type !== 'output' || typeof image.filename !== 'string') return '';
    const query = new URLSearchParams({ filename: image.filename, type: 'output' });
    if (image.subfolder) query.set('subfolder', image.subfolder);
    return `/view?${query.toString()}`;
}

export function outputThumbnailUrl(image) {
    const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '' });
    return `/anomalous/output_thumbnail?${query.toString()}`;
}

export function galleryWorkbenchItems(images) {
    return (images || []).map(sourceImage => ({
        filename: sourceImage.filename,
        subfolder: sourceImage.subfolder || '',
        url: outputImageUrl(sourceImage),
        sourceImage,
    })).filter(item => item.url);
}

export function openGalleryImageDetail(owner, images, sourceImage, url) {
    const items = galleryWorkbenchItems(images);
    const currentIndex = items.findIndex(item =>
        item.filename === sourceImage?.filename && (item.subfolder || '') === (sourceImage?.subfolder || '')
    );
    void showImageWorkbench(owner, sourceImage, url, {
        items,
        currentIndex: currentIndex >= 0 ? currentIndex : 0,
    });
}

const samePicture = (a, b) => a?.filename === b?.filename && (a?.subfolder || '') === (b?.subfolder || '');

/** Makes `image` the cover of `recipe`, the workflow the open details show. */
async function setCover(owner, recipe, { filename, subfolder = '' }, press) {
    press.disabled = true;
    const fresh = !owner.recipeDetailFilename; // its card is made with it
    try {
        const source_image = { type: 'output', filename, subfolder };
        const { cover } = await post('/anomalous/set_recipe_gallery_cover', { filename: await cardFile(owner), source_image });
        Object.assign(recipe, { source_image, thumbnail: null, presentation: { ...recipe.presentation, cover_asset_id: cover.asset_id } });
        press.remove();
        void owner.refreshRecipes?.();
        showWorkbenchToast(t('recipeCoverSet') + (fresh ? ` · ${t('comfyCardKept')}` : ''));
    } catch (error) {
        console.error('Could not set the cover:', error);
        press.disabled = false;
        await anomalousAlert(t('recipeUpdateError'));
    }
}

/**
 * One picture: a press opens it large among `images` with its parameters, ⇄ compares it. `host` takes the
 * ⇄ bar, `compareOthers`: more sides it offers ([{ label, side }], the workflow's own values for one),
 * `focus`: the workflow's focus values, listed first; `large`: the picture itself instead of its thumbnail;
 * `recipe`: the workflow it can be made the cover of.
 */
export function pictureCard(owner, images, sourceImage, { recipe, host, compareOthers = [], focus = null, large = false }) {
    const url = outputImageUrl(sourceImage);
    const card = document.createElement('article');
    card.className = 'anomalous-wfd-image';
    if (isComparePicked(owner, sourceImage)) card.classList.add('is-compare-picked');
    const open = button(card, '', 'anomalous-wfd-image-open');
    open.title = t('galleryOpenPicture');
    open.setAttribute('aria-label', t('galleryOpenPicture'));
    open.onclick = () => openGalleryImageDetail(owner, images, sourceImage, url);
    const image = document.createElement('img');
    image.src = large ? url : outputThumbnailUrl(sourceImage);
    image.alt = '';
    if (!large) image.loading = 'lazy';
    open.append(image);
    const compare = button(card, '⇄', 'anomalous-wfd-image-btn is-compare');
    compare.title = t('compareCardTitle');
    compare.onclick = (event) => {
        event.stopPropagation();
        pressCompare(owner, sourceImage, card, { host, others: compareOthers, focus });
    };
    if (!samePicture(recipe.source_image, sourceImage)) {
        const cover = button(card, t('gallerySetCover'), 'anomalous-wfd-image-btn is-cover');
        cover.onclick = () => void setCover(owner, recipe, sourceImage, cover);
    }
    return card;
}

/** Every picture made with this workflow's nodes, whatever the values (the details' 全部出图). */
export function renderRecipeGallery(content, owner, recipe, gallery, refresh) {
    const section = document.createElement('section');
    section.className = 'anomalous-wfd-section';
    const heading = document.createElement('div');
    heading.className = 'anomalous-wfd-section-head';
    appendText(heading, 'h3', t('recipeGallery'));
    const refreshButton = button(heading, '↻', 'anomalous-wf-icon-btn');
    refreshButton.title = t('recipeGalleryRefresh');
    refreshButton.onclick = () => { void refresh(true); };
    section.appendChild(heading);
    const note = status => appendText(section, 'p', t(status), 'anomalous-wfd-muted');
    if (gallery.status === 'loading') note('recipeGalleryLoading');
    else if (gallery.status === 'error') note('recipeGalleryLoadError');
    else if (!gallery.images.length) note('recipeGalleryEmpty');
    else {
        appendText(section, 'p', t('recipeGalleryScanHint', { count: gallery.scanned || 0 }), 'anomalous-wfd-muted');
        const grid = appendText(section, 'div', '', 'anomalous-wfd-images');
        const options = {
            recipe, host: section, focus: focusTest(recipe),
            compareOthers: [{ label: t('compareWithDefault'), side: { workflow: recipe.workflow, label: t('workflowOwnValues') } }],
        };
        for (const image of gallery.images) if (outputImageUrl(image)) grid.append(pictureCard(owner, gallery.images, image, options));
    }
    content.appendChild(section);
}
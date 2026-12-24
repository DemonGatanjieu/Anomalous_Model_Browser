/**
 * The pictures an AI task made, in the co-pilot's panels and lists, with the gallery's own tools. A press opens
 * the gallery's image workbench on it with the pictures shown with it (openPictures: the arrows go through them,
 * each with its parameters); on each picture, shown when the pointer is over it, the comparison with the canvas
 * and the Keep menu.
 */
import { translate as t } from './locales.js';
import { isVideo, outputPicture, outputUrl, picturePreview, pictureShown, uniquePictures } from './ai_task_view.js';
import { openParamCompare } from './ui_param_compare.js';
import { showImageWorkbench } from './ui_gallery_detail.js';
import { openKeepMenu } from './ui_keep_menu.js';
import { galleryWorkbenchItems } from './ui_recipe_gallery.js';
import { icon } from './ui_ai_icons.js';
import { el, namedButton as button } from './ui_dom.js';

/**
 * `image` in the gallery's image workbench, the arrows going through the output pictures of `images` (those
 * shown with it) with their parameters; a video, or a picture outside the output folder, in the plain viewer.
 */
export function openPictures(owner, images, image) {
    const source = outputPicture(image);
    if (!source) return owner?.showGalleryViewer?.(outputUrl(image), isVideo(image));
    const same = picture => picture.filename === source.filename && picture.subfolder === source.subfolder;
    const shown = uniquePictures(images).map(outputPicture).filter(Boolean);
    const items = galleryWorkbenchItems(shown.some(same) ? shown : [source, ...shown]);
    void showImageWorkbench(owner, source, outputUrl(image), { items, currentIndex: items.findIndex(same) });
}

/**
 * The tools over a picture: `holder` is the element around its picture (made position: relative by the
 * class). Videos and files outside the output folder get none.
 */
export function decoratePicture(holder, image, owner) {
    const source = outputPicture(image);
    if (!source) return holder;
    holder.classList.add('anomalous-ai-pic');
    const tools = el('div', 'anomalous-ai-pic-tools');
    const keep = button('anomalous-ai-pic-tool', '☆', event => { void openKeepMenu(owner, event.currentTarget, source); }, t('aiKeepImage'));
    keep.disabled = !owner;
    tools.append(button('anomalous-ai-pic-tool', '⇄', () => openParamCompare({ image: source }, { canvas: true }), t('compareWithCanvas')), keep);
    holder.append(tools);
    return holder;
}

/**
 * Output picture `image` in `img`: its 512 px thumbnail first (quick to load and to draw, so a task
 * opens without waiting for its pictures), then the file itself (a smaller copy of a very large one)
 * if the picture shows larger than the thumbnail can be sharp. Other pictures (not in the output folder) as they are.
 */
export function showPicture(img, image) {
    const thumbnail = picturePreview(image);
    const full = pictureShown(image);
    img.decoding = 'async';
    if (thumbnail !== full) {
        img.addEventListener('load', () => {
            if (img.clientWidth * (window.devicePixelRatio || 1) > img.naturalWidth * 1.1) img.src = full; // the thumbnail stays until it is in
        }, { once: true });
    }
    img.src = thumbnail;
}

/** A picture that is no longer in the output folder (deleted or moved): said so, nothing to open. */
export function gonePicture(image) {
    const box = el('div', 'anomalous-ai-gone');
    box.title = t('aiPictureGoneHint', { name: [image.subfolder, image.filename].filter(Boolean).join('/') });
    box.append(icon('image', 22), el('span', 'anomalous-ai-gone-words', t('aiPictureGone')));
    return box;
}

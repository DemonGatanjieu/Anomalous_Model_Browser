/**
 * One output's card in the gallery: the picture (opens the image workbench, large with its
 * parameters and the arrows through the page; or becomes a model's cover while one is being
 * chosen; drags onto the canvas), the star (ui_keep_menu.js: keep it as a workflow, a combo or its prompts;
 * filled once kept as anything), ⇄ (compare its parameters with another image's or the
 * canvas, ui_param_compare.js), Delete (to the Recycle Bin, after a confirmation) and the
 * right-click menu (gallery_card_menu.js: insert as a Load Image node, parameters). A video's
 * card shows its first frame with a ▶ badge, plays muted in place (previewInPlace) and with
 * sound in the viewer; it has no star, ⇄ or menu (those read a picture). The cards
 * of other pictures than the gallery page's say so with `pictures` (a save's, ui_saves_pictures.js).
 */

import { translate as t } from './locales_gallery.js';
import { markRequest } from './media_visibility.js';
import { reloadMarks } from './ui_visibility.js';
import { text } from './ui_dom.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { showImageWorkbench } from './ui_gallery_detail.js';
import { openKeepMenu } from './ui_keep_menu.js';
import { keptKey } from './image_keep.js';
import { isComparePicked, pressCompare } from './ui_param_compare.js';
import { GALLERY_MENU_ICONS, openGalleryCardMenu } from './gallery_card_menu.js';
import { openActionMenu } from './action_menu.js';
import { veilSegment } from './ui_veil_menu.js';
import { outputId } from './media_veils.js';
import { isGalleryVideo } from './gallery_filter.js';
import { editMarks } from './ui_gallery_marks.js';
import { floatRow, openFloat } from './ui_float_pop.js';
import { formatSize } from './file_size.js';
import { refreshModelDetail } from './model_location.js';
import { outputThumbnail } from './ui_kept_toast.js';

const PLAY_ICON = '<svg viewBox="0 0 24 24" width="10" height="10" fill="currentColor" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
// From these the card says "very large" (as gallery_routes.py's PREVIEW_PIXELS, PREVIEW_BYTES).
const HUGE_PIXELS = 36_000_000;
const HUGE_BYTES = 64 * 1024 * 1024;
const DELETE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>';

function button(className, title, onClick) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.title = title;
    node.onclick = (event) => {
        event.stopPropagation();
        onClick(event);
    };
    return node;
}

const sameItem = (item, image) => item.filename === image.filename && item.subfolder === image.subfolder;

/** The gallery is itself again: its cards open their picture. */
export function leaveCoverChoosing(owner) {
    owner.gallerySelectModel = null;
    owner.galleryPanel.classList.remove('is-cover-selecting');
    owner.galleryPanel.querySelector('.anomalous-cover-choosing')?.remove();
}

/** Uses the image as the cover of the model being given one (the gallery's cover mode). */
async function useAsCover(owner, image) {
    const model = owner.gallerySelectModel;
    try {
        const response = await fetch('/anomalous/set_custom_cover', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                type: model.type,
                path_idx: model.path_idx,
                subfolder: model.subfolder,
                filename: model.filename,
                source_image: image.subfolder ? `${image.subfolder}/${image.filename}` : image.filename,
            }),
        });
        const data = await response.json();
        if (data.status !== 'success') throw new Error(data.message || 'cover not set');
    } catch (error) {
        await anomalousAlert(t('galleryErrorPrefix') + error.message);
        return;
    }
    if (owner.gallerySelectModel !== model) return;
    leaveCoverChoosing(owner);
    owner.galleryPanel.style.display = 'none';
    if (owner.currentDetailModel) owner.detailPanel.style.display = 'flex';
    else owner.grid.style.display = 'grid';
    await refreshModelDetail(owner, model);
}

/** The gallery page's pictures: what its cards step through and drop a deleted one from, and where ⇄'s bar goes. */
function galleryPagePictures(owner) {
    // The workbench steps through pictures only (it reads their parameters).
    const items = () => (owner.galleryImagesList || []).filter(item => !isGalleryVideo(item));
    return {
        items,
        loadMore: async () => {
            if (owner.galleryHasMore && !owner.galleryLoading) await owner.loadGalleryImages(owner.galleryCurrentPage + 1);
            return items();
        },
        remove: (image) => {
            owner.galleryImagesList = (owner.galleryImagesList || []).filter(item => !sameItem(item, image));
        },
        compareHost: owner.galleryPanel,
    };
}

export function galleryCardReturn(trigger) {
    const grid = trigger.closest('.anomalous-gallery-grid');
    const url = trigger.dataset.ambOutputUrl;
    const offset = grid && trigger.closest('.anomalous-gallery-card').offsetTop - grid.scrollTop;
    return () => {
        const target = trigger.isConnected ? trigger : grid?.querySelector(`[data-amb-output-url="${CSS.escape(url)}"]`);
        if (!target?.getClientRects().length) return;
        if (grid) grid.scrollTop = target.closest('.anomalous-gallery-card').offsetTop - offset;
        target.focus({ preventScroll: true });
    };
}

function openWorkbench(owner, image, url, pictures, trigger) {
    const list = pictures.items();
    const index = list.findIndex(item => sameItem(item, image));
    void showImageWorkbench(owner, image, url, {
        returnFocus: galleryCardReturn(trigger),
        items: list,
        currentIndex: Math.max(0, index),
        loadMore: pictures.loadMore,
    });
}

async function deleteImage(owner, image, card, pictures) {
    if (!await anomalousConfirm(t('galleryDeleteConfirmHint'), t('galleryDeleteConfirm'), { okLabel: t('galleryDelete') })) return;
    try {
        const response = await fetch('/anomalous/delete_gallery_image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: image.filename, subfolder: image.subfolder }),
        });
        const data = await response.json();
        if (data.status !== 'success') throw new Error(data.message);
        card.remove();
        pictures.remove(image);
    } catch (error) {
        await anomalousAlert(t('galleryDeleteFailed') + (error?.message || ''));
    }
}

/**
 * A video card plays its video muted where it is: while the pointer is on it, or while it is in
 * view when Settings → Video covers says always play (as model covers do). The <video> exists
 * only while it plays, so a page of videos decodes nothing at rest.
 */
function previewInPlace(owner, card, url) {
    let video = null;
    const start = () => {
        const mask = card.querySelector('img')?.dataset.ambMask;
        if (mask && mask !== 'show') return;
        if (video) return;
        video = Object.assign(document.createElement('video'), {
            className: 'anomalous-gallery-card-video', src: url, muted: true, loop: true, playsInline: true,
        });
        card.querySelector('img').after(video);
        video.play().catch(() => {});
    };
    const stop = () => {
        if (!video) return;
        video.pause();
        video.removeAttribute('src');
        video.load(); // lets the decoder go
        video.remove();
        video = null;
    };
    if (owner.energySaving) {
        card.addEventListener('mouseenter', start);
        card.addEventListener('mouseleave', stop);
        return;
    }
    // Leaving the gallery hides the cards, and hidden or removed cards stop too.
    owner.galleryVideoObserver ??= new IntersectionObserver((entries) => {
        for (const entry of entries) entry.target.anomalousPreview?.[entry.isIntersecting ? 'start' : 'stop']();
    }, { rootMargin: '100px' });
    card.anomalousPreview = { start, stop };
    owner.galleryVideoObserver.observe(card);
}

/** The star: ☆, or ★ once the image is kept as anything. */
function keepButton(owner, image) {
    const star = button('anomalous-gallery-keep', t('galleryKeep'), () => openKeepMenu(owner, star, image, {
        onKept: (kept) => {
            mark(kept);
            if (star.classList.contains('is-kept')) {
                star.classList.remove('is-popped');
                void star.offsetWidth; // restarts the bounce on a second keep
                star.classList.add('is-popped');
            }
            // Cards drawn later (another page) read the same list.
            owner.galleryKept?.then(map => map.set(keptKey(image), { ...kept })).catch(() => {});
        },
    }));
    const mark = (kept) => {
        const done = Boolean(kept?.recipe || kept?.combo || kept?.prompt);
        star.textContent = done ? '★' : '☆';
        star.classList.toggle('is-kept', done);
        const kinds = ['recipe', 'combo', 'prompt'].filter(kind => kept?.[kind]).map(kind => t(`keepNoun_${kind}`));
        star.title = done ? t('galleryKeptAs', { list: kinds.join(t('listJoin')) }) : t('galleryKeep');
    };
    star.addEventListener('animationend', () => star.classList.remove('is-popped'));
    mark(null);
    owner.galleryKept?.then(map => mark(map.get(keptKey(image)))).catch(() => {});
    return star;
}

/** A quiet corner mark when the rating came from the prompt's words; it opens a small menu to correct it. */
function autoBadge(card, image, imgData) {
    const level = t('rate_' + imgData.rating);
    const badge = text(card, 'button', '', 'amb-rule-badge');
    badge.type = 'button';
    badge.dataset.level = imgData.rating;
    text(badge, 'span', t('ruleAuto'));
    text(badge, 'b', level);
    badge.title = imgData.why?.word ? level + ' · ' + t('why_prompt', { word: imgData.why.word }) : t('ruleSource', { level });
    badge.setAttribute('aria-label', badge.title);
    badge.setAttribute('aria-haspopup', 'menu');
    const mark = async rating => {
        badge.disabled = true;
        try {
            await markRequest({ items: [{ ...image, stamp: imgData.stamp }], rating });
            reloadMarks();
        } catch {
            badge.disabled = false;
            await anomalousAlert(t('markError'));
        }
    };
    badge.onclick = event => {
        event.stopPropagation();
        openFloat(badge, (pop, close) => {
            text(pop, 'div', badge.title, 'amb-float-head');
            floatRow(pop, { label: t('ruleNotLevel'), level: 'safe', close, run: () => mark('safe') });
            floatRow(pop, { label: t('ruleKeepLevel', { level }), level: imgData.rating, close, run: () => mark(imgData.rating) });
            floatRow(pop, { label: t('markEdit'), close, run: () => editMarks([imgData]) });
        }, { className: 'amb-rule-badge-menu', role: 'menu', label: badge.title });
    };
}

/** The card of `imgData` ({ filename, subfolder, media_type, bytes, width, height } from GET /anomalous/gallery_images). */
export function createGalleryCard(owner, imgData, { showViewer, pictures = galleryPagePictures(owner) }) {
    const image = { type: 'output', filename: imgData.filename, subfolder: imgData.subfolder || '' };
    const query = `filename=${encodeURIComponent(image.filename)}&subfolder=${encodeURIComponent(image.subfolder)}`;
    const url = `/view?${query}&type=output`;
    const card = document.createElement('div');
    card.className = 'anomalous-gallery-card';
    if (imgData.veil === 'gone') card.dataset.ambVeil = 'gone'; // the 「不显示」 view: blurred, never hidden (ui_gone_view.js)
    if (imgData.stamp) card.ambItem = imgData;
    if (imgData.automatic) autoBadge(card, image, imgData);

    const isVideo = isGalleryVideo(imgData);
    card.classList.toggle('is-video', isVideo);

    const img = document.createElement('img');
    img.src = outputThumbnail({ ...image, mtime: imgData.mtime }); // drags and the viewer use the original
    img.loading = 'lazy';
    img.title = isVideo ? t('galleryViewVideo') : t('galleryOpenPicture');
    // The card is dragged, not the <img>: Chrome adds a dragged <img> as a file, and ComfyUI
    // would load that thumbnail (no workflow in it) instead of fetching the original's link.
    img.draggable = false;
    card.draggable = true;
    card.addEventListener('dragstart', (event) => {
        const fullUrl = new URL(url, window.location.href).href;
        event.dataTransfer.setData('text/uri-list', fullUrl);
        event.dataTransfer.setData('text/plain', fullUrl);
        // Chromium may not start dragging very large (hires) images without a small drag image.
        if (window.anomalousDragGhostImg) event.dataTransfer.setDragImage(window.anomalousDragGhostImg, 40, 40);
        // The browser fades out (as for other cards) so the canvas and its nodes take the drop;
        // later than now, so the drag image is captured first.
        setTimeout(() => owner.modal?.classList.add('anomalous-material-dragging'), 0);
    });
    card.addEventListener('dragend', () => owner.modal?.classList.remove('anomalous-material-dragging'));
    const remove = button('anomalous-gallery-delete', t('galleryDelete'), () => deleteImage(owner, image, card, pictures));
    remove.innerHTML = DELETE_ICON; // static markup only

    if (isVideo) {
        img.onclick = () => (owner.gallerySelectModel ? useAsCover(owner, image) : showViewer(url, true));
        const badge = document.createElement('span');
        badge.className = 'anomalous-gallery-video-badge';
        badge.innerHTML = PLAY_ICON; // static markup only
        badge.append(image.filename.split('.').pop().toUpperCase());
        card.oncontextmenu = e => {
            const markItem = imgData.stamp ? [{ svg: GALLERY_MENU_ICONS.tag, label: t('markEdit'), run: () => editMarks([imgData]) }] : [];
            const veil = veilSegment('items', outputId(image.subfolder, image.filename), image.filename);
            const items = markItem.length && veil.length ? [...markItem, { type: 'separator' }, ...veil] : [...markItem, ...veil];
            if (!items.length) return;
            e.preventDefault();
            openActionMenu(e, items);
        };
        card.append(img, remove, badge);
        previewInPlace(owner, card, url);
        return card;
    }
    // The picture is what you press (or Tab to and Enter): large, with its parameters, the arrows through the page.
    const openDetails = () => {
        if (!owner.gallerySelectModel) openWorkbench(owner, image, url, pictures, img);
    };
    img.onclick = () => (owner.gallerySelectModel ? useAsCover(owner, image) : openDetails());
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', t('galleryOpenPicture'));
    img.dataset.ambOutputUrl = url;
    img.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        img.click();
    });
    card.addEventListener('contextmenu', (event) => {
        if (!owner.gallerySelectModel) openGalleryCardMenu(event, image, { owner, openDetails,
            mark: imgData.stamp ? () => editMarks([imgData]) : null });
    });

    card.append(img, remove);
    if ((imgData.width || 0) * (imgData.height || 0) > HUGE_PIXELS || imgData.bytes > HUGE_BYTES) {
        card.append(Object.assign(document.createElement('span'), {
            className: 'anomalous-gallery-huge-badge', textContent: t('galleryHuge', { bytes: formatSize(imgData.bytes) }),
        }));
    }
    // Only PNG outputs carry the workflow that can be kept or compared.
    if (/\.png$/i.test(image.filename)) {
        const compare = button('anomalous-gallery-compare', t('compareCardTitle'), () => pressCompare(owner, image, card, { host: pictures.compareHost }));
        compare.textContent = '⇄';
        card.append(keepButton(owner, image), compare);
        if (isComparePicked(owner, image)) card.classList.add('is-compare-picked');
    }
    return card;
}

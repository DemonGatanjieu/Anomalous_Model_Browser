/**
 * Image workbench header, stage zoom, and filmstrip rendering.
 */

import { translate as t } from './locales.js';
import { text } from './ui_dom.js';
import { fileBaseName } from './material_inspector.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { shownUrl } from './ui_gallery_viewer.js';
import { visibility } from './ui_visibility.js';

// The thumbnail rail's switch: a frame with a column of thumbnails on its left.
// Picture only: a frame with the side panels drawn in, the picture filling it.
const PURE_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2 5.5V3a1 1 0 0 1 1-1h2.5M10.5 2H13a1 1 0 0 1 1 1v2.5M14 10.5V13a1 1 0 0 1-1 1h-2.5M5.5 14H3a1 1 0 0 1-1-1v-2.5"/></svg>';

/**
 * Picture only (its header button, or F): the side panels (parameters, film strip) fold away and the picture
 * fills the window centred; again, they come back. Kept while moving from picture to picture.
 */
export function togglePureView(workbench) {
    if (!workbench?.dialog) return;
    workbench.isPure = !workbench.isPure;
    workbench.dialog.classList.toggle('is-pure', workbench.isPure);
    for (const button of workbench.dialog.querySelectorAll('.anomalous-workbench-pure-btn')) drawPureButton(button, workbench.isPure);
    requestAnimationFrame(() => workbench.panZoom?.reset());
}

function drawPureButton(button, pure) {
    const label = t(pure ? 'workbenchPureOff' : 'workbenchPure');
    button.innerHTML = PURE_ICON; // static markup only
    button.append(Object.assign(document.createElement('span'), { textContent: label }));
    button.title = `${label} (F)`;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(Boolean(pure)));
}

const RAIL_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2"/><path d="M5.75 2.75v10.5M3.25 5.5h1M3.25 8h1M3.25 10.5h1"/></svg>';

/**
 * Preload adjacent images for smooth instant transitions
 */
export function preloadAdjacentImages(items, currentIndex) {
    if (visibility() !== 'all') return;
    const indices = [currentIndex - 1, currentIndex + 1];
    for (const idx of indices) {
        if (idx >= 0 && idx < items.length) {
            const url = items[idx]?.url;
            if (url) {
                const img = new Image();
                img.src = shownUrl(url);
            }
        }
    }
}

/**
 * Build Workbench Header
 */
export function buildWorkbenchHeader(item, index, total, onNavigate, context = {}) {
    const { workbench, onDismiss, onCompare, onHandToAi } = context;
    const header = document.createElement('div');
    header.className = 'anomalous-workbench-header';

    // Left info
    const leftWrap = document.createElement('div');
    leftWrap.className = 'anomalous-workbench-header-left';

    const titleBox = document.createElement('div');
    titleBox.className = 'anomalous-workbench-title-box';

    const filenameEl = document.createElement('span');
    filenameEl.className = 'anomalous-workbench-title-filename';
    filenameEl.textContent = fileBaseName(item.filename) || 'Image';
    filenameEl.title = item.filename || '';
    titleBox.appendChild(filenameEl);

    const metaTags = document.createElement('div');
    metaTags.className = 'anomalous-workbench-title-tags';
    if (item.subfolder) {
        const folderTag = text(metaTags, 'span', item.subfolder, 'anomalous-workbench-tag');
        folderTag.title = item.subfolder;
    }
    const ext = (item.filename || '').split('.').pop()?.toUpperCase();
    if (ext) text(metaTags, 'span', ext, 'anomalous-workbench-tag is-ext');
    titleBox.appendChild(metaTags);

    const back = text(leftWrap, 'button', t('detailBack'), 'anomalous-detail-back');
    back.type = 'button';
    back.title = t('detailBackHint');
    back.onclick = () => onDismiss?.();
    leftWrap.appendChild(titleBox);
    header.appendChild(leftWrap);

    // Center image counter & quick switcher
    const centerWrap = document.createElement('div');
    centerWrap.className = 'anomalous-workbench-header-center';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'anomalous-workbench-nav-btn';
    prevBtn.textContent = '‹';
    prevBtn.title = t('workbenchPrev');
    prevBtn.setAttribute('aria-label', prevBtn.title);
    const position = index + (workbench?.paging?.start ?? 0);
    const count = workbench?.paging?.total ?? total;
    prevBtn.disabled = position <= 0;
    prevBtn.onclick = () => onNavigate(index - 1);

    const counter = document.createElement('span');
    counter.className = 'anomalous-workbench-counter';
    counter.textContent = `${position + 1} / ${count}`;

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'anomalous-workbench-nav-btn';
    nextBtn.textContent = '›';
    nextBtn.title = t('workbenchNext');
    nextBtn.setAttribute('aria-label', nextBtn.title);
    nextBtn.disabled = position >= count - 1;
    nextBtn.onclick = () => onNavigate(index + 1);

    centerWrap.append(prevBtn, counter, nextBtn);
    header.appendChild(centerWrap);

    // Right Action Buttons
    const rightWrap = document.createElement('div');
    rightWrap.className = 'anomalous-workbench-header-right';

    // The header's tools: icons with their names as tooltips and for screen readers.
    const tool = (className, label, title, onClick) => {
        const node = text(rightWrap, 'button', label, className);
        node.type = 'button';
        node.title = title;
        node.setAttribute('aria-label', title);
        node.onclick = onClick;
        return node;
    };
    const filmstripToggle = tool('anomalous-workbench-tool-btn', '', t('workbenchFilmstrip'), () => {
        if (!workbench) return;
        workbench.isFilmstripVisible = !workbench.isFilmstripVisible;
        filmstripToggle.setAttribute('aria-pressed', String(workbench.isFilmstripVisible));
        if (workbench.filmstripEl) workbench.filmstripEl.classList.toggle('is-hidden', !workbench.isFilmstripVisible);
    });
    filmstripToggle.innerHTML = RAIL_ICON; // static markup only
    filmstripToggle.setAttribute('aria-pressed', String(Boolean(workbench?.isFilmstripVisible)));
    if (workbench) drawPureButton(tool('anomalous-workbench-tool-btn anomalous-workbench-pure-btn', '', '', () => togglePureView(workbench)), workbench.isPure);
    if (onCompare) tool('anomalous-workbench-tool-btn', '⇄', t('compareWithCanvas'), () => onCompare(item));
    if (onHandToAi) tool('anomalous-workbench-tool-btn', '✦', t('aiHandHint'), () => onHandToAi(item));
    tool('anomalous-workbench-close-btn', '×', `${t('close')} (Esc)`, () => onDismiss?.());

    header.appendChild(rightWrap);
    return header;
}

/**
 * Setup pan & zoom interactions on the stage image
 */
export function setupStagePanZoom(stage, img) {
    let scale = 1;
    let translateX = 0;
    let translateY = 0;
    let isDragging = false;
    let startX = 0, startY = 0;

    const applyTransform = () => {
        img.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
        img.style.cursor = scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'default';
    };

    const resetTransform = () => {
        scale = 1;
        translateX = 0;
        translateY = 0;
        applyTransform();
    };

    stage.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.15 : -0.15;
        const newScale = Math.min(Math.max(0.2, scale + delta), 8);
        scale = newScale;
        if (scale <= 1) { translateX = 0; translateY = 0; }
        applyTransform();
    }, { passive: false });

    img.addEventListener('mousedown', (e) => {
        if (scale <= 1) return;
        e.preventDefault();
        isDragging = true;
        startX = e.clientX - translateX;
        startY = e.clientY - translateY;
        applyTransform();
    });

    const onMouseMove = (e) => {
        if (!isDragging) return;
        translateX = e.clientX - startX;
        translateY = e.clientY - startY;
        applyTransform();
    };

    const onMouseUp = () => {
        if (!isDragging) return;
        isDragging = false;
        applyTransform();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    // Double click to toggle 1:1 vs fit
    stage.addEventListener('dblclick', (e) => {
        if (e.target !== img) return;
        if (scale === 1) {
            scale = 2;
            translateX = 0;
            translateY = 0;
        } else {
            resetTransform();
        }
        applyTransform();
    });

    return {
        reset: resetTransform,
        // One picture pixel to one screen pixel: the fitted image is drawn smaller than its file.
        actual: () => {
            const shown = img.clientWidth * (window.devicePixelRatio || 1);
            scale = shown ? Math.min(8, Math.max(0.2, img.naturalWidth / shown)) : 1;
            translateX = 0;
            translateY = 0;
            applyTransform();
        },
        zoomIn: () => { scale = Math.min(8, scale + 0.3); applyTransform(); },
        zoomOut: () => { scale = Math.max(0.2, scale - 0.3); applyTransform(); },
        cleanup: () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onMouseUp);
        }
    };
}

/**
 * Build Left Vertical Filmstrip Rail
 */
export function buildFilmstripRail(items, currentIndex, onNavigate, workbench = null) {
    const rail = document.createElement('div');
    rail.className = 'anomalous-workbench-filmstrip';
    if (workbench && workbench.isFilmstripVisible === false) {
        rail.classList.add('is-hidden');
    }

    const track = document.createElement('div');
    track.className = 'anomalous-workbench-filmstrip-track';
    rail.appendChild(track);
    extendFilmstripRail(rail, items, onNavigate, workbench || { currentIndex });

    // Open on the active thumbnail, without scrolling down to it from the top.
    const active = track.children[currentIndex];
    if (active) requestAnimationFrame(() => setTimeout(() => active.scrollIntoView({ block: 'center', inline: 'nearest' }), 40));
    return rail;
}

/** Adds the thumbnails of `items` the rail does not show yet (pictures loaded after it was built). */
export function extendFilmstripRail(rail, items, onNavigate, workbench) {
    const track = rail.querySelector('.anomalous-workbench-filmstrip-track');
    for (let idx = track.children.length; idx < items.length; idx++) {
        const item = items[idx];
        const thumbWrap = document.createElement('div');
        thumbWrap.className = idx === workbench.currentIndex
            ? 'anomalous-workbench-filmstrip-thumb is-active'
            : 'anomalous-workbench-filmstrip-thumb';
        const number = idx + 1 + (workbench.paging?.start ?? 0);
        thumbWrap.title = `${number}. ${fileBaseName(item.filename)}`;

        const thumbImg = document.createElement('img');
        thumbImg.loading = 'lazy';
        thumbImg.src = item.sourceImage?.type === 'output'
            ? outputThumbnail({ ...item.sourceImage, mtime: item.mtime })
            : item.url;
        thumbImg.alt = '';
        thumbWrap.appendChild(thumbImg);

        const badge = document.createElement('span');
        badge.className = 'anomalous-workbench-thumb-index';
        badge.textContent = String(number);
        thumbWrap.appendChild(badge);

        thumbWrap.onclick = (e) => {
            e.stopPropagation();
            if (idx !== workbench.currentIndex) onNavigate(idx);
        };

        track.appendChild(thumbWrap);
    }
}

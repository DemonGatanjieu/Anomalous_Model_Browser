import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { lockReveals } from './ui_visibility.js';
import { jsonResponse, text } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { modelPlace, modelPlaceLabel, refreshModelDetail } from './model_location.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { showImageWorkbench } from './ui_gallery_detail.js';
import { anomalousConfirm, anomalousAlert } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { modelName } from './model_names.js';
import { coverPages, uncoverPages } from './ui_video_rest.js';

const PAGE = 36;

async function historyPage(filename, offset, limit, refresh, signal, filter = '', edge = {}) {
    const params = new URLSearchParams({ model_name: filename, offset, limit, refresh: refresh ? '1' : '0', ...edge });
    if (filter) params.set('filter', filter);
    const res = await fetch(`/anomalous/model_images?${params}`, { signal });
    if (!res.ok) {
        if (res.headers.get('content-type')?.includes('application/json')) {
            const failure = await res.json();
            if (failure.code === 'engine_missing') throw new Error(t('historyBuildEngine'));
        }
        throw new Error(`${t('galleryLoadImagesError')} (HTTP ${res.status})`);
    }
    return res.json();
}

function button(parent, label, action, cls = 'amb-history-action') {
    const node = text(parent, 'button', label, cls);
    node.type = 'button';
    node.onclick = action;
    return node;
}

const workbenchItems = images => images.map(item => ({ ...item, sourceImage: {
    type: 'output', filename: item.filename, subfolder: item.subfolder,
} }));

function workbenchPaging(filename, filter, { start, total, bounds }) {
    return {
        start, total,
        async read(backward, signal) {
            const edge = backward ? { before: bounds[0] } : { after: bounds[1] };
            const page = await historyPage(filename, 0, PAGE, false, signal, filter, edge);
            return { items: workbenchItems(page.images), paging: workbenchPaging(filename, filter, page) };
        },
    };
}

function picture(parent, owner, images, index, compact, paging = null) {
    const image = images[index];
    const open = button(parent, '', () => {
        const items = workbenchItems(images);
        void showImageWorkbench(owner, items[index].sourceImage, image.url, { items, currentIndex: index, paging });
    }, 'amb-history-picture');
    open.title = [image.subfolder, image.filename].filter(Boolean).join('/');
    open.setAttribute('aria-label', open.title);
    const thumbnail = document.createElement('img');
    thumbnail.src = outputThumbnail(image);
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
    thumbnail.draggable = false;
    open.draggable = true;
    open.ondragstart = event => {
        const original = new URL(image.url, location.href).href;
        event.dataTransfer.setData('text/uri-list', original);
        event.dataTransfer.setData('text/plain', original);
    };
    open.append(thumbnail);
    if (!compact) {
        const label = text(open, 'span', '', 'amb-history-name');
        // ComfyUI numbers siblings at the end. Keep that part readable in a narrow card.
        const suffix = image.filename.match(/\d+_?\.[^.]+$/)?.[0] || '';
        text(label, 'span', image.filename.slice(0, image.filename.length - suffix.length), 'amb-history-prefix');
        if (suffix) text(label, 'span', suffix);
    }
}

async function setCover(owner, model, image) {
    const place = modelPlace(owner, model);
    if (!await anomalousConfirm(t('gallerySetCoverConfirm', { model: modelPlaceLabel(place) }))) return;
    try {
        const response = await fetch('/anomalous/set_custom_cover', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...place, source_image: [image.subfolder, image.filename].filter(Boolean).join('/') }),
        });
        const result = await jsonResponse(response, t('galleryErrorPrefix'));
        if (result.status !== 'success') throw new Error(result.message || t('galleryErrorPrefix'));
        showWorkbenchToast(t('galleryCoverSuccess'));
        await refreshModelDetail(owner, place);
    } catch (error) {
        await anomalousAlert(error.message);
    }
}

/** All the pictures made with a model: a page over the one it was opened from, with the way back at its top left. The rail and header stay. */
export function showGeneratedGallery(model) {
    this.closeModelHistory?.();
    const returnFocus = document.activeElement;
    const scope = createViewScope();
    const panel = document.createElement('section');
    panel.id = 'anomalous-generated-gallery-overlay';
    panel.className = 'amb-history-panel';
    panel.setAttribute('role', 'region');
    const head = text(panel, 'header', '', 'amb-history-head');
    const back = button(head, t('detailBack'), () => this.closeModelHistory(), 'anomalous-detail-back');
    back.title = t('detailBackHint');
    const heading = text(head, 'h2', t('galleryHistoryTitle', { name: modelName(model.metadata, model.filename) }), 'amb-history-heading');
    heading.title = model.filename;
    heading.id = 'amb-history-title';
    panel.setAttribute('aria-labelledby', heading.id);
    const refresh = button(head, t('refresh'), () => load({ force: true }));
    const tools = text(panel, 'div', '', 'amb-history-tools');
    const filter = document.createElement('input');
    filter.type = 'search';
    filter.className = 'amb-history-filter';
    filter.placeholder = t('historyFilter');
    filter.setAttribute('aria-label', filter.placeholder);
    filter.maxLength = 128;
    tools.append(filter);
    let timer;
    let request;
    function schedule() {
        clearTimeout(timer);
        request?.abort();
        timer = setTimeout(() => load(), 180);
    }
    filter.oninput = event => { if (!event.isComposing) schedule(); };
    filter.addEventListener('compositionstart', () => clearTimeout(timer));
    filter.addEventListener('compositionend', schedule);
    scope.onDispose(() => { clearTimeout(timer); request?.abort(); });
    const status = text(tools, 'div', '', 'amb-history-status');
    status.setAttribute('role', 'status');
    const grid = text(panel, 'div', '', 'amb-history-grid');
    const foot = text(panel, 'footer', '', 'amb-history-pages');
    // The pages are a bar of their own: a press on them, between the buttons too, never reaches a picture.
    for (const kind of ['pointerdown', 'click']) foot.addEventListener(kind, event => event.stopPropagation());
    let bounds;
    const prev = button(foot, t('historyPrevious'), () => load({ edge: { before: bounds[0] } }));
    const range = text(foot, 'span', '', 'amb-history-range');
    const next = button(foot, t('historyNext'), () => load({ edge: { after: bounds[1] } }));
    let offset = 0;
    let shown;
    let pendingSave = false;
    let remaining;
    const atLatest = () => !offset && !panel.hidden && grid.scrollTop === 0
        && !grid.contains(document.activeElement) && document.activeElement !== filter
        && !document.getElementById('anomalous-workbench-overlay');
    function updateAfterSave() {
        if (!pendingSave || refresh.disabled || !atLatest()) return;
        void load({ background: true });
    }
    scope.listen(api, 'status', ({ detail }) => {
        const count = detail?.exec_info?.queue_remaining;
        if (!Number.isInteger(count)) return;
        if (count < remaining || (remaining === undefined && count === 0)) pendingSave = true;
        remaining = count;
        updateAfterSave();
    });
    const container = this.modal.querySelector('#anomalous-container');
    const content = container.querySelector('#anomalous-content');
    const below = [...container.children, ...content.children]
        .filter(child => !child.inert && child !== content && !child.matches('#anomalous-rail, #anomalous-header'));
    const railFolded = !container.querySelector('#anomalous-rail').getClientRects().length;
    if (railFolded) this.peekRail(true);
    this.suspendModelHistory = suspended => {
        panel.hidden = suspended;
        container.classList.toggle('anomalous-outputs-open', !suspended);
        (suspended ? uncoverPages : coverPages)(panel);
        for (const child of below) child.inert = !suspended;
    };
    this.suspendModelHistory(false);
    this.closeModelHistory = () => {
        scope.dispose();
        lockReveals();
        const focused = document.activeElement;
        const takesFocus = focused === document.body || panel.contains(focused); // not from the rail or the search box
        panel.remove();
        container.classList.remove('anomalous-outputs-open');
        uncoverPages(panel);
        if (railFolded) this.peekRail(false);
        for (const child of below) child.inert = false;
        this.closeModelHistory = null;
        this.suspendModelHistory = null;
        if (takesFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
    container.append(panel);
    back.focus();
    async function load({ force = false, background = false, edge } = {}) {
        pendingSave = false;
        clearTimeout(timer);
        request?.abort();
        request = new AbortController();
        const { signal } = request;
        const query = filter.value.trim();
        refresh.disabled = true;
        if (!background) prev.disabled = next.disabled = true;
        if (!background) status.textContent = t('galleryScanning');
        try {
            const page = await historyPage(model.filename, 0, PAGE, force, signal, query, edge);
            if (signal.aborted) return;
            if (background && (!atLatest() || filter.value.trim() !== query)) return;
            const signature = JSON.stringify([page.images, page.total, page.skipped, page.issue]);
            if (background && signature === shown) return;
            shown = signature;
            if (edge && !page.images.length) return await load();
            offset = page.start;
            bounds = page.bounds;
            grid.replaceChildren();
            grid.scrollTop = 0;
            const paging = workbenchPaging(model.filename, query, page);
            page.images.forEach((image, i) => {
                const card = text(grid, 'article', '', 'amb-history-card');
                picture(card, owner, page.images, i, false, paging);
                button(card, t('gallerySetCover'), () => setCover(owner, model, image), 'amb-history-cover');
            });
            const summary = page.total ? t('historyMatches', { count: page.total }) : t(query ? 'historyNoFiltered' : 'galleryNoModelImages');
            status.textContent = page.skipped ? summary + ' · ' + t('historySkipped', { count: page.skipped }) : summary;
            status.title = page.issue || '';
            foot.hidden = page.images.length === page.total;
            range.textContent = `${offset + 1}–${offset + page.images.length} / ${page.total}`;
            prev.disabled = !offset;
            next.disabled = offset + page.images.length >= page.total;
        } catch (error) {
            if (!signal.aborted) {
                status.textContent = error.message;
                shown = undefined;
                if (!background) {
                    grid.replaceChildren();
                    foot.hidden = true;
                }
            }
        } finally {
            if (!signal.aborted) {
                refresh.disabled = false;
                updateAfterSave();
            }
        }
    }
    const owner = this;
    foot.hidden = true;
    return load();
}

/**
 * The newest outputs of the model `filename` (up to 16) as a strip in `container`, with View all (the full
 * view above, when `model` is known); nothing when it made none. Current node's card and a model's details
 * show it; `signal` stops a late answer for a page that moved on.
 */
export async function loadWorksStrip(owner, filename, container, model, signal = null) {
    if (!container.isConnected || signal?.aborted) return;
    const section = text(container, 'section', '', 'amb-history-strip');
    // Each assistant card owns its section; a replaced card cannot publish a late response.
    try {
        const page = await historyPage(filename, 0, 16, false, signal);
        if (!section.isConnected) return;
        if (!page.total && !page.skipped) { section.remove(); return; }
        const head = text(section, 'header', '', 'amb-history-head');
        text(head, 'strong', t('assistantHistoryTitle', { count: page.total }), 'amb-history-heading');
        if (model) button(head, t('assistantViewAll'), () => owner.showGeneratedGallery(model));
        if (page.skipped) text(section, 'span', t('historySkipped', { count: page.skipped }), 'amb-history-status');
        const grid = text(section, 'div', '', 'amb-history-grid');
        page.images.forEach((_, i) => picture(grid, owner, page.images, i, true));
    } catch (error) {
        if (!signal?.aborted) section.textContent = error.message;
    }
}

/** Current node's strip (the browser's method): stopped with the page's own request. */
export function loadAssistantHistory(filename, container, model) {
    return loadWorksStrip(this, filename, container, model, this.assistantHistoryRequest?.signal);
}

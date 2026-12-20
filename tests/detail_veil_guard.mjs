// Regression guards for ui_detail.js, ui_gallery_viewer.js, ui_gallery.js and ui_gallery_tools.js:
// - compatible models veil filtering, safe DOM creation (no preview_url/filename XSS), hover play guard
// - compatible_models AbortController / stale response guard + hash cache guard
// - cleanupDetailListeners() on showDetail() restart and every goBack() return path
// - ui_gallery_viewer.js defers media via setProtectedSource() and avoids eager play / info fetch under hide/sfw
// - null guards on gallerySearchCount in ui_gallery.js and ui_gallery_tools.js
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readWeb = rel => readFileSync(path.join(root, rel), 'utf8');

function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
        add: (...names) => names.forEach(n => set.add(n)),
        remove: (...names) => names.forEach(n => set.delete(n)),
        toggle: (name, force) => {
            const on = force === undefined ? !set.has(name) : Boolean(force);
            if (on) set.add(name); else set.delete(name);
            return on;
        },
        contains: name => set.has(name),
    };
}

function makeElement(tag) {
    const el = {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        title: '',
        type: '',
        textContent: '',
        innerText: '',
        hidden: false,
        open: false,
        isConnected: false,
        dataset: {},
        style: {},
        children: [],
        attributes: new Map(),
        listeners: new Map(),
        classList: makeClassList(),
        playCalls: 0,
        pauseCalls: 0,
        loadCalls: 0,
        innerHtmlWrites: [],
        appendChild(child) {
            this.children.push(child);
            if (child && typeof child === 'object') {
                child.parentElement = this;
                markConnected(child, this.isConnected);
            }
            return child;
        },
        append(...items) {
            for (const item of items) if (item != null) this.appendChild(item);
        },
        replaceChildren(...items) {
            for (const old of this.children) if (old && typeof old === 'object') markConnected(old, false);
            this.children = [];
            this.append(...items);
        },
        setAttribute(k, v) {
            const value = String(v);
            this.attributes.set(k, value);
            if (k === 'src') this._src = value;
        },
        getAttribute(k) {
            if (k === 'src') return this._src ?? null;
            return this.attributes.get(k) ?? null;
        },
        removeAttribute(k) {
            this.attributes.delete(k);
            if (k === 'src') this._src = null;
        },
        addEventListener(type, fn) {
            if (!this.listeners.has(type)) this.listeners.set(type, []);
            this.listeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
            const list = this.listeners.get(type);
            if (!list) return;
            const idx = list.indexOf(fn);
            if (idx >= 0) list.splice(idx, 1);
        },
        dispatchEvent(evt) {
            for (const fn of [...(this.listeners.get(evt.type) || [])]) fn(evt);
        },
        querySelector(sel) {
            return findOne(this, sel);
        },
        querySelectorAll(sel) {
            const out = [];
            findAll(this, sel, out);
            return out;
        },
        contains(node) {
            if (node === this) return true;
            return this.children.some(c => c && typeof c === 'object' && c.contains?.(node));
        },
        matches() { return false; },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600 }),
        play() { this.playCalls += 1; return Promise.resolve(); },
        pause() { this.pauseCalls += 1; },
        load() { this.loadCalls += 1; },
        showModal() { this.open = true; },
        close() { this.open = false; this.dispatchEvent({ type: 'close' }); },
        get firstChild() { return this.children[0] ?? null; },
        set innerHTML(val) {
            this.innerHtmlWrites.push(String(val));
            this.children = [];
        },
        get innerHTML() { return this.innerHtmlWrites.at(-1) || ''; },
        get src() { return this._src || ''; },
        set src(v) {
            this._src = String(v);
            this.attributes.set('src', this._src);
        },
        insertBefore(node) { return this.appendChild(node); },
    };
    return el;
}

function markConnected(node, connected) {
    node.isConnected = connected;
    for (const c of node.children || []) if (c && typeof c === 'object') markConnected(c, connected);
}

function matchesSimple(el, sel) {
    if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    return el.tagName === sel.toUpperCase();
}

function findOne(el, sel) {
    for (const c of el.children || []) {
        if (!c || typeof c !== 'object') continue;
        if (matchesSimple(c, sel)) return c;
        const nested = findOne(c, sel);
        if (nested) return nested;
    }
    return null;
}

function findAll(el, sel, out) {
    for (const c of el.children || []) {
        if (!c || typeof c !== 'object') continue;
        if (matchesSimple(c, sel)) out.push(c);
        findAll(c, sel, out);
    }
}

const byId = new Map();
const body = makeElement('body');
body.isConnected = true;
const origAppend = body.appendChild.bind(body);
body.appendChild = child => {
    origAppend(child);
    if (child?.id) byId.set(child.id, child);
    for (const c of child?.children || []) if (c?.id) byId.set(c.id, c);
    return child;
};

const windowListeners = new Map();
const store = new Map();
globalThis.localStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
};
globalThis.location = new URL('http://localhost:8188/');
globalThis.window = {
    location: globalThis.location,
    addEventListener(type, fn) {
        if (!windowListeners.has(type)) windowListeners.set(type, []);
        windowListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
        const list = windowListeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent() {},
    open() {},
    anomalous_update_hash_cache: null,
};
globalThis.document = {
    body,
    documentElement: makeElement('html'),
    head: makeElement('head'),
    activeElement: null,
    createElement: makeElement,
    createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
    getElementById: id => byId.get(id) || null,
    querySelectorAll: () => [],
    addEventListener() {},
    dispatchEvent() {},
    fullscreenElement: null,
};
globalThis.requestAnimationFrame = fn => fn();
globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
};
globalThis.ResizeObserver = class {
    constructor(cb) { this.cb = cb; }
    observe() { this.observed = true; }
    disconnect() { this.disconnected = true; }
};

let currentMode = 'all';
let hasAnyVeil = false;
const protectedCalls = [];
const veilCalls = [];
const stubs = new Map([
    ['virtual:scripts/app.js', 'export const app = {};'],
    ['virtual:scripts/api.js', 'export const api = { apiURL: p => p, fetchApi: (...a) => globalThis.fetch(...a) };'],
    ['virtual:ui_visibility.js', `
        import { mediaRef } from '${new URL('../web/modules/media_visibility.js', import.meta.url).href}';
        export const lockReveals = () => { globalThis.__locks = (globalThis.__locks || 0) + 1; };
        export const visibility = () => globalThis.__mode;
        export const customChoice = () => ({ sensitive: 'blur', adult: 'hide', unknown: 'show' });
        export const rateCover = () => {};
        export const reloadMarks = () => {};
        export const setVisibility = () => {};
        export const setCustom = () => {};
        export const manageRules = () => {};
        export const createShield = () => null;
        export function setProtectedSource(media, src) {
            globalThis.__protectedCalls.push({ tag: media.tagName, src, mode: globalThis.__mode });
            const hides = globalThis.__mode === 'hide' || globalThis.__mode === 'sfw';
            if (!hides || !mediaRef(src)) {
                delete media.dataset.ambDeferred;
                media.src = src;
                return;
            }
            media.removeAttribute('src');
            media.dataset.ambDeferred = src;
            media.dataset.ambMask = 'hide';
        }
    `],
    ['virtual:media_veils.js', `
        export const VEILS = ['hide', 'cover', 'blur'];
        export const tagKey = v => String(v).toLowerCase();
        export const tagGroup = s => s === 'models' ? 'modelTags' : 'galleryTags';
        export const modelId = m => String(m?.filename || '');
        export const anyVeil = () => Boolean(globalThis.__anyVeil);
        export const onVeils = () => {};
        export const currentVeils = () => ({ items: {}, modelTags: {}, galleryTags: {} });
        export const loadVeils = () => Promise.resolve();
        export const veilOf = () => '';
        export const setVeils = () => Promise.resolve('');
        export const outputId = (s, f) => 'output:' + [s, f].filter(Boolean).join('/');
        export const modelVeil = m => m?.veil || '';
        export const hasHiddenModels = () => false;
        export const offered = (m, keep = false) => keep || modelVeil(m) !== 'hide';
        export function markModelVeil(holder, m) {
            globalThis.__veilCalls.push({ filename: m?.filename, veil: m?.veil || '' });
            if (m?.veil) holder.dataset.ambVeil = m.veil;
            else delete holder.dataset.ambVeil;
        }
    `],
    ['virtual:model_detail_head.js', `
        export function createDetailHead(_owner, _model, goBack) {
            const btn = document.createElement('button');
            btn.className = 'stub-back';
            btn.onclick = goBack;
            return btn;
        }
    `],
    ['virtual:civitai_versions.js', 'export const civitaiVersionsBox = () => null;'],
    ['virtual:model_guide.js', 'export const createModelGuide = () => document.createElement("div");'],
    ['virtual:model_location.js', `
        export const createModelFileFoot = () => document.createElement('div');
        export const modelPlace = (_o, m) => ({ ...m });
        export const modelPlaceLabel = m => m.filename || '';
        export const refreshModelDetail = () => {};
        export const openModelFolder = () => Promise.resolve();
        export const showInFolder = () => {};
        export const copyToClipboard = () => Promise.resolve();
    `],
    ['virtual:ui_link_fetch.js', 'export const openLinkFetch = () => {};'],
    ['virtual:ui_gallery_filters.js', `
        export const split = v => String(v).split(',').map(s => s.trim()).filter(Boolean);
        export const field = k => k;
        export const input = () => document.createElement('input');
        export const chipRow = () => {};
        export const matchCount = () => {};
        export const filtersSheet = () => {};
        export const label = (_k, v) => String(v);
        export const gallerySearch = (...args) => globalThis.__gallerySearchMock(...args);
    `],
    ['virtual:ui_gallery_quick.js', 'export const quickFilters = () => {};'],
    ['virtual:ui_gallery_marks.js', 'export const editMarks = () => {};'],
    ['virtual:ui_prompt_toast.js', 'export const showWorkbenchToast = () => {};'],
    ['virtual:ui_veil_menu.js', `
        export const manageVeils = () => {};
        export const changeVeils = () => Promise.resolve();
        export const veilItems = () => [];
        export const veilSegment = () => document.createElement('div');
        export const tagVeilMenu = () => {};
    `],
    ['virtual:ui_gone_view.js', 'export const setGone = () => {}; export const goneEntry = () => null; export const renderGoneBanner = () => document.createElement("div");'],
]);

globalThis.__mode = currentMode;
globalThis.__anyVeil = hasAnyVeil;
globalThis.__protectedCalls = protectedCalls;
globalThis.__veilCalls = veilCalls;

const mapBySuffix = new Map([
    ['/scripts/app.js', 'virtual:scripts/app.js'],
    ['/web/modules/ui_visibility.js', 'virtual:ui_visibility.js'],
    ['/web/modules/media_veils.js', 'virtual:media_veils.js'],
    ['/web/modules/model_detail_head.js', 'virtual:model_detail_head.js'],
    ['/web/modules/ui_civitai_versions.js', 'virtual:civitai_versions.js'],
    ['/web/modules/ui_model_guide.js', 'virtual:model_guide.js'],
    ['/web/modules/model_location.js', 'virtual:model_location.js'],
    ['/web/modules/ui_link_fetch.js', 'virtual:ui_link_fetch.js'],
    ['/web/modules/ui_gallery_filters.js', 'virtual:ui_gallery_filters.js'],
    ['/web/modules/ui_gallery_quick.js', 'virtual:ui_gallery_quick.js'],
    ['/web/modules/ui_gallery_marks.js', 'virtual:ui_gallery_marks.js'],
    ['/web/modules/ui_prompt_toast.js', 'virtual:ui_prompt_toast.js'],
    ['/web/modules/ui_veil_menu.js', 'virtual:ui_veil_menu.js'],
    ['/web/modules/ui_gone_view.js', 'virtual:ui_gone_view.js'],
]);

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier.includes('scripts/app.js')) return { url: 'virtual:scripts/app.js', shortCircuit: true };
        if (specifier.includes('scripts/api.js')) return { url: 'virtual:scripts/api.js', shortCircuit: true };
        const parent = context.parentURL || '';
        if (parent.startsWith('file:') && specifier.startsWith('.')) {
            const target = new URL(specifier, parent).pathname.replace(/^[A-Za-z]:/, '');
            for (const [suffix, virtualUrl] of mapBySuffix) {
                if (target.endsWith(suffix)) return { url: virtualUrl, shortCircuit: true };
            }
        }
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        if (stubs.has(url)) return { format: 'module', source: stubs.get(url), shortCircuit: true };
        return nextLoad(url, context);
    },
});

const { cleanupDetailListeners, showDetail } = await import('../web/modules/ui_detail.js');
const { showGalleryViewer } = await import('../web/modules/ui_gallery_viewer.js');
const { loadGalleryImages } = await import('../web/modules/ui_gallery.js');
const { galleryTools } = await import('../web/modules/ui_gallery_tools.js');

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

// 1. Test cleanupDetailListeners removes observer, window listeners, and aborts in-flight fetch.
{
    let disconnected = false;
    const ac = new AbortController();
    const move = () => {};
    const up = () => {};
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    const owner = {
        currentDetailObserver: { disconnect() { disconnected = true; } },
        detailMouseMoveHandler: move,
        detailMouseUpHandler: up,
        compatibleModelsAbort: ac,
    };
    cleanupDetailListeners(owner);
    assert.equal(disconnected, true);
    assert.equal(ac.signal.aborted, true);
    assert.equal(owner.currentDetailObserver, null);
    assert.equal(owner.detailMouseMoveHandler, null);
    assert.equal(owner.detailMouseUpHandler, null);
    assert.equal(owner.compatibleModelsAbort, null);
    assert.equal((windowListeners.get('mousemove') || []).length, 0);
    assert.equal((windowListeners.get('mouseup') || []).length, 0);
}

// 2. Test showDetail: veil filtering, XSS safety, protected source, hover play guard, stale race guard, and goBack cleanup.
{
    const container = makeElement('div');
    container.id = 'anomalous-container';
    byId.set('anomalous-container', container);
    const pending = [];
    const hashUpdates = [];
    window.anomalous_update_hash_cache = models => hashUpdates.push(models);
    globalThis.fetch = (url, opts) => new Promise((resolve, reject) => {
        const entry = { url, signal: opts?.signal, resolve, reject };
        opts?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
        });
        pending.push(entry);
    });

    const owner = {
        currentType: 'loras',
        currentPathIdx: 0,
        currentSubfolder: '',
        historyStack: [],
        grid: makeElement('div'),
        detailPanel: makeElement('div'),
        assistantPanel: makeElement('div'),
        stopMediaInContainer() {},
        renderSidebar() {},
        showEditModal() {},
        showDetail,
    };
    owner.detailPanel.isConnected = true;

    globalThis.__mode = 'hide';
    protectedCalls.length = 0;
    veilCalls.length = 0;

    owner.showDetail({ filename: 'first.safetensors', metadata: { baseModel: 'SDXL' } });
    assert.equal(pending.length, 1);
    assert.equal((windowListeners.get('mousemove') || []).length, 1);
    assert.equal((windowListeners.get('mouseup') || []).length, 1);

    // Resolve compatible models with a hidden item, an XSS payload image, a veiled video, and a plain video.
    pending[0].resolve({
        json: async () => ({
            models: [
                { filename: 'secret.safetensors', veil: 'hide', preview_url: '/anomalous/image?filename=secret.png', metadata: { hash: 'H0' } },
                { filename: '<img src=x onerror=1>', preview_url: '/anomalous/image?filename=bad" onerror="alert(1)', metadata: { hash: 'H1' } },
                { filename: 'blurred.safetensors', veil: 'blur', preview_url: '/anomalous/image?filename=blur.mp4', metadata: { hash: 'H2' } },
                { filename: 'plain.safetensors', preview_url: '/anomalous/image?filename=plain.webm', metadata: { hash: 'H3' } },
            ],
        }),
    });
    await flush();

    // Hidden model excluded from both DOM and hash cache.
    assert.equal(hashUpdates.length, 1);
    assert.deepEqual(hashUpdates[0].map(m => m.filename), ['<img src=x onerror=1>', 'blurred.safetensors', 'plain.safetensors']);
    const items = owner.detailPanel.querySelectorAll('.anomalous-compatible-item');
    assert.equal(items.length, 3);
    // No raw innerHTML writes on compatible item cards.
    for (const item of items) assert.equal(item.innerHtmlWrites.length, 0);
    // Filenames rendered safely via textContent.
    assert.equal(items[0].querySelector('.anomalous-compatible-item-name').textContent, '<img src=x onerror=1>');
    // Protected source deferred URLs under hide mode; markModelVeil applied.
    assert.equal(items[0].querySelector('img').getAttribute('src'), null);
    assert.equal(items[0].querySelector('img').dataset.ambDeferred, '/anomalous/image?filename=bad" onerror="alert(1)');
    assert.equal(items[1].dataset.ambVeil, 'blur');
    assert.equal(veilCalls.some(c => c.filename === 'blurred.safetensors' && c.veil === 'blur'), true);

    // Hovering a deferred/veiled video must NOT call play().
    const blurredVideo = items[1].querySelector('video');
    items[1].onmouseenter();
    assert.equal(blurredVideo.playCalls, 0);

    // Under 'all' mode with no veil, hovering a compatible video DOES call play().
    globalThis.__mode = 'all';
    owner.showDetail({ filename: 'second.safetensors', metadata: { baseModel: 'SDXL' } });
    // Re-entering showDetail must not leak listeners.
    assert.equal((windowListeners.get('mousemove') || []).length, 1);
    assert.equal((windowListeners.get('mouseup') || []).length, 1);
    pending[1].resolve({
        json: async () => ({
            models: [
                { filename: 'ok.safetensors', preview_url: '/anomalous/image?filename=ok.mp4' },
                { filename: 'veiled.safetensors', veil: 'blur', preview_url: '/anomalous/image?filename=v.mp4' },
            ],
        }),
    });
    await flush();
    const items2 = owner.detailPanel.querySelectorAll('.anomalous-compatible-item');
    items2[0].onmouseenter();
    assert.equal(items2[0].querySelector('video').playCalls, 1);
    items2[1].onmouseenter();
    assert.equal(items2[1].querySelector('video').playCalls, 0);

    // Stale fetch guard: start third request, then switch to fourth before third resolves.
    hashUpdates.length = 0;
    owner.showDetail({ filename: 'third.safetensors', metadata: { baseModel: 'Flux' } });
    const thirdReq = pending[2];
    owner.showDetail({ filename: 'fourth.safetensors', metadata: { baseModel: 'SD15' } });
    assert.equal(thirdReq.signal.aborted, true, 'switching detail aborts previous compatible_models fetch');
    // Force-resolve stale response to ensure token/model check also blocks it.
    thirdReq.resolve({
        json: async () => ({ models: [{ filename: 'stale.safetensors', preview_url: '/anomalous/image?filename=stale.png' }] }),
    });
    await flush();
    assert.equal(hashUpdates.length, 0, 'stale response must not update hash cache');
    const compList4 = owner.detailPanel.querySelector('.anomalous-compatible-list');
    assert.equal(compList4.querySelectorAll('.anomalous-compatible-item').length, 0);

    // goBack() aborts in-flight fetch and removes listeners across every return path.
    const fourthReq = pending[3];
    const backBtn = owner.detailPanel.querySelector('.stub-back');
    backBtn.onclick();
    assert.equal(fourthReq.signal.aborted, true);
    assert.equal((windowListeners.get('mousemove') || []).length, 0);
    assert.equal((windowListeners.get('mouseup') || []).length, 0);
}

// 3. Test goBack() return paths: recipeModelReturn and assistant history.
{
    let returned = 0;
    const owner = {
        currentType: 'loras',
        historyStack: [],
        recipeModelReturn: () => { returned += 1; },
        grid: makeElement('div'),
        detailPanel: makeElement('div'),
        assistantPanel: makeElement('div'),
        stopMediaInContainer() {},
        renderSidebar() {},
        showDetail,
    };
    owner.showDetail({ filename: 'r.safetensors', metadata: {} });
    owner.detailPanel.querySelector('.stub-back').onclick();
    assert.equal(returned, 1);
    assert.equal((windowListeners.get('mousemove') || []).length, 0);
    assert.equal((windowListeners.get('mouseup') || []).length, 0);

    owner.historyStack = [{ type: 'assistant' }];
    owner.showDetail({ filename: 'a.safetensors', metadata: {} });
    owner.detailPanel.querySelector('.stub-back').onclick();
    assert.equal(owner.assistantPanel.style.display, 'flex');
    assert.equal((windowListeners.get('mousemove') || []).length, 0);
    assert.equal((windowListeners.get('mouseup') || []).length, 0);
}

// 4. Test ui_gallery_viewer.js defers media & skips eager play/info fetch under hide/sfw.
{
    const infoFetches = [];
    globalThis.fetch = url => {
        infoFetches.push(String(url));
        return Promise.resolve({ ok: false, json: async () => null });
    };

    globalThis.__mode = 'hide';
    globalThis.__anyVeil = false;
    protectedCalls.length = 0;
    const videoSrc = '/view?filename=clip.mp4&subfolder=&type=output';
    showGalleryViewer(videoSrc, true);
    const video = document.getElementById('anomalous-gallery-viewer-video');
    assert.equal(video.getAttribute('src'), null, 'video src must not be eagerly set under hide');
    assert.equal(video.dataset.ambDeferred, videoSrc);
    assert.equal(video.autoplay, false);
    assert.equal(video.playCalls, 0, 'video.play() must not run while deferred');
    assert.equal(video.dataset.anomalousAutoplay, 'true');

    globalThis.__mode = 'sfw';
    const imgSrc = '/view?filename=pic.png&subfolder=&type=output';
    showGalleryViewer(imgSrc, false);
    const img = document.getElementById('anomalous-gallery-viewer-img');
    assert.equal(img.getAttribute('src'), null, 'img src must not be eagerly set under sfw');
    assert.equal(img.dataset.ambDeferred, '/anomalous/output_preview?filename=pic.png&subfolder=');
    assert.equal(infoFetches.length, 0, 'noteLarge must not fetch metadata for a deferred image');

    // Under 'all' mode with no veils, playback and preview info fetch work normally.
    globalThis.__mode = 'all';
    showGalleryViewer(videoSrc, true);
    assert.equal(video.getAttribute('src'), videoSrc);
    assert.equal(video.playCalls, 1);
    showGalleryViewer(imgSrc, false);
    assert.equal(img.getAttribute('src'), '/anomalous/output_preview?filename=pic.png&subfolder=');
    await flush();
    assert.equal(infoFetches.length, 1);
}

// 5. Test null guards on gallerySearchCount in ui_gallery.js and ui_gallery_tools.js.
{
    const owner = {
        galleryLoading: false,
        gallerySearchCount: null,
        gallerySearchTerms: [],
        gallerySentinel: makeElement('div'),
        galleryGrid: makeElement('div'),
        galleryPanel: { clientWidth: 800 },
        galleryTools: {
            active: () => false,
            load: () => Promise.reject(new Error('network boom')),
        },
        loadGalleryImages,
    };
    const origError = console.error;
    console.error = () => {};
    try {
        await owner.loadGalleryImages(1, true);
    } finally {
        console.error = origError;
    }
    assert.equal(owner.galleryLoading, false);

    let callCount = 0;
    globalThis.__gallerySearchMock = async () => {
        callCount += 1;
        if (callCount === 1) return { progress: { done: 1, total: 2 }, cursor: 'c1' };
        return { images: [], total: 0, pages: 0 };
    };
    const header = makeElement('div');
    const tools = galleryTools(owner, header);
    const result = await tools.load(1, false, false);
    assert.equal(result.total, 0);
    assert.equal(callCount, 2);
}

// 6. Sanity guard: ui_detail.js no longer interpolates preview_url into innerHTML.
assert.doesNotMatch(readWeb('web/modules/ui_detail.js'), /innerHTML\s*=\s*`\$\{thumb\}/);
assert.doesNotMatch(readWeb('web/modules/ui_detail.js'), /<video src="\$\{m_comp\.preview_url\}"/);
assert.doesNotMatch(readWeb('web/modules/ui_detail.js'), /<img src="\$\{m_comp\.preview_url\}"/);

console.log('detail_veil_guard: ok');

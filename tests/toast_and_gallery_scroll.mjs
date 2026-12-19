import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

function makeElement(tag) {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const node = {
        tagName: tag.toUpperCase(),
        nodeType: 1,
        dataset: {},
        style: {},
        children: [],
        parentElement: null,
        scrollTop: 0,
        textContent: '',
        innerHTML: '',
        isConnected: true,
        autoplay: false,
        classList: {
            add: (...names) => names.forEach(n => classes.add(n)),
            remove: (...names) => names.forEach(n => classes.delete(n)),
            toggle: (n, force) => (force === undefined ? (classes.has(n) ? classes.delete(n) : classes.add(n)) : (force ? classes.add(n) : classes.delete(n))),
            contains: n => classes.has(n),
        },
        set className(val) {
            classes.clear();
            String(val || '').split(/\s+/).filter(Boolean).forEach(n => classes.add(n));
        },
        get className() { return [...classes].join(' '); },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        removeAttribute(k) { attrs.delete(k); },
        append(...nodes) {
            for (const n of nodes) {
                if (!n || typeof n === 'string') continue;
                n.parentElement = node;
                node.children.push(n);
            }
        },
        appendChild(n) {
            n.parentElement = node;
            node.children.push(n);
            return n;
        },
        insertBefore(n, ref) {
            n.parentElement = node;
            const idx = node.children.indexOf(ref);
            if (idx >= 0) node.children.splice(idx, 0, n);
            else node.children.push(n);
            return n;
        },
        remove() {
            if (node.parentElement) {
                const idx = node.parentElement.children.indexOf(node);
                if (idx >= 0) node.parentElement.children.splice(idx, 1);
                node.parentElement = null;
            }
            node.isConnected = false;
        },
        contains(other) {
            let cur = other;
            while (cur) {
                if (cur === node) return true;
                cur = cur.parentElement;
            }
            return false;
        },
        matches(sel) {
            if (sel === ':hover') return Boolean(node._hover);
            if (sel === 'img,video') return node.tagName === 'IMG' || node.tagName === 'VIDEO';
            if (sel === '[data-amb-mask]') return node.dataset.ambMask !== undefined;
            if (sel === '.anomalous-gallery-card') return classes.has('anomalous-gallery-card');
            if (sel === '.anomalous-mixer-toast') return classes.has('anomalous-mixer-toast');
            if (sel === '.anomalous-mixer-toast-close') return classes.has('anomalous-mixer-toast-close');
            if (sel === '.anomalous-gallery-card-video') return classes.has('anomalous-gallery-card-video');
            return false;
        },
        closest() { return null; },
        getClientRects() { return [{}]; },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        dispatchEvent(evt) {
            for (const fn of listeners.get(evt.type) || []) fn(evt);
        },
        querySelectorAll(sel) {
            const out = [];
            const walk = cur => {
                for (const child of cur.children || []) {
                    if (child.matches?.(sel)) out.push(child);
                    walk(child);
                }
            };
            walk(node);
            return out;
        },
        querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
        pause() {},
        play() { return Promise.resolve(); },
    };
    return node;
}

const body = makeElement('body');
const docListeners = new Map();
const fakeDocument = {
    body,
    activeElement: null,
    createElement: makeElement,
    createTextNode: text => ({ nodeType: 3, textContent: String(text), parentElement: null, remove() {} }),
    getElementById: () => null,
    querySelectorAll: sel => body.querySelectorAll(sel),
    querySelector: sel => body.querySelector(sel),
    addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
        for (const fn of docListeners.get(evt.type) || []) fn(evt);
    },
};

globalThis.document = fakeDocument;
globalThis.window = {
    anomalous_browser_lang: 'en',
    addEventListener() {},
};
globalThis.location = new URL('http://localhost/');
globalThis.getComputedStyle = () => ({ position: 'relative' });
globalThis.localStorage = { getItem: () => null, setItem() {} };

let nextTimerId = 1;
let timers = [];
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;
globalThis.setTimeout = (fn, ms = 0) => {
    const entry = { id: nextTimerId++, fn, ms, cleared: false };
    timers.push(entry);
    return entry.id;
};
globalThis.clearTimeout = id => {
    const entry = timers.find(t => t.id === id);
    if (entry) entry.cleared = true;
};

let observedMedia = [];
let markRequests = [];
globalThis.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; }
    observe(target) {
        observedMedia.push(target);
        this.cb([{ target, isIntersecting: true }]);
    }
    unobserve() {}
    disconnect() {}
};
globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
};

// Server state for media_veils tests
let serverVeils = { items: {}, modelTags: {}, galleryTags: {} };
globalThis.fetch = async (url, init = {}) => {
    const bodyJson = init.body ? JSON.parse(init.body) : {};
    if (url === '/anomalous/media_veils/read') {
        return { ok: true, json: async () => ({ veils: structuredClone(serverVeils) }) };
    }
    if (url === '/anomalous/media_veils') {
        const change = bodyJson.change || {};
        for (const group of ['items', 'modelTags', 'galleryTags']) {
            if (!change[group]) continue;
            for (const [k, v] of Object.entries(change[group])) {
                if (v == null) delete serverVeils[group][k];
                else serverVeils[group][k] = v;
            }
        }
        return { ok: true, json: async () => ({ veils: structuredClone(serverVeils) }) };
    }
    if (url === '/anomalous/media_marks/read') {
        markRequests.push(bodyJson.items);
        const results = bodyJson.items.map(item => {
            const id = `output:${item.subfolder ? item.subfolder + '/' : ''}${item.filename}`;
            const rating = item.filename === 's.png' ? 'sensitive' : 'safe';
            return { stamp: '1', rating, veil: serverVeils.items[id] || '' };
        });
        return { ok: true, json: async () => results };
    }
    throw new Error(`Unexpected fetch: ${url}`);
};

const stubs = new Map([
    ['virtual:ui_gallery_card.js', `
        export function createGalleryCard(_owner, imgData) {
            const card = document.createElement('div');
            card.className = 'anomalous-gallery-card';
            card.dataset.filename = imgData.filename;
            return card;
        }
        export const galleryCardReturn = () => () => {};
    `],
    ['virtual:ui_gallery_viewer.js', 'export const showGalleryViewer = () => {};'],
    ['virtual:image_keep.js', 'export const loadKeptImages = async () => new Map();'],
    ['virtual:ui_search_chips.js', 'export const createSearchChips = () => ({ element: document.createElement("div"), countElement: document.createElement("span"), refresh() {} });'],
    ['virtual:ui_param_compare.js', 'export const newestCompareButton = () => document.createElement("button");'],
    ['virtual:ui_gallery_filter.js', 'export const createGalleryKeptSwitch = () => document.createElement("button"); export const createGalleryMediaSwitch = () => document.createElement("button");'],
    ['virtual:gallery_filter.js', 'export const galleryKeptOnly = () => false;'],
    ['virtual:ui_gallery_tools.js', 'export const galleryTools = () => ({});'],
    ['virtual:ui_gallery_bar.js', 'export const barSeparator = () => document.createElement("span"); export const dress = n => n; export const relabel = () => {};'],
    ['virtual:locales.js', 'export const translate = k => k;'],
    ['virtual:locales_gallery.js', 'export const translate = k => k;'],
    ['virtual:action_menu.js', 'export const openActionMenu = () => {};'],
    ['virtual:ui_mask_reason.js', 'export const attachReason = () => () => {}; export const reasonText = () => "";'],
]);

const mapBySuffix = new Map([
    ['/web/modules/ui_gallery_card.js', 'virtual:ui_gallery_card.js'],
    ['/web/modules/ui_gallery_viewer.js', 'virtual:ui_gallery_viewer.js'],
    ['/web/modules/image_keep.js', 'virtual:image_keep.js'],
    ['/web/modules/ui_search_chips.js', 'virtual:ui_search_chips.js'],
    ['/web/modules/ui_param_compare.js', 'virtual:ui_param_compare.js'],
    ['/web/modules/ui_gallery_filter.js', 'virtual:ui_gallery_filter.js'],
    ['/web/modules/gallery_filter.js', 'virtual:gallery_filter.js'],
    ['/web/modules/ui_gallery_tools.js', 'virtual:ui_gallery_tools.js'],
    ['/web/modules/ui_gallery_bar.js', 'virtual:ui_gallery_bar.js'],
    ['/web/modules/locales.js', 'virtual:locales.js'],
    ['/web/modules/locales_gallery.js', 'virtual:locales_gallery.js'],
    ['/web/modules/action_menu.js', 'virtual:action_menu.js'],
    ['/web/modules/ui_mask_reason.js', 'virtual:ui_mask_reason.js'],
]);

registerHooks({
    resolve(specifier, context, nextResolve) {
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

const { loadVeils, onVeils, setVeils, veilOf } = await import('../web/modules/media_veils.js');
const { createShield, reloadMarks, setCustom, setVisibility } = await import('../web/modules/ui_visibility.js');
const { veilItems, veilSegment } = await import('../web/modules/ui_veil_menu.js');
const { loadGalleryImages } = await import('../web/modules/ui_gallery.js');
const { showWorkbenchToast } = await import('../web/modules/ui_prompt_toast.js');

const flush = () => new Promise(resolve => origSetTimeout(resolve, 10));

// 1. media_veils inPlace diff detection + ui_visibility zero-reload in-place blur
{
    const imgA = makeElement('img');
    imgA.setAttribute('src', '/anomalous/output_thumbnail?filename=a.png&subfolder=sub');
    const imgB = makeElement('img');
    imgB.setAttribute('src', '/anomalous/output_thumbnail?filename=b.png&subfolder=sub');
    body.append(imgA, imgB);

    const galleryLoads = [];
    let marksReloaded = 0;
    fakeDocument.addEventListener('amb-marks-reload', () => { marksReloaded += 1; });
    const shell = {
        galleryLoaded: true,
        galleryPanel: { getClientRects: () => [{}] },
        goneView: () => ({ on: false }),
        loadGalleryImages: (...args) => { galleryLoads.push(args); return Promise.resolve(); },
    };

    const veilEvents = [];
    onVeils(event => veilEvents.push(event.detail));

    // Seed initial blur on b.png so observer stays active across single-item toggles
    serverVeils = { items: { 'output:sub/b.png': 'blur' }, modelTags: {}, galleryTags: {} };
    createShield(shell);
    await flush();
    assert.equal(veilEvents[0].inPlace, false, 'initial loadVeils must not claim inPlace');
    assert.equal(imgB.dataset.ambMask, 'blur', 'b.png initially blurred');
    assert.equal(imgA.dataset.ambMask, 'show', 'a.png initially shown');

    galleryLoads.length = 0;
    shell.galleryLoaded = true;
    marksReloaded = 0;
    markRequests = [];
    observedMedia = [];

    // Toggle a.png off -> blur (in-place!)
    assert.equal(await setVeils({ items: { 'output:sub/a.png': 'blur' } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, true, 'off -> blur emits inPlace: true');
    assert.deepEqual(veilEvents.at(-1).changedIds, ['output:sub/a.png']);
    assert.equal(galleryLoads.length, 0, 'blur-only change must NOT call loadGalleryImages');
    assert.equal(shell.galleryLoaded, true, 'galleryLoaded stays true on in-place blur');
    assert.equal(marksReloaded, 1, 'amb-marks-reload still dispatched');
    assert.equal(imgA.dataset.ambMask, 'blur', 'a.png blurred in place');
    assert.deepEqual(observedMedia, [imgA], 'only changed item a.png is re-inspected (no flash on b.png)');

    // Toggle a.png blur -> off (in-place!)
    observedMedia = [];
    assert.equal(await setVeils({ items: { 'output:sub/a.png': null } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, true, 'blur -> off emits inPlace: true');
    assert.equal(galleryLoads.length, 0, 'unblur must NOT call loadGalleryImages');
    assert.equal(imgA.dataset.ambMask, 'show', 'a.png unblurred in place');
    assert.deepEqual(observedMedia, [imgA], 'only a.png re-inspected on unblur');

    // In-place hint ignored while Gallery is in gone view
    shell.goneView = () => ({ on: true });
    reloadMarks({ detail: { inPlace: true, changedIds: ['output:sub/a.png'] } });
    assert.equal(galleryLoads.length, 1, 'gone view still reloads gallery');
    assert.deepEqual(galleryLoads[0], [1, true, { refresh: false, keepScroll: true }]);
    shell.goneView = () => ({ on: false });

    // Non-blur changes (hide, cover, galleryTags, modelTags) emit inPlace: false and reload gallery
    galleryLoads.length = 0;
    assert.equal(await setVeils({ items: { 'output:sub/a.png': 'hide' } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, false, 'off -> hide must NOT be inPlace');
    assert.equal(galleryLoads.length, 1, 'hide triggers gallery reload');

    galleryLoads.length = 0;
    assert.equal(await setVeils({ items: { 'output:sub/a.png': 'cover' } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, false, 'hide -> cover must NOT be inPlace');
    assert.equal(galleryLoads.length, 1, 'cover triggers gallery reload');

    galleryLoads.length = 0;
    assert.equal(await setVeils({ galleryTags: { testtag: 'blur' } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, false, 'galleryTags change must NOT be inPlace');
    assert.equal(galleryLoads.length, 1, 'galleryTags change triggers gallery reload');

    galleryLoads.length = 0;
    assert.equal(await setVeils({ modelTags: { testmodel: 'blur' } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, false, 'modelTags change must NOT be inPlace');
    assert.equal(galleryLoads.length, 1, 'modelTags change triggers gallery reload');

    // Regression: transitioning all (with no veils) -> first blur must re-create observer/viewport
    serverVeils = { items: {}, modelTags: {}, galleryTags: {} };
    await loadVeils(true);
    await flush();
    galleryLoads.length = 0;
    shell.galleryLoaded = true;
    observedMedia = [];
    assert.equal(await setVeils({ items: { 'output:sub/a.png': 'blur' } }), '');
    await flush();
    assert.equal(veilEvents.at(-1).inPlace, true, 'first blur from empty veil set emits inPlace: true');
    assert.equal(galleryLoads.length, 0, 'first blur from empty veil set must NOT reload gallery');
    assert.equal(imgA.dataset.ambMask, 'blur', 'first blur actually activates observer and masks a.png');

    // No-op loadVeils(true) (opening Manage Rules) must NOT emit change or reload gallery
    const eventsBeforeNoop = veilEvents.length;
    galleryLoads.length = 0;
    await loadVeils(true);
    await flush();
    assert.equal(veilEvents.length, eventsBeforeNoop, 'unchanged loadVeils(true) emits zero change events');
    assert.equal(galleryLoads.length, 0, 'unchanged loadVeils(true) must NOT reload gallery');

    // Smooth shield switches: matching server list updates masks in place with 0 reloads & 0 mark refetches
    const imgS = makeElement('img');
    imgS.setAttribute('src', '/anomalous/output_thumbnail?filename=s.png&subfolder=sub');
    body.append(imgS);
    await flush();
    setVisibility('blur', false);
    await flush();
    assert.equal(imgS.dataset.ambMask, 'blur', 'sensitive image blurred in Light mode');
    galleryLoads.length = 0;
    markRequests.length = 0;
    setVisibility('all', false);
    await flush();
    assert.equal(galleryLoads.length, 0, 'blur -> all must NOT reload gallery');
    assert.equal(markRequests.length, 0, 'blur -> all with active observer makes 0 extra mark requests');
    assert.equal(imgS.dataset.ambMask, 'show', 'sensitive image revealed in Off mode');
    assert.equal(imgA.dataset.ambMask, 'blur', 'manual veil remains blurred in Off mode');

    setVisibility('blur', false);
    await flush();
    assert.equal(galleryLoads.length, 0, 'all -> blur must NOT reload gallery');
    assert.equal(markRequests.length, 0, 'all -> blur with active observer makes 0 extra mark requests');
    assert.equal(imgS.dataset.ambMask, 'blur', 'sensitive image re-blurred in Light mode');

    // Different server-filtered set triggers keepScroll reload
    galleryLoads.length = 0;
    setVisibility('hide', false);
    await flush();
    assert.equal(galleryLoads.length, 1, 'blur -> hide reloads gallery');
    assert.deepEqual(galleryLoads[0], [1, true, { refresh: false, keepScroll: true }]);

    // Custom show <-> blur keeps the same server list (0 reloads, 0 mark refetches)
    galleryLoads.length = 0;
    setVisibility('custom', false); // default custom has adult: 'hide', same as 'hide'
    await flush();
    assert.equal(galleryLoads.length, 0, 'hide -> default custom shares adult:hide list');
    markRequests.length = 0;
    setCustom({ sensitive: 'show' }, false);
    await flush();
    assert.equal(galleryLoads.length, 0, 'custom sensitive blur -> show must NOT reload gallery');
    assert.equal(markRequests.length, 0, 'custom sensitive blur -> show makes 0 extra mark requests');
    assert.equal(imgS.dataset.ambMask, 'show', 'sensitive image updated in place in custom mode');
    setCustom({ sensitive: 'blur' }, false);
    setVisibility('all', false);

    // Gallery 2-tier veils vs Models 3-tier veils + legacy gallery cover -> hide normalization
    const gallerySeg = veilSegment('items', 'output:sub/x.png', 'x.png');
    assert.deepEqual(gallerySeg[0].choices.map(c => c.key), ['blur', 'hide']);
    assert.deepEqual(veilItems('galleryTags', 'beach').map(i => i.label), ['veilTagMenu_blur', 'veilTagMenu_hide']);
    assert.deepEqual(veilItems('items', 'loras:0:m.safetensors').map(i => i.label), ['veilMenu_blur', 'veilMenu_cover', 'veilMenu_hide']);
    serverVeils = { items: { 'output:sub/legacy.png': 'cover', 'loras:0:m.safetensors': 'cover' }, modelTags: {}, galleryTags: { retro: 'cover' } };
    await loadVeils(true);
    await flush();
    assert.equal(veilOf('output:sub/legacy.png'), 'hide', 'legacy gallery item cover normalizes to hide');
    assert.equal(veilOf('output:sub/other.png', ['Retro']), 'hide', 'legacy gallery tag cover normalizes to hide');
    assert.equal(veilOf('loras:0:m.safetensors'), 'cover', 'model cover stays distinct');
    const legacySeg = veilSegment('items', 'output:sub/legacy.png', 'legacy.png');
    assert.equal(legacySeg[0].choices.find(c => c.key === 'hide')?.active, true, 'legacy gallery cover highlights hide');
    assert.ok(legacySeg[0].reset, 'legacy gallery cover offers reset');

    imgA.remove();
    imgB.remove();
    imgS.remove();
}

// 2. loadGalleryImages(1, true, { keepScroll: true }) preserves multi-page cards & scrollTop
{
    const pages = {
        1: { images: [{ filename: '1.png', subfolder: '' }, { filename: '2.png', subfolder: '' }], pages: 4 },
        2: { images: [{ filename: '3.png', subfolder: '' }, { filename: '4.png', subfolder: '' }], pages: 4 },
        3: { images: [{ filename: '5.png', subfolder: '' }, { filename: '6.png', subfolder: '' }], pages: 4 },
    };
    const requestedPages = [];
    const grid = makeElement('div');
    const sentinel = makeElement('div');
    grid.appendChild(sentinel);
    grid.scrollTop = 1420;
    const owner = {
        galleryLoading: false,
        galleryCurrentPage: 3,
        galleryHasMore: true,
        gallerySearchCount: null,
        gallerySearchTerms: [],
        gallerySentinel: sentinel,
        galleryGrid: grid,
        galleryPanel: { clientWidth: 800 },
        galleryTools: {
            active: () => false,
            load: async (page, refresh, reset) => {
                requestedPages.push({ page, refresh, reset });
                return pages[page];
            },
        },
        loadGalleryImages,
    };

    await owner.loadGalleryImages(1, true, { keepScroll: true });
    assert.deepEqual(requestedPages, [
        { page: 1, refresh: true, reset: true },
        { page: 2, refresh: false, reset: false },
        { page: 3, refresh: false, reset: false },
    ]);
    assert.equal(owner.galleryCurrentPage, 3);
    assert.equal(owner.galleryHasMore, true);
    assert.equal(grid.querySelectorAll('.anomalous-gallery-card').length, 6);
    assert.equal(grid.scrollTop, 1420, 'scrollTop restored after multi-page reload');
    assert.equal(owner.galleryImagesList.length, 6);

    // When total pages shrinks to 2, stops cleanly at page 2
    pages[1].pages = 2;
    pages[2].pages = 2;
    requestedPages.length = 0;
    owner.galleryCurrentPage = 3;
    grid.scrollTop = 900;
    await owner.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    assert.deepEqual(requestedPages.map(r => r.page), [1, 2]);
    assert.equal(owner.galleryCurrentPage, 2);
    assert.equal(owner.galleryHasMore, false);
    assert.equal(grid.querySelectorAll('.anomalous-gallery-card').length, 4);
    assert.equal(grid.scrollTop, 900);

    // Atomic multi-page swap + rapid reload pending scroll preservation + anchor card restore
    const p1Cards = [
        { filename: 'gone.png', subfolder: '' },
        { filename: 'keep.png', subfolder: '' },
    ];
    const p2Cards = [{ filename: 'p2.png', subfolder: '' }];
    let releaseSecondPage;
    let firstSawCardsWhileLoading = false;
    const oldCard = makeElement('div');
    oldCard.className = 'anomalous-gallery-card';
    oldCard.dataset.filename = 'old.png';
    grid.children.length = 0;
    grid.appendChild(oldCard);
    grid.appendChild(sentinel);
    owner.galleryCurrentPage = 2;
    owner.galleryHasMore = true;
    owner.galleryGrid.scrollTop = 300;
    owner.galleryTools.load = async page => {
        if (page === 1) return { images: p1Cards, pages: 2 };
        await new Promise(resolve => { releaseSecondPage = resolve; });
        firstSawCardsWhileLoading = grid.querySelectorAll('.anomalous-gallery-card')[0]?.dataset.filename === 'old.png';
        return { images: p2Cards, pages: 2 };
    };
    const swapPromise = owner.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    await flush();
    assert.equal(grid.querySelectorAll('.anomalous-gallery-card')[0]?.dataset.filename, 'old.png',
        'old cards stay mounted until all restored pages finish loading');
    releaseSecondPage();
    await swapPromise;
    assert.equal(firstSawCardsWhileLoading, true, 'atomic swap waits for page 2 before clearing DOM');
    assert.equal(grid.querySelectorAll('.anomalous-gallery-card').length, 3);

    // Anchor restore when earlier card disappears
    const removedCard = makeElement('div');
    removedCard.className = 'anomalous-gallery-card';
    removedCard.dataset.filename = 'removed.png';
    removedCard.offsetTop = 0;
    removedCard.offsetHeight = 200;
    const anchorCard = makeElement('div');
    anchorCard.className = 'anomalous-gallery-card';
    anchorCard.dataset.filename = 'keep.png';
    anchorCard.offsetTop = 250;
    anchorCard.offsetHeight = 200;
    grid.children.length = 0;
    grid.append(removedCard, anchorCard, sentinel);
    grid.scrollTop = 220; // anchor offset = 250 - 220 = 30
    owner.galleryCurrentPage = 1;
    const origCreate = globalThis.document.createElement;
    globalThis.document.createElement = tag => {
        const node = origCreate(tag);
        node.offsetTop = 50; // after removed.png disappears, keep.png moves up to y=50
        node.offsetHeight = 200;
        return node;
    };
    owner.galleryTools.load = async () => ({ images: [{ filename: 'keep.png', subfolder: '' }], pages: 1 });
    await owner.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    globalThis.document.createElement = origCreate;
    assert.equal(grid.scrollTop, 20, 'scroll anchors to surviving card (50 - 30 = 20)');

    // Superseded rapid keepScroll reload keeps original targetPages & scrollTop
    let releaseSlow1;
    let rapidPages = [];
    owner.galleryCurrentPage = 3;
    grid.scrollTop = 750;
    owner.galleryTools.load = async page => {
        rapidPages.push(page);
        if (!releaseSlow1) {
            await new Promise(resolve => { releaseSlow1 = resolve; });
            return { images: [{ filename: 'stale.png', subfolder: '' }], pages: 3 };
        }
        return { images: [{ filename: `r${page}.png`, subfolder: '' }], pages: 3 };
    };
    const slowLoad = owner.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    await flush();
    rapidPages = [];
    const fastLoad = owner.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    releaseSlow1();
    await Promise.all([slowLoad, fastLoad]);
    assert.deepEqual(rapidPages, [1, 2, 3], 'rapid reload preserves pending targetPages');
    assert.equal(grid.scrollTop, 750, 'rapid reload preserves pending scrollTop');
    assert.equal(owner.galleryCurrentPage, 3);
}

// 3. showWorkbenchToast anti-stacking, shorter durations, pointerleave grace & dismiss button
{
    body.children.length = 0;
    timers = [];

    showWorkbenchToast('First');
    assert.equal(body.querySelectorAll('.anomalous-mixer-toast').length, 1);
    const plainTimer = timers.find(t => !t.cleared && t.ms > 100);
    assert.equal(plainTimer.ms, 1800, 'plain toast uses 1800ms duration');
    assert.equal(body.querySelector('.anomalous-mixer-toast-close'), null, 'plain toast has no close button');

    // Rapid fire replaces immediately without stacking
    showWorkbenchToast('Second');
    const toastsAfterRapid = body.querySelectorAll('.anomalous-mixer-toast');
    assert.equal(toastsAfterRapid.length, 1, 'rapid toasts never stack');
    assert.equal(toastsAfterRapid[0].getAttribute('role'), 'status');

    // Action toast uses 3600ms + dismiss button + 1200ms pointerleave grace
    timers = [];
    let ran = false;
    showWorkbenchToast('Blurred', { label: 'Undo', run: () => { ran = true; } });
    const actionToast = body.querySelector('.anomalous-mixer-toast');
    assert.equal(body.querySelectorAll('.anomalous-mixer-toast').length, 1);
    assert.equal(timers.find(t => !t.cleared && t.ms > 100).ms, 3600, 'action toast uses 3600ms duration');
    const closeBtn = actionToast.querySelector('.anomalous-mixer-toast-close');
    assert.ok(closeBtn, 'action toast includes click-to-dismiss button');

    // Hover pauses; leave resumes with 1200ms grace
    actionToast._hover = true;
    actionToast.onpointerenter();
    assert.equal(timers.filter(t => !t.cleared && t.ms > 100).length, 0, 'pointerenter pauses auto-close');
    actionToast._hover = false;
    actionToast.onpointerleave();
    assert.equal(timers.find(t => !t.cleared && t.ms > 100).ms, 1200, 'pointerleave uses 1200ms grace timer');

    // Dismiss button removes toast cleanly
    closeBtn.onclick();
    assert.ok(!actionToast.classList.contains('is-show'));
    const removeTimer = timers.find(t => !t.cleared && t.ms === 300);
    assert.ok(removeTimer, 'close triggers fade-out removal');
    removeTimer.fn();
    assert.equal(body.querySelectorAll('.anomalous-mixer-toast').length, 0);
    assert.equal(ran, false);
}

// 4. CSS positioning check: bottom-center, never top-right
{
    const promptCss = fs.readFileSync(new URL('../web/styles/07-prompt-studio.css', import.meta.url), 'utf8');
    const comboCss = fs.readFileSync(new URL('../web/styles/23-combo-structure.css', import.meta.url), 'utf8');
    assert.match(promptCss, /\.anomalous-mixer-toast\s*\{[^}]*bottom:\s*24px/s);
    assert.match(promptCss, /\.anomalous-mixer-toast\s*\{[^}]*left:\s*50%/s);
    assert.match(promptCss, /\.anomalous-mixer-toast\s*\{[^}]*top:\s*auto/s);
    assert.match(promptCss, /\.anomalous-mixer-toast\s*\{[^}]*right:\s*auto/s);
    assert.match(promptCss, /\.anomalous-mixer-toast\s*\{[^}]*translate\(-50%,\s*8px\)/s);
    assert.match(promptCss, /\.anomalous-mixer-toast\.is-show\s*\{[^}]*translate\(-50%,\s*0\)/s);
    assert.match(comboCss, /\.anomalous-mixer-toast\.anomalous-kept-toast\s*\{[^}]*calc\(100vw\s*-\s*32px\)/s);
}

globalThis.setTimeout = origSetTimeout;
globalThis.clearTimeout = origClearTimeout;
console.log('toast_and_gallery_scroll: ok');

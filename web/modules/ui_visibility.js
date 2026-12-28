/** One screen policy across AMB's lazy cards, video posters, viewers and independent pickers.
 * Observe only while protection is enabled. Mask inserted media before paint, resolving the
 * visible set in batches. A reused viewer element never carries an earlier image's unlock. */
import { translate as t } from './locales_gallery.js';
import { openActionMenu } from './action_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { customChoices, customKey, customRatings, customRows, galleryListKey, initialCustom, initialMode, manualPolicy, markRequest, mediaRef, modes, policy, ratings,
    screenRating, showsHiddenItems, visibilityKey } from './media_visibility.js';
import { anyVeil, loadVeils, modelId, onVeils, outputId } from './media_veils.js';
import { attachReason, reasonText } from './ui_mask_reason.js';

let mode = initialMode();
let custom = initialCustom();
export function manageRules(scope = 'gallery') {
    return import('./ui_content_rules.js').then(module => module.openRules({ scope }));
}
let observer, viewport, requests, shell, shield;
const records = new WeakMap();
const waiting = new Set();
const revealed = new Set();
const query = 'img,video';
const SMALL = 140; // px of width a picture needs for the full eye and the words why it is covered
// Open eye to take a look; a closed one, lashes down, to cover it again (and on a hidden picture).
const icon = path => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"'
    + ` stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const eye = icon('<path d="M2.5 12C4.7 7.9 8 5.8 12 5.8s7.3 2.1 9.5 6.2c-2.2 4.1-5.5 6.2-9.5 6.2S4.7 16.1 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>');
const eyeShut = icon('<path d="M3.5 9.5c2.2 3.4 5.1 5.1 8.5 5.1s6.3-1.7 8.5-5.1M12 14.6v3.2M7.1 13.4l-1.7 2.7M16.9 13.4l1.7 2.7"/>');
export const visibility = () => mode;
export const customChoice = () => ({ ...custom });
const hides = () => mode === 'hide' || mode === 'sfw'
    || mode === 'custom' && customRatings.some(rating => custom[rating] === 'hide')
    || manualPolicy(mode, custom) === 'hide' && anyVeil();
const screen = (rating, veil) => policy(mode, rating, veil, custom);

// Model cards and large views can defer the file itself in any level that hides.
// Keep the real URL off the element until a local rating has been resolved.
export function setProtectedSource(media, src) {
    if (!hides() || !mediaRef(src)) {
        delete media.dataset.ambDeferred;
        media.src = src;
        return;
    }
    media.removeAttribute('src');
    media.dataset.ambDeferred = src;
    media.dataset.ambMask = 'hide';
}

function restoreSource(media) {
    if (!media.dataset.ambDeferred) return;
    media.src = media.dataset.ambDeferred;
    delete media.dataset.ambDeferred;
}

function cleanup(media) {
    const info = records.get(media);
    if (!info) return;
    viewport?.unobserve(media);
    waiting.delete(media);
    revealed.delete(media);
    info.control?.remove();
    info.veil?.remove();
    info.dropWhy?.();
    records.delete(media);
    delete media.dataset.ambMask;
    if (mode === 'all') restoreSource(media);
    if (info.autoplay) {
        media.autoplay = true;
        if (media.isConnected && media.getAttribute('src') && media.getClientRects().length) media.play().catch(() => {});
    }
}

function paint(media, state) {
    const info = records.get(media);
    media.dataset.ambMask = state;
    if (info.veil) info.veil.hidden = state !== 'blur';
    if (state !== 'hide') restoreSource(media);
    if (media.tagName === 'VIDEO') {
        if (state !== 'show') {
            media.autoplay = false;
            media.pause();
        } else if (info.autoplay || media.dataset.anomalousAutoplay) {
            media.autoplay = info.autoplay;
            if (!media.hasAttribute('src')) media.src = info.src; // a cover waits for its rating before it loads
            if (media.getClientRects().length) media.play().catch(() => {});
        }
    }
}

function toggle(media, on) {
    const info = records.get(media);
    if (!info?.control || screen(info.rating, info.byHand) !== 'blur') return;
    if (on) revealed.add(media);
    else revealed.delete(media);
    paint(media, on ? 'show' : 'blur');
    const button = info.control;
    button.innerHTML = on ? eyeShut : eye;
    // Why it is covered shows on hover (ui_mask_reason.js); the label says what a click does.
    button.setAttribute('aria-label', t(on ? 'visLock' : 'visReveal') + ' · ' + t('rate_' + info.rating));
    button.setAttribute('aria-pressed', String(on));
}

export function lockReveals() {
    for (const media of revealed) toggle(media, false);
}

function present(media, info, carryWorkbench = true) {
    if (!media.isConnected || records.get(media) !== info || !info.rating) return;
    const state = screen(info.rating, info.byHand);
    paint(media, state);
    if (state === 'show' || media.matches('.anomalous-gallery-card-video')) return;
    const parent = info.host;
    if (getComputedStyle(parent).position === 'static') parent.classList.add('amb-mask-host');
    const control = document.createElement(state === 'blur' ? 'button' : 'span');
    info.control = control;
    control.className = 'amb-mask-control';
    if (state === 'blur') {
        // A fine grain over the fog, so the cover reads as frosted glass, not a broken picture.
        info.veil = document.createElement('span');
        info.veil.className = 'amb-mask-veil';
        info.veil.setAttribute('aria-hidden', 'true');
        parent.append(info.veil);
        control.type = 'button';
        control.innerHTML = eye;
        let start = null;
        control.onpointerdown = e => {
            e.stopPropagation();
            if (e.pointerType === 'mouse') e.preventDefault(); // never start dragging the parent card
            start = [e.clientX, e.clientY];
        };
        control.onpointermove = e => {
            if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 7) start = null;
        };
        control.onpointercancel = () => { start = null; };
        control.onclick = e => {
            e.preventDefault();
            e.stopPropagation();
            if (!e.detail || start) toggle(media, !revealed.has(media));
            start = null;
        };
        control.onkeydown = e => {
            if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
        };
        // Opening the same file in the workbench carries just that reveal until it closes.
        const alreadyOpen = carryWorkbench && info.ref && media.classList.contains('anomalous-workbench-stage-img')
            && Array.from(revealed).some(other => {
                const ref = records.get(other)?.ref;
                return ref?.type === 'output' && ref.filename === info.ref.filename && ref.subfolder === info.ref.subfolder;
            });
        toggle(media, !!alreadyOpen);
    } else {
        control.innerHTML = eyeShut;
        control.setAttribute('aria-label', t('visBlocked'));
    }
    parent.append(control);
    const small = parent.clientWidth && parent.clientWidth < SMALL;
    control.classList.toggle('is-small', Boolean(small));
    // Say why, and let the rating be changed there; a demo (green) says nothing and changes nothing.
    if (mode === 'sfw') return;
    if (small) { // no room for the words on it: they are the eye's tooltip, and the large picture has the rest
        control.title = reasonText(info.rating, info.why, info.byHand);
        return;
    }
    control.classList.add('has-why');
    const edit = info.ref && !info.byHand ? button => rateCover(button, info.src) : null;
    info.dropWhy = attachReason(control, parent, reasonText(info.rating, info.why, info.byHand), edit);
}

/** `veil`: from the rating lookup (pictures), or a data-amb-veil on the media or around it (a model's card). */
function apply(media, info, rating, veil = '', why = null) {
    if (!media.isConnected || records.get(media) !== info || info.rating) return;
    if (!rating) return; // failed lookup stays covered
    info.rating = rating;
    info.why = why;
    info.byHand = media.closest('[data-amb-veil]')?.dataset.ambVeil || veil || '';
    present(media, info, true);
}

async function drain(signal) {
    while (waiting.size && !signal.aborted) {
        const batch = Array.from(waiting).slice(0, 96);
        const entries = batch.map(media => records.get(media));
        batch.forEach(media => waiting.delete(media));
        try {
            const values = await markRequest({ items: entries.map(info => info.ref) }, true, signal);
            if (!signal.aborted) batch.forEach((media, n) => apply(media, entries[n], screenRating(values[n]), values[n]?.veil, values[n]?.why));
        } catch { /* unresolved stays masked until refresh */ }
    }
}

// Energy-saving video covers have a player wrapper. The eye and frost belong beside the
// card's badge and actions, just as they do for a still or an autoplaying video.
function maskHost(media) {
    const parent = media.parentElement;
    return parent?.matches('.anomalous-card > .anomalous-cover-clip') ? parent.parentElement : parent;
}

function inspect(media) {
    const src = media.dataset.ambDeferred || media.dataset.anomalousSrc || media.parentElement?.raw
        || media.getAttribute('src') || media.getAttribute('poster');
    const rating = media.dataset.ambRating;
    const host = maskHost(media);
    const previous = records.get(media);
    if (previous && previous.src === src && previous.host === host) return;
    cleanup(media);
    if (!src || !media.isConnected) return;
    if (!rating && !src.includes('/anomalous/') && !media.closest('[class*="anomalous-"],[id^="anomalous-"],.amb-history-picture')) return;
    let ref;
    try { ref = mediaRef(src); } catch { return; }
    if (!rating && !ref) return;
    const info = { ref, src, host, autoplay: media.autoplay };
    records.set(media, info);
    paint(media, 'hide');
    if (rating) apply(media, info, rating, '', media.dataset.ambWhy ? { by: media.dataset.ambWhy } : null);
    else viewport.observe(media);
}

function visit(node, fn) {
    if (node.nodeType !== 1) return;
    if (node.matches(query)) fn(node);
    else for (const media of node.querySelectorAll(query)) fn(media);
}

function watch() {
    observer?.disconnect();
    observer = null;
    viewport?.disconnect();
    viewport = null;
    requests?.abort();
    requests = null;
    waiting.clear();
    lockReveals();
    document.querySelectorAll('[data-amb-mask]').forEach(cleanup);
    if (mode === 'all' && manualPolicy(mode, custom) === 'show') return; // Off reveals manual veils in UI too
    requests = new AbortController();
    const { signal } = requests;
    let loading = false;
    viewport = new IntersectionObserver(entries => {
        if (signal.aborted) return;
        for (const entry of entries) {
            if (!entry.isIntersecting || !records.has(entry.target)) continue;
            viewport.unobserve(entry.target);
            waiting.add(entry.target);
        }
        if (!loading && waiting.size) {
            loading = true;
            void drain(signal).finally(() => { loading = false; });
        }
    }, { rootMargin: '180px' });
    observer = new MutationObserver(changes => {
        for (const change of changes) {
            if (change.type === 'attributes') inspect(change.target);
            for (const node of change.removedNodes) visit(node, media => { if (!media.isConnected) cleanup(media); });
            for (const node of change.addedNodes) visit(node, inspect);
        }
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'poster', 'data-amb-deferred'] });
    visit(document.body, inspect);
}

function sync() {
    // A dot while the page in front lists only what you set to 「不显示」 (ui_gone_view.js).
    const gone = mode !== 'sfw' && !!shell?.goneView?.(shell.currentShellPage?.())?.on;
    shield.dataset.gone = String(gone);
    shield.title = t('visTitle') + ' · ' + t('vis_' + mode) + (gone ? ' · ' + t('goneOn') : '');
    document.dispatchEvent(new CustomEvent('amb-visibility'));
    shield.setAttribute('aria-label', shield.title);
    shield.dataset.mode = mode;
}

function mediaVeilId(media) {
    const info = records.get(media);
    let ref = info?.ref;
    if (!ref) {
        const src = media.dataset.ambDeferred || media.dataset.anomalousSrc || media.parentElement?.raw
            || media.getAttribute('src') || media.getAttribute('poster');
        try { ref = mediaRef(src); } catch { return ''; }
    }
    if (!ref) return '';
    return ref.type === 'output' ? outputId(ref.subfolder, ref.filename) : modelId(ref);
}

function reapplyChangedMedia(changedIds) {
    const ids = new Set(changedIds);
    for (const media of document.body.querySelectorAll(query)) {
        if (!ids.has(mediaVeilId(media))) continue;
        cleanup(media);
        inspect(media);
    }
}

function reapplyPolicy() {
    lockReveals();
    for (const media of document.body.querySelectorAll(query)) {
        const info = records.get(media);
        if (!info) {
            inspect(media);
            continue;
        }
        if (!info.rating) continue;
        revealed.delete(media);
        info.control?.remove();
        info.veil?.remove();
        info.dropWhy?.();
        info.control = null;
        info.veil = null;
        info.dropWhy = null;
        present(media, info, false);
    }
}

export function reloadMarks(event) {
    const detail = event?.detail || {};
    const goneOn = Boolean(shell?.goneView?.('gallery')?.on);
    const inPlace = Boolean(detail.inPlace) && mode !== 'sfw' && !goneOn;
    const active = Boolean(observer && viewport && requests && !requests.signal.aborted);
    const changedIds = detail.changedIds;
    if (inPlace && Array.isArray(changedIds) && changedIds.length && active && !(mode === 'all' && manualPolicy(mode, custom) === 'show')) {
        reapplyChangedMedia(changedIds);
        document.dispatchEvent(new CustomEvent('amb-marks-reload'));
        return;
    }
    if (detail.policyOnly && active && !(mode === 'all' && manualPolicy(mode, custom) === 'show')) {
        reapplyPolicy();
    } else {
        watch();
    }
    document.dispatchEvent(new CustomEvent('amb-marks-reload'));
    if (inPlace || detail.sameList) return;
    shell.galleryLoaded = false;
    if (shell.galleryPanel?.getClientRects().length) {
        void shell.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    }
}

export function setVisibility(value, persist = true) {
    if (!modes.includes(value) || mode === value) return;
    const prevMode = mode;
    const prevHidden = showsHiddenItems(prevMode, custom);
    const prevKey = galleryListKey(prevMode, custom);
    mode = value;
    if (persist) {
        try { localStorage.setItem(visibilityKey, value); } catch { /* session only */ }
    }
    const goneOn = Boolean(shell?.goneView?.('gallery')?.on);
    const sameList = goneOn ? (prevMode !== 'sfw' && mode !== 'sfw') : prevKey === galleryListKey(mode, custom);
    sync();
    reloadMarks({ detail: { policyOnly: true, sameList } });
    const nextHidden = showsHiddenItems(mode, custom);
    const mustReloadModels = prevHidden !== nextHidden || prevMode === 'sfw' || (mode === 'sfw' && Boolean(shell?.modelGone));
    if (prevHidden !== nextHidden) shell?.renderSidebar?.();
    if (mustReloadModels && shell?.grid?.getClientRects().length) void shell.loadModels();
}

/** 「自定义」: each of `choices` (sensitive, adult, unknown, manual) gets show, blur or hide. */
export function setCustom(choices, persist = true) {
    const next = { ...custom };
    for (const row of customRows) {
        if (customChoices.includes(choices[row])) next[row] = choices[row];
    }
    if (customRows.every(row => next[row] === custom[row])) return;
    const prevHidden = showsHiddenItems(mode, custom);
    const prevKey = galleryListKey(mode, custom);
    custom = next;
    if (persist) {
        try { localStorage.setItem(customKey, JSON.stringify(custom)); } catch { /* session only */ }
    }
    sync();
    if (mode === 'custom') {
        const goneOn = Boolean(shell?.goneView?.('gallery')?.on);
        const sameList = goneOn || prevKey === galleryListKey(mode, custom);
        reloadMarks({ detail: { policyOnly: true, sameList } });
        const nextHidden = showsHiddenItems(mode, custom);
        if (prevHidden !== nextHidden) {
            shell?.renderSidebar?.();
            if (shell?.grid?.getClientRects().length) void shell.loadModels();
        }
    }
}

// One shield, its steps drawn in: no bar is off, one is light, two standard, a full green one the
// demo, and sliders your own choice. CSS shows the step of the shield's data-mode.
const SHIELD = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"'
    + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="amb-shield-body" d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6Z"/>'
    + '<path class="amb-shield-bar" data-step="1" d="M8.5 15.5h7"/><path class="amb-shield-bar" data-step="2" d="M8 12h8"/>'
    + '<path class="amb-shield-bar" data-step="3" d="M8.5 8.5h7"/><path class="amb-shield-custom" d="M8 9.5h8M8 14.5h8"/>'
    + '<circle class="amb-shield-custom" cx="10.5" cy="9.5" r="1.4"/><circle class="amb-shield-custom" cx="13.5" cy="14.5" r="1.4"/></svg>';

export function createShield(owner) {
    shell = owner;
    shield = document.createElement('button');
    shield.type = 'button';
    shield.className = 'amb-vis-shield';
    shield.innerHTML = SHIELD;
    // The levels and what each does sit in one small card, right where their effect shows.
    shield.onclick = () => void import('./ui_shield_panel.js').then(module => module.openShieldPanel(shield, owner));
    owner.refreshShield = sync;
    onVeils(reloadMarks); // something hidden or blurred by hand: every picture on the page looks again
    void loadVeils();
    sync();
    watch();
    window.addEventListener('storage', e => {
        if (e.key === visibilityKey) setVisibility(e.newValue || 'all', false);
        if (e.key === customKey) setCustom(initialCustom(), false);
        if (e.key === 'amb-rule-update') reloadMarks();
    });
    window.addEventListener('blur', lockReveals);
    document.addEventListener('visibilitychange', lockReveals);
    document.addEventListener('play', e => {
        if (e.target.dataset?.ambMask && e.target.dataset.ambMask !== 'show') e.target.pause();
    }, true);
    document.addEventListener('dragstart', e => {
        if (e.target.closest?.('[draggable="true"]')?.querySelector('[data-amb-mask]:not([data-amb-mask="show"])')
            || e.target.matches?.('[data-amb-mask]:not([data-amb-mask="show"])')) {
            e.preventDefault();
            // A cancelled drag has no dragend. Don't let the card schedule hiding the window.
            e.stopImmediatePropagation();
        }
    }, true);
    return shield;
}

export async function rateCover(button, url) {
    try {
        const item = mediaRef(url);
        const [current] = await markRequest({ items: [item] }, true);
        if (!button.isConnected || !current.stamp) return;
        openActionMenu(button, ratings.map(value => ({
            label: t(value === 'unknown' ? 'rate_reset' : 'rate_' + value),
            icon: current.manual === value ? '✓' : '',
            run: async () => {
                try {
                    await markRequest({ items: [{ ...item, stamp: current.stamp }], rating: value });
                    reloadMarks();
                    showWorkbenchToast(t('markSaved'));
                } catch { showWorkbenchToast(t('markError')); }
            },
        })));
    } catch { showWorkbenchToast(t('markError')); }
}

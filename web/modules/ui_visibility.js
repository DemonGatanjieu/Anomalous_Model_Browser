/** One screen policy across AMB's lazy cards, video posters, viewers and independent pickers.
 * Observe only while protection is enabled. Mask inserted media before paint, resolving the
 * visible set in batches. A reused viewer element never carries an earlier image's unlock. */
import { translate as t } from './locales_gallery.js';
import { openActionMenu } from './action_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { initialMode, markRequest, mediaRef, modes, policy, ratings, screenRating, visibilityKey } from './media_visibility.js';

let mode = initialMode();
export function manageRules() {
    return import('./ui_content_rules.js').then(module => module.openRules());
}
let observer, viewport, requests, shell, shield, menu;
const records = new WeakMap();
const waiting = new Set();
const revealed = new Set();
const query = 'img,video';
const eye = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
export const visibility = () => mode;

// Model cards and large views can defer the file itself in the two hiding modes.
// Keep the real URL off the element until a local rating has been resolved.
export function setProtectedSource(media, src) {
    if (mode === 'all' || mode === 'blur' || !mediaRef(src)) {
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
    if (state !== 'hide') restoreSource(media);
    if (media.tagName === 'VIDEO') {
        if (state !== 'show') {
            media.autoplay = false;
            media.pause();
        } else if (info.autoplay || media.dataset.anomalousAutoplay) {
            media.autoplay = info.autoplay;
            if (media.getClientRects().length) media.play().catch(() => {});
        }
    }
}

function toggle(media, on) {
    const info = records.get(media);
    if (!info?.control || policy(mode, info.rating) !== 'blur') return;
    if (on) revealed.add(media);
    else revealed.delete(media);
    paint(media, on ? 'show' : 'blur');
    const button = info.control;
    button.title = t(on ? 'visLock' : 'visReveal') + ' · ' + t('rate_' + info.rating);
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(on));
}

export function lockReveals() {
    for (const media of revealed) toggle(media, false);
}

function apply(media, info, rating) {
    if (!media.isConnected || records.get(media) !== info) return;
    if (!rating) return; // failed lookup stays covered
    info.rating = rating;
    const state = policy(mode, rating);
    paint(media, state);
    if (state === 'show' || media.matches('.anomalous-gallery-card-video')) return;
    const parent = media.parentElement;
    if (getComputedStyle(parent).position === 'static') parent.classList.add('amb-mask-host');
    const control = document.createElement(state === 'blur' ? 'button' : 'span');
    info.control = control;
    control.className = 'amb-mask-control';
    if (state === 'blur') {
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
        const alreadyOpen = info.ref && media.classList.contains('anomalous-workbench-stage-img')
            && Array.from(revealed).some(other => {
                const ref = records.get(other)?.ref;
                return ref?.type === 'output' && ref.filename === info.ref.filename && ref.subfolder === info.ref.subfolder;
            });
        toggle(media, !!alreadyOpen);
    } else {
        control.textContent = '◇';
        control.title = t('visBlocked');
        control.setAttribute('aria-label', control.title);
    }
    parent.append(control);
}

async function drain(signal) {
    while (waiting.size && !signal.aborted) {
        const batch = Array.from(waiting).slice(0, 96);
        const entries = batch.map(media => records.get(media));
        batch.forEach(media => waiting.delete(media));
        try {
            const values = await markRequest({ items: entries.map(info => info.ref) }, true, signal);
            if (!signal.aborted) batch.forEach((media, n) => apply(media, entries[n], screenRating(values[n])));
        } catch { /* unresolved stays masked until refresh */ }
    }
}

function inspect(media) {
    const src = media.dataset.ambDeferred || media.dataset.anomalousSrc || media.parentElement?.raw
        || media.getAttribute('src') || media.getAttribute('poster');
    const rating = media.dataset.ambRating;
    if (records.has(media) && records.get(media).src === src) return;
    cleanup(media);
    if (!src || !media.isConnected) return;
    if (!rating && !src.includes('/anomalous/') && !media.closest('[class*="anomalous-"],[id^="anomalous-"],.amb-history-picture')) return;
    let ref;
    try { ref = mediaRef(src); } catch { return; }
    if (!rating && !ref) return;
    const info = { ref, src, autoplay: media.autoplay };
    records.set(media, info);
    paint(media, 'hide');
    if (rating) apply(media, info, rating);
    else viewport.observe(media);
}

function visit(node, fn) {
    if (node.nodeType !== 1) return;
    if (node.matches(query)) fn(node);
    else for (const media of node.querySelectorAll(query)) fn(media);
}

function watch() {
    observer?.disconnect();
    viewport?.disconnect();
    requests?.abort();
    waiting.clear();
    lockReveals();
    document.querySelectorAll('[data-amb-mask]').forEach(cleanup);
    if (mode === 'all') return;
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
    shield.title = t('visTitle') + ' · ' + t('vis_' + mode);
    shield.setAttribute('aria-label', shield.title);
    shield.dataset.mode = mode;
    document.querySelectorAll('.amb-vis-choice').forEach(paintChoice);
}

export function reloadMarks() {
    watch();
    shell.galleryLoaded = false;
    if (shell.galleryPanel?.getClientRects().length) {
        void shell.loadGalleryImages(1, true, { refresh: false, keepScroll: true });
    }
}

function change(value, persist = true) {
    if (!modes.includes(value) || mode === value) return;
    mode = value;
    if (persist) {
        try { localStorage.setItem(visibilityKey, value); } catch { /* session only */ }
    }
    sync();
    reloadMarks();
}

export function createShield(owner) {
    shell = owner;
    shield = document.createElement('button');
    shield.type = 'button';
    shield.className = 'amb-vis-shield';
    shield.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6Z"/><path d="m8 12 3 3 5-6"/></svg>';
    shield.onclick = () => {
        if (menu) return menu();
        menu = openActionMenu(shield, modes.map(value => ({
            label: t('vis_' + value), icon: value === mode ? '✓' : '', run: () => change(value),
        })).concat({ label: t('manageRatings'), icon: '⚙', run: manageRules }), { className: 'amb-vis-menu', onClose: () => { menu = null; } });
    };
    owner.refreshShield = sync;
    sync();
    watch();
    window.addEventListener('storage', e => {
        if (e.key === visibilityKey) change(e.newValue || 'all', false);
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

function paintChoice(box) {
    for (const option of box.querySelectorAll('[data-vis]')) {
        const on = option.dataset.vis === mode;
        option.setAttribute('aria-checked', String(on));
        option.tabIndex = on ? 0 : -1;
    }
    box.querySelector('.amb-vis-say').textContent = t('visSay_' + mode);
}

/** The four ways side by side, with one line saying what the chosen one does. */
export function visibilityChoice() {
    const box = document.createElement('div');
    box.className = 'amb-vis-choice';
    const group = document.createElement('div');
    group.className = 'amb-vis-seg';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', t('visTitle'));
    for (const value of modes) {
        const option = document.createElement('button');
        option.type = 'button';
        option.dataset.vis = value;
        option.setAttribute('role', 'radio');
        option.textContent = t('vis_' + value);
        option.onclick = () => change(value);
        group.append(option);
    }
    group.onkeydown = e => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = modes[(modes.indexOf(mode) + step + modes.length) % modes.length];
        change(next);
        group.querySelector('[data-vis="' + next + '"]').focus();
    };
    const say = document.createElement('small');
    say.className = 'amb-vis-say';
    box.append(group, say);
    paintChoice(box);
    return box;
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

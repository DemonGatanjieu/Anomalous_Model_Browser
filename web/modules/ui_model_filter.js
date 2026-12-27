/**
 * Models page lightweight "Filter & sort" controls (logic in model_filter.js):
 * - A compact button at the right end of the base-model bar beside Display.
 * - An anchored floating panel (ui_float_pop.js) with immediate Sort, Metadata status, Format
 *   (only when multiple extensions exist), Content rating and Civitai tag filters (ui_model_tag_filter.js).
 * - A slim removable active-filter strip under the bar whenever any of these filters is on.
 * Cover ratings are fetched lazily in bounded chunks (<= 128) only when rating filtering is used.
 */

import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { scanIcon } from './scan_icons.js';
import { openFloat } from './ui_float_pop.js';
import { markRequest, mediaRef } from './media_visibility.js';
import { modelTagSection } from './ui_model_tag_filter.js';
import {
    CORE_STATUSES, EXTRA_STATUSES, MODEL_RATINGS, MODEL_SORTS,
    activeFilterCount, clearModelFilters, countModelFormats, countModelStatuses,
    createModelFilterState, hasNonDefaultControls, resetModelFilter, saveModelSort,
} from './model_filter.js';

const RATING_CHUNK = 128;
const ratingCache = new Map();
let marksBound = false;
const owners = new Set();

function bindMarksReload(owner) {
    owners.add(owner);
    if (marksBound) return;
    marksBound = true;
    document.addEventListener('amb-marks-reload', () => {
        ratingCache.clear();
        for (const item of owners) {
            if (item.modelFilter?.ratings?.size && item.grid?.getClientRects().length) {
                void item.loadModels();
            }
        }
    });
}

export function ensureModelFilterState(owner) {
    bindMarksReload(owner);
    if (!owner.modelFilter) owner.modelFilter = createModelFilterState();
    return owner.modelFilter;
}

/** Resolves missing cover ratings for `models` in chunks of 128; returns { map, error }. */
export async function ensureModelRatings(models, signal) {
    const missing = [];
    const seen = new Set();
    for (const model of models || []) {
        const url = model?.preview_url;
        if (!url || ratingCache.has(url) || seen.has(url)) continue;
        const ref = mediaRef(url);
        if (!ref) continue;
        seen.add(url);
        missing.push({ url, ref });
    }
    if (!missing.length) return { map: ratingCache, error: false };
    try {
        for (let at = 0; at < missing.length; at += RATING_CHUNK) {
            const slice = missing.slice(at, at + RATING_CHUNK);
            const rows = await markRequest({ items: slice.map(entry => entry.ref) }, true, signal);
            if (!Array.isArray(rows)) throw new Error('Invalid rating list');
            slice.forEach((entry, index) => {
                const value = rows[index]?.rating;
                ratingCache.set(entry.url, MODEL_RATINGS.includes(value) ? value : 'unknown');
            });
        }
        return { map: ratingCache, error: false };
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        return { map: ratingCache, error: true };
    }
}

function formatCountText(count) {
    if (!count) return t('modelFilterNone');
    return count === 1 ? t('modelFilterCountOne') : t('modelFilterCount', { n: count });
}

function openModelFilterPop(anchor, owner, initialContext) {
    const state = ensureModelFilterState(owner);
    let currentContext = initialContext;
    const scope = new AbortController();
    let suppressReopen = false;
    let closedByEsc = false;

    const closeHandle = openFloat(anchor, (pop, close) => {
        // Track clicks on the rebuilt trigger button while open so clicking it closes cleanly.
        window.addEventListener('pointerdown', event => {
            if (event.target?.closest?.('.anomalous-model-filter-btn')) suppressReopen = true;
        }, { capture: true, signal: scope.signal });
        window.addEventListener('keydown', event => {
            if (event.key === 'Escape') closedByEsc = true;
        }, { capture: true, signal: scope.signal });

        const head = text(pop, 'div', '', 'amb-mfilter-head');
        text(head, 'b', t('modelFilterTitle'));

        // 1. Sort (radiogroup)
        const sortSec = text(pop, 'section', '', 'amb-mfilter-sec');
        text(sortSec, 'span', t('modelSortLabel'), 'amb-mfilter-label');
        const sortGrid = text(sortSec, 'div', '', 'amb-mfilter-seg');
        sortGrid.setAttribute('role', 'radiogroup');
        sortGrid.setAttribute('aria-label', t('modelSortLabel'));
        const sortBtns = new Map();
        for (const sortKey of MODEL_SORTS) {
            const btn = text(sortGrid, 'button', t('modelSort_' + sortKey), 'amb-mfilter-seg-btn');
            btn.type = 'button';
            btn.setAttribute('role', 'radio');
            btn.onclick = () => {
                if (state.sort === sortKey) return;
                state.sort = saveModelSort(sortKey);
                sync(currentContext);
                void owner.loadModels();
            };
            sortBtns.set(sortKey, btn);
        }

        // 2. Metadata status (multi-select)
        const statusSec = text(pop, 'section', '', 'amb-mfilter-sec');
        text(statusSec, 'span', t('modelFilterStatusLabel'), 'amb-mfilter-label');
        const statusWrap = text(statusSec, 'div', '', 'amb-mfilter-chips');
        statusWrap.setAttribute('role', 'group');
        statusWrap.setAttribute('aria-label', t('modelFilterStatusLabel'));
        const statusBtns = new Map();
        for (const key of [...CORE_STATUSES, ...EXTRA_STATUSES]) {
            const btn = text(statusWrap, 'button', '', 'amb-mfilter-chip');
            btn.type = 'button';
            btn.dataset.status = key;
            text(btn, 'span', t('modelStatus_' + key));
            const num = text(btn, 'span', '0', 'amb-mfilter-chip-count');
            btn.onclick = () => {
                if (state.statuses.has(key)) state.statuses.delete(key);
                else state.statuses.add(key);
                sync(currentContext);
                void owner.loadModels();
            };
            statusBtns.set(key, { btn, num });
        }

        // 3. File formats (shown only when 2+ extensions exist or one is active)
        const fmtSec = text(pop, 'section', '', 'amb-mfilter-sec');
        text(fmtSec, 'span', t('modelFilterFormatLabel'), 'amb-mfilter-label');
        const fmtWrap = text(fmtSec, 'div', '', 'amb-mfilter-chips');
        fmtWrap.setAttribute('role', 'group');
        fmtWrap.setAttribute('aria-label', t('modelFilterFormatLabel'));

        // 4. Content rating (multi-select, lazy lookup)
        const rateSec = text(pop, 'section', '', 'amb-mfilter-sec');
        text(rateSec, 'span', t('modelFilterRatingLabel'), 'amb-mfilter-label');
        const rateWrap = text(rateSec, 'div', '', 'amb-mfilter-chips');
        rateWrap.setAttribute('role', 'group');
        rateWrap.setAttribute('aria-label', t('modelFilterRatingLabel'));
        const rateBtns = new Map();
        for (const level of MODEL_RATINGS) {
            const btn = text(rateWrap, 'button', t('rate_' + level), 'amb-mfilter-chip amb-mfilter-rate');
            btn.type = 'button';
            btn.dataset.level = level;
            btn.onclick = () => {
                if (state.ratings.has(level)) state.ratings.delete(level);
                else state.ratings.add(level);
                sync({ ...currentContext, ratingLoading: state.ratings.size > 0 });
                void owner.loadModels();
            };
            rateBtns.set(level, btn);
        }

        const note = text(pop, 'div', '', 'amb-mfilter-note');
        note.setAttribute('role', 'status');

        // 5. Civitai tags (multi-select), last: the one part whose length changes
        const syncTags = modelTagSection(pop, owner, state, {
            close,
            changed: () => {
                sync(currentContext);
                void owner.loadModels();
            },
        });

        // Footer: live match count + reset
        const foot = text(pop, 'div', '', 'amb-mfilter-foot');
        const countEl = text(foot, 'span', '', 'amb-mfilter-count');
        countEl.setAttribute('role', 'status');
        const resetBtn = text(foot, 'button', t('gfReset'), 'amb-mfilter-reset');
        resetBtn.type = 'button';
        resetBtn.onclick = () => {
            resetModelFilter(state);
            sync(currentContext);
            void owner.loadModels();
        };

        function sync(ctx = currentContext) {
            currentContext = ctx || currentContext;
            for (const [sortKey, btn] of sortBtns) {
                btn.setAttribute('aria-checked', String(state.sort === sortKey));
            }
            const statusCounts = countModelStatuses(currentContext.pool);
            for (const [key, { btn, num }] of statusBtns) {
                const count = statusCounts[key] || 0;
                const active = state.statuses.has(key);
                const isExtra = EXTRA_STATUSES.includes(key);
                btn.hidden = isExtra && !count && !active;
                btn.setAttribute('aria-pressed', String(active));
                btn.classList.toggle('is-zero', !count && !active);
                num.textContent = String(count);
            }
            const formats = countModelFormats(currentContext.pool);
            const showFormats = formats.length >= 2 || state.formats.size > 0;
            fmtSec.hidden = !showFormats;
            if (showFormats) {
                const seen = new Set(formats.map(([ext]) => ext));
                const list = [...formats, ...[...state.formats].filter(ext => !seen.has(ext)).map(ext => [ext, 0])];
                fmtWrap.replaceChildren();
                for (const [ext, count] of list) {
                    const active = state.formats.has(ext);
                    const btn = text(fmtWrap, 'button', '', 'amb-mfilter-chip');
                    btn.type = 'button';
                    btn.dataset.format = ext;
                    btn.setAttribute('aria-pressed', String(active));
                    btn.classList.toggle('is-zero', !count && !active);
                    text(btn, 'span', ext.toUpperCase());
                    text(btn, 'span', String(count), 'amb-mfilter-chip-count');
                    btn.onclick = () => {
                        if (state.formats.has(ext)) state.formats.delete(ext);
                        else state.formats.add(ext);
                        sync(currentContext);
                        void owner.loadModels();
                    };
                }
            }
            for (const [level, btn] of rateBtns) {
                btn.setAttribute('aria-pressed', String(state.ratings.has(level)));
            }
            if (currentContext.ratingError) {
                note.textContent = t('modelFilterRatingError');
                note.className = 'amb-mfilter-note is-error';
            } else if (currentContext.ratingLoading) {
                note.textContent = t('modelFilterRatingLoading');
                note.className = 'amb-mfilter-note';
            } else {
                note.textContent = '';
                note.className = 'amb-mfilter-note';
            }
            syncTags(currentContext.pool);
            countEl.textContent = formatCountText(currentContext.matched);
            resetBtn.disabled = !hasNonDefaultControls(state);
        }

        owner._modelFilterPop = { sync, close };
        sync(initialContext);
    }, {
        className: 'amb-mfilter-pop',
        role: 'dialog',
        label: t('modelFilterTitle'),
        onClose: () => {
            scope.abort();
            owner._modelFilterPop = null;
            const liveBtn = owner.grid?.querySelector('.anomalous-model-filter-btn');
            liveBtn?.setAttribute('aria-expanded', 'false');
            if (closedByEsc && !anchor.isConnected) liveBtn?.focus({ preventScroll: true });
            if (suppressReopen) {
                owner._modelFilterClosedAt = performance.now();
                suppressReopen = false;
            }
        },
    });
    return closeHandle;
}

/** Trigger button for the right end of `.anomalous-model-bases` (before Display). */
export function modelFilterButton(owner, context) {
    const state = ensureModelFilterState(owner);
    const count = activeFilterCount(state);
    const active = hasNonDefaultControls(state);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'anomalous-model-icon-btn anomalous-model-filter-btn has-label';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', String(Boolean(owner._modelFilterPop)));
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', count ? t('modelFilterBtnActive', { n: count }) : t('modelFilterBtn'));
    btn.title = t('modelFilterBtnTip', { sort: t('modelSort_' + state.sort) });
    if (state.sort !== 'name' && !count) btn.dataset.sorted = 'true';
    const label = text(btn, 'span', t('modelFilterBtn'), 'anomalous-model-btn-label');
    btn.replaceChildren(scanIcon('filter'), label);
    if (count) text(btn, 'span', String(count), 'anomalous-model-filter-count');
    btn.onclick = () => {
        if (owner._modelFilterPop) {
            owner._modelFilterPop.close(true);
            owner._modelFilterClosedAt = 0;
            return;
        }
        if (performance.now() - (owner._modelFilterClosedAt || 0) < 250) {
            owner._modelFilterClosedAt = 0;
            return;
        }
        openModelFilterPop(btn, owner, context);
    };
    return btn;
}

/** Slim removable chip strip rendered under the base bar only while filters are active. */
export function renderModelFilterChips(owner) {
    const state = ensureModelFilterState(owner);
    if (!activeFilterCount(state)) return null;
    const strip = document.createElement('div');
    strip.className = 'amb-mfilter-active';
    strip.setAttribute('role', 'region');
    strip.setAttribute('aria-label', t('modelFilterActiveLabel'));
    const addPill = (labelText, remove, extra = {}) => {
        const pill = text(strip, 'button', '', 'amb-mfilter-pill');
        pill.type = 'button';
        pill.setAttribute('aria-label', t('gfRemoveCond', { name: labelText }));
        if (extra.level) pill.dataset.level = extra.level;
        text(pill, 'span', labelText);
        const x = text(pill, 'span', '×', 'amb-mfilter-pill-x');
        x.setAttribute('aria-hidden', 'true');
        pill.onclick = () => {
            remove();
            void owner.loadModels();
        };
    };
    for (const key of state.statuses) {
        addPill(t('modelStatus_' + key), () => state.statuses.delete(key));
    }
    for (const ext of state.formats) {
        addPill(ext.toUpperCase(), () => state.formats.delete(ext));
    }
    for (const level of state.ratings) {
        addPill(t('rate_' + level), () => state.ratings.delete(level), { level });
    }
    for (const tag of state.tags) {
        addPill('#' + tag, () => state.tags.delete(tag));
    }
    const clear = text(strip, 'button', t('modelFilterClearAll'), 'amb-mfilter-clear');
    clear.type = 'button';
    clear.onclick = () => {
        clearModelFilters(state);
        void owner.loadModels();
    };
    return strip;
}

/** Session filters, selection and the cancellable Gallery search. 「筛选」 opens the small panel
 * (ui_gallery_quick.js), which leads on to the full window (ui_gallery_filters.js). Both change the
 * filters the moment something is picked; whoever is open hears each search's progress and count. */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { button } from './ui_filter_sheet.js';
import { field, filtersSheet, gallerySearch, label } from './ui_gallery_filters.js';
import { quickFilters } from './ui_gallery_quick.js';
import { editMarks } from './ui_gallery_marks.js';
import { galleryMedia, galleryKeptOnly, hiddenGalleryFormats } from './gallery_filter.js';
import { customChoice, lockReveals, visibility } from './ui_visibility.js';
import { customRatingChoices, showsHiddenItems } from './media_visibility.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { dress, relabel } from './ui_gallery_bar.js';
import { changeVeils } from './ui_veil_menu.js';
import { currentVeils, loadVeils, outputId } from './media_veils.js';
import { setGone } from './ui_gone_view.js';

export { editMarks };

export function toQuery(filters) {
    const result = { ...filters };
    for (const key of ['modelFiles', 'loraFiles']) {
        if (filters[key]) result[key] = filters[key].map(item => item.path);
    }

    for (const key of ['from', 'to']) {
        if (!filters[key]) continue;
        const date = new Date(filters[key] + 'T00:00:00');
        if (key === 'to') date.setDate(date.getDate() + 1);
        result[key] = date.getTime() / 1000;
    }
    return result;
}

/** `between`: the bar's nodes that go after 「筛选」 and before 「多选」. */
export function galleryTools(owner, header, between = []) {
    const chosen = new Map();
    let filters = {}, cursor, selecting = false, requestScope, lastCard;
    let gone = false, goneCount = 0, savedNormal = null; // the isolated 「不显示」 view (ui_gone_view.js)
    const setGoneView = (next) => {
        const target = Boolean(next);
        if (gone === target) {
            owner.syncGalleryGoneBanner?.(gone, goneCount, () => setGoneView(false));
            return;
        }
        if (target) {
            savedNormal = { filters: { ...filters }, terms: [...(owner.gallerySearchTerms || [])] };
            gone = true;
            filters = {};
            owner.gallerySearchTerms = [];
            owner.gallerySearch?.setTerms?.([]);
        } else {
            gone = false;
            const prev = savedNormal;
            savedNormal = null;
            filters = prev ? prev.filters : {};
            const prevTerms = prev ? prev.terms : [];
            owner.gallerySearchTerms = prevTerms;
            owner.gallerySearch?.setTerms?.(prevTerms);
        }
        render();
        owner.syncGalleryGoneBanner?.(gone, goneCount, () => setGoneView(false));
        drawGone();
    };
    const watchers = new Set();
    let latest = null;
    const report = news => {
        latest = news;
        for (const hear of watchers) hear(news);
    };
    const apply = next => {
        if (JSON.stringify(next) === JSON.stringify(filters)) return;
        filters = next;
        render();
        void owner.loadGalleryImages(1, true, { refresh: false });
    };
    const filterTools = {
        get: () => filters, apply,
        watch(hear) {
            if (latest) hear(latest);
            watchers.add(hear);
            return () => watchers.delete(hear);
        },
        full: () => filtersSheet(filterTools),
    };
    const filter = dress(button(header, '', () => quickFilters(filter, filterTools), 'amb-gf-toggle'), 'filter', t('gfTitle'));
    filter.setAttribute('aria-haspopup', 'dialog');
    header.append(...between);
    const select = dress(button(header, '', () => selection(!selecting), 'amb-gf-select'), 'select', t('markSelect'));
    const drawGone = () => setGone(owner, 'gallery', { count: goneCount, on: gone, toggle: () => {
        setGoneView(!gone);
        void owner.loadGalleryImages(1, true, { refresh: false });
    } });
    // How many pictures are set to 「不显示」: asked only while something is (by itself or by a tag).
    const countGone = async signal => {
        await loadVeils();
        const any = Object.entries(currentVeils().items).some(([id, veil]) => (veil === 'hide' || veil === 'cover') && id.startsWith('output:'))
            || Object.values(currentVeils().galleryTags || {}).some(veil => veil === 'hide' || veil === 'cover');
        const result = any && visibility() !== 'sfw' ? await gallerySearch({ gone: true, mode: 'all', page: 1, limit: 1,
            media: galleryMedia(), hide: [...hiddenGalleryFormats()] }, signal).catch(() => null) : { total: 0 };
        if (!result || signal.aborted) return;
        goneCount = result.total;
        const left = gone && !goneCount; // the last one was put back: back to the usual list
        if (!goneCount && gone) setGoneView(false);
        else {
            owner.syncGalleryGoneBanner?.(gone, goneCount, () => {
                setGoneView(false);
                void owner.loadGalleryImages(1, true, { refresh: false });
            });
            drawGone();
        }
        if (left) void owner.loadGalleryImages(1, true, { refresh: false });
    };
    const chips = text(header, 'div', '', 'amb-gf-line amb-gf-chips');
    const actions = text(header, 'div', '', 'amb-gf-line amb-gf-chips');
    function render() {
        const keys = Object.keys(filters);
        relabel(filter, t('gfTitle'), keys.length);
        filter.setAttribute('aria-pressed', String(!!keys.length));
        relabel(select, t('markSelect'));
        select.title = t(selecting ? 'markDone' : 'markSelect');
        select.setAttribute('aria-pressed', String(selecting));
        chips.replaceChildren();
        const max = owner.galleryPanel.clientWidth < 620 ? 2 : 5;
        for (const key of keys.slice(0, max)) {
            const value = filters[key];
            const shown = Array.isArray(value) ? value.map(v => label(key, v)).join(' / ') : value;
            const title = field(key) + ' · ' + shown;
            button(chips, title + ' ×', () => {
                const next = { ...filters };
                delete next[key];
                apply(next);
            }, 'amb-gf-chip').title = title;
        }
        if (keys.length > max) button(chips, '+' + (keys.length - max), filterTools.full);
        if (keys.length) button(chips, t('gfClear'), () => apply({}));
        actions.replaceChildren();
        if (selecting) {
            text(actions, 'span', t('markCount', { n: chosen.size }));
            button(actions, t('markPage'), () => {
                const cards = Array.from(owner.galleryGrid.querySelectorAll('.anomalous-gallery-card'));
                const first = Math.max(0, cards.findIndex(c => c.getBoundingClientRect().bottom > owner.galleryGrid.getBoundingClientRect().top));
                const start = Math.floor(first / 50) * 50;
                for (const card of cards.slice(start, start + 50)) if (!chosen.has(card)) toggle(card, false);
                render();
            });
            button(actions, t('markEdit'), () => editMarks([...chosen.values()], () => selection(false)), 'amb-gf-primary').disabled = !chosen.size;
            // Blur or stop showing the chosen pictures (ui_veil_menu.js); never in a demo.
            if (visibility() !== 'sfw') for (const veil of ['blur', 'hide']) {
                button(actions, t('veilAdd_' + veil), () => {
                    const ids = [...chosen.values()].map(item => outputId(item.subfolder, item.filename));
                    selection(false);
                    void changeVeils('items', ids, veil, t('veilCount', { n: ids.length }));
                }).disabled = !chosen.size;
            }
            button(actions, t('markDone'), () => selection(false));
        }
    }
    function selection(active) {
        selecting = active;
        lastCard = null;
        owner.galleryGrid.classList.toggle('amb-selecting', active);
        for (const card of chosen.keys()) card.classList.remove('amb-selected');
        chosen.clear();
        render();
    }
    function toggle(card, redraw = true) {
        if (!card.ambItem) return;
        if (chosen.has(card)) chosen.delete(card);
        else if (chosen.size < 500) chosen.set(card, card.ambItem);
        else if (redraw) showWorkbenchToast(t('markLimit'));
        card.classList.toggle('amb-selected', chosen.has(card));
        if (redraw) render();
    }
    owner.galleryGrid.addEventListener('click', e => {
        const card = e.target.closest('.anomalous-gallery-card');
        if (!selecting || !card || e.target.closest('.amb-rule-badge')) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (e.shiftKey && lastCard?.isConnected && lastCard !== card) {
            const cards = Array.from(owner.galleryGrid.querySelectorAll('.anomalous-gallery-card'));
            const [from, to] = [cards.indexOf(lastCard), cards.indexOf(card)].sort((a, b) => a - b);
            for (const item of cards.slice(from, to + 1)) if (!chosen.has(item)) toggle(item, false);
            render();
        } else toggle(card);
        lastCard = card;
    }, true);
    owner.stopGalleryQuery = () => {
        requestScope?.dispose();
        requestScope = null;
        owner.galleryLoading = false;
        if (selecting) selection(false);
    };
    render();
    return {
        render, active: () => Object.keys(filters).length > 0,
        async load(page, refresh, reset) {
            if (reset) {
                lockReveals();
                cursor = null;
                if (selecting) selection(false);
            }
            requestScope?.dispose();
            requestScope = createViewScope();
            const { signal } = requestScope;
            if (gone && visibility() === 'sfw') setGoneView(false);
            if (reset) void countGone(signal);
            const includeHidden = !gone && showsHiddenItems(visibility(), customChoice());
            const data = { page, refresh, mode: visibility(), custom: visibility() === 'custom' ? customRatingChoices(customChoice()) : undefined, filters: toQuery(filters), cursor,
                terms: owner.gallerySearchTerms || [], media: galleryMedia(), kept: galleryKeptOnly(), hide: [...hiddenGalleryFormats()],
                gone: gone || undefined, include_hidden: includeHidden || undefined };
            for (;;) {
                const result = await gallerySearch(data, signal).catch(error => {
                    if (!signal.aborted) report({ failed: true });
                    throw error;
                });
                signal.throwIfAborted();
                cursor = data.cursor = result.cursor;
                if (page === 1) report(result.progress ? { progress: result.progress } : { total: result.total });
                if (!result.progress) return result;
                if (owner.gallerySearchCount) owner.gallerySearchCount.textContent = t('gfLoading', result.progress);
                data.refresh = false;
            }
        },
    };
}

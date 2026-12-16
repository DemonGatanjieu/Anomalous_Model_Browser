/** Session filters, selection and the two short-lived Gallery sheets. */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { galleryModelButtons } from './ui_gallery_models.js';
import { searchSuggestions } from './ui_search_suggestions.js';
import { galleryMedia, galleryKeptOnly, hiddenGalleryFormats, GALLERY_IMAGE_FORMATS, GALLERY_VIDEO_FORMATS } from './gallery_filter.js';
import { ratings, markRequest } from './media_visibility.js';
import { lockReveals, reloadMarks, visibility } from './ui_visibility.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const KEYS = {
    modelFiles: 'gfBase', loraFiles: 'gfLoras',
    from: 'gfFrom', to: 'gfTo', shape: 'gfShape', formats: 'gfFormats',
    minWidth: 'gfWidth', maxWidth: 'gfWidth', minHeight: 'gfHeight', maxHeight: 'gfHeight',
    models: 'gfModels', loras: 'gfLoras', sampler: 'gfSampler', tags: 'markTags', modelTags: 'gfModelTags',
    positive: 'gfPositive', negative: 'gfNegative', ratings: 'markRating',
};
const names = { wide: 'gfWide', tall: 'gfTall', square: 'gfSquare' };
const lists = ['models', 'loras', 'sampler', 'modelTags', 'positive', 'negative', 'tags'];
const sizes = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'];
const split = value => [...new Set(value.split(/[,，]/).map(s => s.trim()).filter(Boolean))];
const day = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const label = (key, value) => key === 'ratings' ? t('rate_' + value) : key === 'shape' ? t(names[value]) : value.name || value;
const field = key => sizes.includes(key) ? t(key.startsWith('min') ? 'gfMin' : 'gfMax') + ' ' + t(KEYS[key]) : t(KEYS[key]);

function button(parent, title, onClick, cls = '') {
    const node = text(parent, 'button', title, 'amb-gf-btn ' + cls);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

function input(parent, title, value, type = 'text') {
    const box = text(parent, 'label', '', 'amb-gf-field');
    text(box, 'span', title);
    const control = text(box, 'input');
    control.type = type;
    control.value = value || '';
    control.placeholder = t('gfAny');
    return control;
}

function sheet(title) {
    const scope = createViewScope();
    const dialog = text(document.body, 'dialog', '', 'amb-gf-dialog');
    dialog.setAttribute('aria-label', title);
    const head = text(dialog, 'div', '', 'amb-gf-line');
    text(head, 'strong', title);
    const cancel = button(head, '×', () => dialog.close(), 'amb-gf-right');
    cancel.setAttribute('aria-label', t('gfCancel'));
    const body = text(dialog, 'div', '', 'amb-gf-body');
    const foot = text(dialog, 'div', '', 'amb-gf-line amb-gf-foot');
    const error = text(foot, 'span', '', 'amb-gf-error');
    error.setAttribute('role', 'alert');
    scope.listen(dialog, 'close', () => { scope.dispose(); dialog.remove(); });
    scope.listen(dialog, 'keydown', event => event.stopPropagation());
    scope.listen(dialog, 'click', e => {
        if (e.target === dialog) {
            const r = dialog.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
        }
    });
    return { dialog, body, foot, error, signal: scope.signal };
}

async function request(data, signal) {
    const res = await fetch('/anomalous/gallery_search', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(data),
    });
    if (!res.ok) throw Error('Gallery search ' + res.status);
    return res.json();
}

export function toQuery(filters) {
    const result = { ...filters };
    for (const key of ['modelFiles', 'loraFiles']) {
        if (filters[key]) result[key] = filters[key].map(item => item.path);
    }
    if (filters.ratings?.includes('review')) {
        delete result.ratings;
        result.review = true;
    }
    for (const key of ['from', 'to']) {
        if (!filters[key]) continue;
        const date = new Date(filters[key] + 'T00:00:00');
        if (key === 'to') date.setDate(date.getDate() + 1);
        result[key] = date.getTime() / 1000;
    }
    return result;
}

function filtersSheet(values, apply) {
    const view = sheet(t('gfTitle'));
    const { dialog, body, foot, error, signal } = view;
    dialog.classList.add('amb-gf-filters');
    const controls = {};
    const selected = galleryModelButtons(body, values, sheet, view, (lora, message) => {
        more.open = true;
        error.textContent = t(message);
        controls[lora ? 'loras' : 'models'].focus();
    });
    const picks = {};
    function options(key, entries) {
        const row = text(body, 'div', '', 'amb-gf-row');
        text(row, 'b', field(key));
        const line = text(row, 'div', '', 'amb-gf-line');
        picks[key] = new Set(values[key] || []);
        const choices = new Map();
        const sync = () => choices.forEach((node, value) => node.setAttribute('aria-pressed', String(picks[key].has(value))));
        for (const value of entries) {
            const choice = button(line, key === 'formats' ? value.toUpperCase() : label(key, value), () => {
                const picked = picks[key];
                if (picked.has(value)) picked.delete(value);
                else {
                    if (value === 'review' || picked.has('review')) picked.clear();
                    picked.add(value);
                }
                sync();
            });
            if (key === 'shape') choice.dataset.shape = value;
            if (value === 'review') {
                choice.textContent = t('gfReview');
                choice.setAttribute('aria-label', t('rate_review'));
                choice.title = t('gfReviewHelp');
            }
            choices.set(value, choice);
        }
        if (key === 'formats' && entries.length > 5 && !entries.slice(4).some(v => picks[key].has(v))) {
            const extra = entries.slice(4).map(v => choices.get(v));
            for (const node of extra) node.hidden = true;
            const expand = button(line, '…', () => {
                for (const node of extra) node.hidden = false;
                expand.remove();
                extra[0].focus();
            });
            expand.setAttribute('aria-label', t('gfOtherFormats'));
            expand.title = entries.slice(4).join(' · ').toUpperCase();
        }
        sync();
    }
    options('shape', Object.keys(names));
    const media = galleryMedia();
    const hidden = hiddenGalleryFormats();
    const formats = [...GALLERY_IMAGE_FORMATS, ...GALLERY_VIDEO_FORMATS].filter(v => {
        if (values.formats?.includes(v)) return true;
        const type = GALLERY_IMAGE_FORMATS.includes(v) ? 'image' : 'video';
        return !hidden.has(v) && (media === 'all' || media === type);
    });
    if (formats.length) options('formats', formats);
    options('ratings', [...ratings, 'review']);

    const requests = new Map();
    function terms(parent, keys) {
        const fields = text(parent, 'div', '', 'amb-gf-fields');
        for (const key of keys) {
            const title = key === 'models' ? t('gfModelText') : key === 'loras' ? t('gfLoraText') : field(key);
            const node = input(fields, title, values[key]?.join(', '));
            controls[key] = node;
            node.name = key;
            node.maxLength = 1024;
            node.autocomplete = 'off';
            if (key === 'positive' || key === 'negative') continue;
            const type = key === 'modelTags' ? key : true;
            let choices = [];
            const refresh = searchSuggestions(node, () => choices, { signal });
            node.addEventListener('focus', async () => {
                if (!requests.has(type)) requests.set(type, request({ suggest: type }, signal));
                try {
                    const data = await requests.get(type);
                    if (!signal.aborted) {
                        choices = data[key] || [];
                        refresh();
                    }
                } catch { requests.delete(type); }
            }, { signal });
        }
    }
    terms(body, ['tags', 'modelTags']);
    controls.tags.placeholder = t('gfTagHint');
    controls.modelTags.placeholder = t('gfModelHint');
    controls.modelTags.title = t('gfModelHelp');

    const more = text(body, 'details', '', 'amb-gf-more');
    const summary = text(more, 'summary', t('gfMore'));
    const advanced = text(more, 'div', '', 'amb-gf-advanced');
    const dates = text(advanced, 'div', '', 'amb-gf-line');
    text(dates, 'b', t('gfWhen'));
    for (const [days, key] of [[1, 'gfToday'], [7, 'gfWeek'], [30, 'gfMonth']]) {
        button(dates, t(key), () => {
            const start = new Date();
            controls.to.value = day(start);
            start.setDate(start.getDate() + 1 - days);
            controls.from.value = day(start);
            updateSummary();
        });
    }
    const times = text(advanced, 'div', '', 'amb-gf-fields');
    for (const key of ['from', 'to']) controls[key] = input(times, field(key), values[key], 'date');
    const pixels = text(advanced, 'div', '', 'amb-gf-fields amb-gf-sizes');
    for (const key of sizes) {
        const node = input(pixels, field(key), values[key], 'number');
        node.min = '1';
        node.max = '1000000';
        controls[key] = node;
    }
    terms(advanced, ['positive', 'negative', 'models', 'loras', 'sampler']);
    text(advanced, 'small', t('gfGuide') + ' ' + t('gfNote'));
    const hint = text(summary, 'small');
    function updateSummary() {
        const n = Array.from(advanced.querySelectorAll('input')).filter(node => node.value.trim()).length;
        hint.textContent = n ? t('markCount', { n }) : t('gfMoreHint');
    }
    updateSummary();
    advanced.oninput = updateSummary;
    more.ontoggle = () => {
        if (more.open && !advanced.contains(document.activeElement)) more.scrollIntoView({ block: 'nearest' });
    };
    const submit = next => { dialog.close(); apply(next); };
    button(foot, t('gfReset'), () => submit({}), 'amb-gf-right');
    const go = button(foot, t('gfApply'), () => {
        const next = { ...selected };
        for (const [key, control] of Object.entries(controls)) {
            const value = control.value.trim();
            if (!control.validity.valid) {
                if (advanced.contains(control)) more.open = true;
                control.reportValidity();
                return;
            }
            if (!value) continue;
            if (lists.includes(key)) {
                const parts = split(value);
                if (parts.length > 32 || parts.some(v => v.length > 512)) {
                    if (advanced.contains(control)) more.open = true;
                    control.focus();
                    error.textContent = t('gfInvalid');
                    return;
                }
                if (parts.length) next[key] = parts;
            } else next[key] = sizes.includes(key) ? Number(value) : value;
        }
        for (const [key, picked] of Object.entries(picks)) if (picked.size) next[key] = [...picked];
        if (next.from > next.to || next.minWidth > next.maxWidth || next.minHeight > next.maxHeight) {
            more.open = true;
            (next.from > next.to ? controls.from : next.minWidth > next.maxWidth ? controls.minWidth : controls.minHeight).focus();
            error.textContent = t('gfInvalid');
            return;
        }
        submit(next);
    }, 'amb-gf-primary');
    body.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing) go.click(); };
    dialog.showModal();
}

export function editMarks(items, saved = () => {}) {
    const { dialog, body, foot, error } = sheet(t('markEdit'));
    text(body, 'small', t('markCount', { n: items.length }));
    const single = items.length === 1 ? items[0] : null;
    const box = text(body, 'label', '', 'amb-gf-field');
    text(box, 'span', t('markRating'));
    const select = text(box, 'select');
    select.add(new Option(t('markSame'), ''));
    for (const value of ratings) select.add(new Option(t('rate_' + value), value));
    select.value = single?.rating || '';
    if (single?.tags?.length) text(body, 'small', single.tags.join(' · '));
    const add = input(body, t('markAdd'));
    const remove = input(body, t('markRemove'));
    const save = button(foot, t('markSave'), async () => {
        save.disabled = true;
        try {
            await markRequest({
                items: items.map(({ filename, subfolder, stamp }) => ({ type: 'output', filename, subfolder, stamp })),
                rating: select.value || null, add: split(add.value), remove: split(remove.value),
            });
            dialog.close();
            saved();
            reloadMarks();
            showWorkbenchToast(t('markSaved'));
        } catch {
            error.textContent = t('markError');
            save.disabled = false;
        }
    }, 'amb-gf-primary amb-gf-right');
    dialog.showModal();
}

export function galleryTools(owner, header) {
    const chosen = new Map();
    let filters = {}, cursor, selecting = false, requestScope, lastCard;
    const apply = next => {
        filters = next;
        render();
        void owner.loadGalleryImages(1, true, { refresh: false });
    };
    const filter = button(header, '', () => filtersSheet(filters, apply), 'amb-gf-toggle');
    const select = button(header, '☑', () => selection(!selecting), 'amb-gf-select');
    const chips = text(header, 'div', '', 'amb-gf-line amb-gf-chips');
    const actions = text(header, 'div', '', 'amb-gf-line amb-gf-chips');
    function render() {
        const keys = Object.keys(filters);
        filter.textContent = t('gfTitle') + (keys.length ? ' · ' + keys.length : '');
        filter.setAttribute('aria-pressed', String(!!keys.length));
        select.title = t(selecting ? 'markDone' : 'markSelect');
        select.setAttribute('aria-label', select.title);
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
        if (keys.length > max) button(chips, '+' + (keys.length - max), () => filter.click());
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
        if (!selecting || !card || e.target.closest('.amb-mask-control')) return;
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
            const data = { page, refresh, mode: visibility(), filters: toQuery(filters), cursor,
                terms: owner.gallerySearchTerms || [], media: galleryMedia(), kept: galleryKeptOnly(), hide: [...hiddenGalleryFormats()] };
            for (;;) {
                const result = await request(data, signal);
                signal.throwIfAborted();
                cursor = data.cursor = result.cursor;
                if (!result.progress) return result;
                owner.gallerySearchCount.textContent = t('gfLoading', result.progress);
                data.refresh = false;
            }
        },
    };
}

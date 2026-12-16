/** Session filters, selection and the two short-lived Gallery sheets. */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { galleryMedia, galleryKeptOnly, hiddenGalleryFormats, GALLERY_IMAGE_FORMATS, GALLERY_VIDEO_FORMATS } from './gallery_filter.js';
import { ratings, markRequest } from './media_visibility.js';
import { lockReveals, reloadMarks, visibility } from './ui_visibility.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const KEYS = {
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
const label = (key, value) => key === 'ratings' ? t('rate_' + value) : key === 'shape' ? t(names[value]) : value;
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
    const foot = text(dialog, 'div', '', 'amb-gf-line');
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
    const { dialog, body, foot, error, signal } = sheet(t('gfTitle'));
    const controls = {};
    const dates = text(body, 'div', '', 'amb-gf-line');
    text(dates, 'b', t('gfWhen'));
    for (const [days, key] of [[1, 'gfToday'], [7, 'gfWeek'], [30, 'gfMonth']]) {
        button(dates, t(key), () => {
            const start = new Date();
            controls.to.value = day(start);
            start.setDate(start.getDate() + 1 - days);
            controls.from.value = day(start);
        });
    }
    const times = text(body, 'div', '', 'amb-gf-fields');
    for (const key of ['from', 'to']) controls[key] = input(times, field(key), values[key], 'date');
    const picks = {};
    function options(key, entries) {
        const line = text(body, 'div', '', 'amb-gf-line');
        text(line, 'b', field(key));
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
            if (value === 'review') choice.title = t('gfReviewHelp');
            choices.set(value, choice);
        }
        sync();
    }
    options('shape', Object.keys(names));
    options('formats', [...GALLERY_IMAGE_FORMATS, ...GALLERY_VIDEO_FORMATS]);
    options('ratings', [...ratings, 'review']);
    const fields = text(body, 'div', '', 'amb-gf-fields');
    for (const key of lists) {
        const node = input(fields, field(key), values[key]?.join(', '));
        controls[key] = node;
        node.name = key;
        node.maxLength = 1024;
        node.autocomplete = 'off';
    }
    const suggest = async type => {
        try {
            const data = await request({ suggest: type }, signal);
            if (signal.aborted) return;
            for (const [key, values] of Object.entries(data)) {
                if (!controls[key] || !values.length) continue;
                const choices = text(body, 'datalist');
                choices.id = 'amb-suggest-' + key;
                controls[key].setAttribute('list', choices.id);
                for (const value of values) choices.append(new Option(value, value));
            }
        } catch { /* suggestions are optional */ }
    };
    void suggest(true);
    controls.modelTags.placeholder = t('gfModelHint');
    controls.modelTags.title = t('gfModelHelp');
    controls.modelTags.addEventListener('focus', () => void suggest('modelTags'), { once: true, signal });
    const pixels = text(body, 'div', '', 'amb-gf-fields amb-gf-sizes');
    for (const key of sizes) {
        const node = input(pixels, field(key), values[key], 'number');
        node.min = '1';
        node.max = '1000000';
        controls[key] = node;
    }
    text(body, 'small', t('gfGuide') + ' ' + t('gfNote'));
    const submit = next => { dialog.close(); apply(next); };
    button(foot, t('gfReset'), () => submit({}), 'amb-gf-right');
    const go = button(foot, t('gfApply'), () => {
        const next = {};
        for (const [key, control] of Object.entries(controls)) {
            const value = control.value.trim();
            if (!control.reportValidity()) return;
            if (!value) continue;
            if (lists.includes(key)) {
                const parts = split(value);
                if (parts.length > 32 || parts.some(v => v.length > 512)) return void (error.textContent = t('gfInvalid'));
                if (parts.length) next[key] = parts;
            } else next[key] = sizes.includes(key) ? Number(value) : value;
        }
        for (const [key, picked] of Object.entries(picks)) if (picked.size) next[key] = [...picked];
        if (next.from > next.to || next.minWidth > next.maxWidth || next.minHeight > next.maxHeight) {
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

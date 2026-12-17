/**
 * 「筛选图片」: the Gallery's full filter window, behind the small panel's 「更多条件…」. Every change
 * filters at once (typing waits for a pause; a range the wrong way round waits to be fixed) and the
 * foot says how many pictures match, so 「完成」 only closes. The everyday conditions stand open
 * (models, shape, rating, format, prompt words and your tags); the rare ones are named chips under
 * 「更多条件」 that each add their own box, so nothing waits folded away.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { galleryModelButtons } from './ui_gallery_models.js';
import { button, sheet } from './ui_filter_sheet.js';
import { galleryTags } from './ui_content_rules.js';
import { searchSuggestions } from './ui_search_suggestions.js';
import { galleryMedia, hiddenGalleryFormats, GALLERY_IMAGE_FORMATS, GALLERY_VIDEO_FORMATS } from './gallery_filter.js';
import { ratings } from './media_visibility.js';

const KEYS = {
    modelFiles: 'gfBase', loraFiles: 'gfLoras',
    from: 'gfFrom', to: 'gfTo', shape: 'gfShape', formats: 'gfFormats',
    minWidth: 'gfWidth', maxWidth: 'gfWidth', minHeight: 'gfHeight', maxHeight: 'gfHeight',
    models: 'gfModelText', loras: 'gfLoraText', sampler: 'gfSampler', tags: 'myTags', promptTags: 'commonTags',
    positive: 'gfPositive', negative: 'gfNegative', ratings: 'markRating',
};
const names = { wide: 'gfWide', tall: 'gfTall', square: 'gfSquare' };
const lists = ['models', 'loras', 'sampler', 'positive', 'negative'];
const sizes = ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'];
// The rare conditions, each one chip that adds its box.
const EXTRA = [
    ['when', 'gfWhen', ['from', 'to']], ['size', 'gfSize', sizes],
    ['positive', 'gfPositive', ['positive']], ['negative', 'gfNegative', ['negative']],
    ['sampler', 'gfSampler', ['sampler']], ['models', 'gfModelText', ['models']], ['loras', 'gfLoraText', ['loras']],
];
export const split = value => [...new Set(value.split(/[,，]/).map(s => s.trim()).filter(Boolean))];
const day = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
export const label = (key, value) => key === 'ratings' ? t('rate_' + value) : key === 'shape' ? t(names[value]) : value.name || value;
export const field = key => sizes.includes(key) ? t(key.startsWith('min') ? 'gfMin' : 'gfMax') + ' ' + t(KEYS[key]) : t(KEYS[key]);

export function input(parent, title, value, type = 'text') {
    const box = text(parent, 'label', '', 'amb-gf-field');
    text(box, 'span', title);
    const control = text(box, 'input');
    control.type = type;
    control.value = value || '';
    control.placeholder = t(type === 'text' ? 'gfAnyText' : 'gfAny');
    return control;
}

export async function gallerySearch(data, signal) {
    const res = await fetch('/anomalous/gallery_search', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify(data),
    });
    if (!res.ok) throw Error('Gallery search ' + res.status);
    return res.json();
}

function section(parent, title) {
    const box = text(parent, 'section', '', 'amb-gf-sec');
    text(text(box, 'div', '', 'amb-gf-sec-head'), 'b', title);
    return box;
}

export function chipRow(parent, key, entries, picks, values, changed) {
    const row = text(parent, 'div', '', 'amb-gf-row');
    text(row, 'b', field(key));
    const line = text(row, 'div', '', 'amb-gf-line');
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', field(key));
    const picked = picks[key] = new Set(values[key] || []);
    const choices = new Map();
    for (const value of entries) {
        const choice = button(line, key === 'formats' ? value.toUpperCase() : label(key, value), () => {
            if (picked.has(value)) picked.delete(value);
            else picked.add(value);
            choice.setAttribute('aria-pressed', String(picked.has(value)));
            changed();
        });
        choice.setAttribute('aria-pressed', String(picked.has(value)));
        if (key === 'shape') choice.dataset.shape = value;
        if (key === 'ratings') choice.dataset.level = value;
        choices.set(value, choice);
    }
    if (key === 'formats' && entries.length > 5 && !entries.slice(4).some(v => picked.has(v))) {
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
}

/** The line that says how many pictures the current filters find, kept up to date while open. */
export function matchCount(parent, tools, signal) {
    const line = text(parent, 'span', '', 'amb-gf-count');
    line.setAttribute('role', 'status');
    const stop = tools.watch(news => {
        line.textContent = news.failed ? t('gfFailed') : news.progress ? t('gfLoading', news.progress)
            : news.total ? t('gfFound', { n: news.total }) : t('gfNone');
        line.classList.toggle('is-busy', !!news.progress);
    });
    signal.addEventListener('abort', stop, { once: true });
    return line;
}

export function filtersSheet(tools) {
    const values = tools.get();
    const view = sheet(t('gfSheetTitle'));
    const { dialog, body, foot, error, signal } = view;
    dialog.classList.add('amb-gf-filters');
    const controls = {};
    const shown = {};
    let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(now, 450); };
    const now = () => { clearTimeout(timer); timer = null; push(); };
    const modelsBox = section(body, t('gfUsedModels'));
    const selected = galleryModelButtons(modelsBox, values, sheet, { ...view, onChange: now }, (lora, message) => {
        error.textContent = t(message);
        shown[lora ? 'loras' : 'models'](true);
    });
    const picks = {};
    const look = text(body, 'section', '', 'amb-gf-sec amb-gf-rows');
    chipRow(look, 'shape', Object.keys(names), picks, values, now);
    chipRow(look, 'ratings', ratings, picks, values, now);
    const media = galleryMedia();
    const hidden = hiddenGalleryFormats();
    const formats = [...GALLERY_IMAGE_FORMATS, ...GALLERY_VIDEO_FORMATS].filter(v => {
        if (values.formats?.includes(v)) return true;
        const type = GALLERY_IMAGE_FORMATS.includes(v) ? 'image' : 'video';
        return !hidden.has(v) && (media === 'all' || media === type);
    });
    if (formats.length) chipRow(look, 'formats', formats, picks, values, now);
    galleryTags(view, picks, values, now);

    const more = section(body, t('gfMore'));
    const boxes = text(more, 'div', '', 'amb-gf-conds');
    const adds = text(more, 'div', '', 'amb-gf-line amb-gf-adds');
    let suggested;
    for (const [id, title, keys] of EXTRA) {
        const box = text(boxes, 'div', '', 'amb-gf-cond');
        box.dataset.cond = id;
        const head = text(box, 'div', '', 'amb-gf-cond-head');
        text(head, 'b', t(title));
        const add = button(adds, '+ ' + t(title), () => show(true, true), 'amb-gf-add');
        add.dataset.cond = id;
        const remove = button(head, '×', () => show(false), 'amb-gf-cond-x');
        remove.setAttribute('aria-label', t('gfRemoveCond', { name: t(title) }));
        const fields = text(box, 'div', '', 'amb-gf-fields' + (id === 'size' ? ' amb-gf-sizes' : ''));
        if (id === 'when') {
            const quick = text(box, 'div', '', 'amb-gf-line');
            box.insertBefore(quick, fields);
            for (const [days, key] of [[1, 'gfToday'], [7, 'gfWeek'], [30, 'gfMonth']]) {
                button(quick, t(key), () => {
                    const start = new Date();
                    controls.to.value = day(start);
                    start.setDate(start.getDate() + 1 - days);
                    controls.from.value = day(start);
                    now();
                });
            }
        }
        for (const key of keys) {
            const type = id === 'when' ? 'date' : id === 'size' ? 'number' : 'text';
            const single = keys.length === 1;
            const node = input(fields, single ? '' : field(key), lists.includes(key) ? values[key]?.join(', ') : values[key], type);
            if (single) {
                node.previousElementSibling.remove();
                node.setAttribute('aria-label', t(title));
                fields.classList.add('is-single');
            }
            node.name = key;
            controls[key] = node;
            if (type === 'number') Object.assign(node, { min: '1', max: '1000000' });
            node.addEventListener(type === 'date' ? 'change' : 'input', type === 'date' ? now : later, { signal });
            if (type !== 'text') continue;
            node.maxLength = 1024;
            node.autocomplete = 'off';
            if (key === 'positive' || key === 'negative') continue;
            let choices = [];
            const refresh = searchSuggestions(node, () => choices, { signal });
            node.addEventListener('focus', async () => {
                suggested ??= gallerySearch({ suggest: true }, signal);
                try {
                    const data = await suggested;
                    if (!signal.aborted) {
                        choices = data[key] || [];
                        refresh();
                    }
                } catch { suggested = null; }
            }, { signal });
        }
        function show(on, focus = false) {
            box.hidden = !on;
            add.hidden = on;
            adds.hidden = !adds.querySelector('.amb-gf-add:not([hidden])');
            if (!on && keys.some(key => controls[key].value)) {
                for (const key of keys) controls[key].value = '';
                now();
            } else if (on && focus) controls[keys[0]].focus();
        }
        shown[id] = show;
        show(keys.some(key => values[key] != null && String(values[key]) !== ''));
    }
    const reveal = control => shown[EXTRA.find(([, , keys]) => keys.includes(control.name))[0]](true);

    function push() {
        const next = { ...selected };
        error.textContent = '';
        for (const [key, control] of Object.entries(controls)) {
            const value = control.value.trim();
            if (!control.validity.valid) {
                reveal(control);
                error.textContent = control.validationMessage;
                return;
            }
            if (!value) continue;
            if (lists.includes(key)) {
                const parts = split(value);
                if (parts.length > 32 || parts.some(v => v.length > 512)) {
                    reveal(control);
                    error.textContent = t('gfTooMany');
                    return;
                }
                if (parts.length) next[key] = parts;
            } else next[key] = sizes.includes(key) ? Number(value) : value;
        }
        for (const [key, picked] of Object.entries(picks)) if (picked.size) next[key] = [...picked];
        if (next.from > next.to || next.minWidth > next.maxWidth || next.minHeight > next.maxHeight) {
            reveal(next.from > next.to ? controls.from : next.minWidth > next.maxWidth ? controls.minWidth : controls.minHeight);
            error.textContent = t('gfInvalid');
            return;
        }
        tools.apply(next);
    }
    foot.prepend(matchCount(foot, tools, signal));
    button(foot, t('gfReset'), () => {
        clearTimeout(timer);
        timer = null;
        tools.apply({});
        dialog.close();
        tools.full();
    }, 'amb-gf-right amb-gf-quiet');
    button(foot, t('gfDone'), () => dialog.close(), 'amb-gf-primary');
    body.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'search' && !e.isComposing) now(); };
    // Words still waiting for the typing pause count too.
    signal.addEventListener('abort', () => { if (timer) now(); }, { once: true });
    dialog.showModal();
}

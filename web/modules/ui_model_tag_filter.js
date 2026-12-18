/**
 * A row under the models page's type chips: the Civitai tags of the models in this category, most
 * used first, any number picked at once (a model with any of them shows). The row holds as many of the
 * top few as fit on one line (picked ones first); 「全部」 floats a searchable list of every tag beside it. Picks
 * apply at once and are forgotten when the category changes. Nothing here reads the Gallery. Models
 * scanned before AMB kept tags have none: the row then ends with 「补标签」 (ui_model_tags_fill.js).
 */
import { translate as t } from './locales_gallery.js';
import { fitChips, text } from './ui_dom.js';
import { scanIcon } from './scan_icons.js';
import { openFloat } from './ui_float_pop.js';
import { tagVeilMenu } from './ui_veil_menu.js';
import { fillButton, filling, unaskedCount } from './ui_model_tags_fill.js';

const ROW = 12;

function tags(model) {
    const values = model.metadata?.civitai_tags;
    return Array.isArray(values) ? values.filter(word => typeof word === 'string' && word.trim()) : [];
}

export function countModelTags(models) {
    const counts = new Map();
    for (const model of models) {
        const seen = new Set();
        for (const value of tags(model)) {
            const name = value.trim();
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            if (!counts.has(key)) counts.set(key, { name, key, count: 0 });
            counts.get(key).count++;
        }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function matchesModelTags(model, selected) {
    return !selected.size || tags(model).some(word => selected.has(word.trim().toLowerCase()));
}

function chip(parent, { key, name, count }, selected, onToggle) {
    const node = text(parent, 'button', '', 'anomalous-model-base-chip amb-mtag');
    node.type = 'button';
    node.title = name;
    node.setAttribute('aria-label', name);
    node.setAttribute('aria-pressed', String(selected.has(key)));
    text(node, 'span', name);
    text(node, 'span', count, 'anomalous-model-type-count');
    tagVeilMenu(node, name, 'models');
    node.onclick = () => {
        if (selected.has(key)) selected.delete(key);
        else selected.add(key);
        node.setAttribute('aria-pressed', String(selected.has(key)));
        onToggle();
    };
    return node;
}

/** Every tag, searchable, on a floating panel that stays open while the grid redraws under it. */
function openAll(anchor, counts, selected, onToggle) {
    openFloat(anchor, pop => {
        const input = text(pop, 'input', '', 'amb-tag-search');
        input.type = 'search';
        input.autocomplete = 'off';
        input.placeholder = t('tagSearch');
        input.setAttribute('aria-label', input.placeholder);
        const list = text(pop, 'div', '', 'amb-mtag-all');
        const render = () => {
            const query = input.value.trim().toLowerCase();
            const found = counts.filter(item => item.key.includes(query));
            list.replaceChildren();
            if (!found.length) text(list, 'small', t('tagsNone'), 'amb-tags-empty');
            for (const item of found.slice(0, 200)) chip(list, item, selected, onToggle);
        };
        input.oninput = render;
        render();
    }, { className: 'amb-mtag-pop', label: t('gfModelTags') });
}

export function modelTagFilter(owner, bar, scope) {
    if (owner.modelTagScope !== scope) {
        owner.modelTagSelection = new Set();
        owner.modelTagScope = scope;
    }
    const selected = owner.modelTagSelection;
    const counts = countModelTags(owner.models);
    const unasked = unaskedCount(owner.models);
    const busy = filling(owner.currentType);
    if (!counts.length && !selected.size && !unasked && !busy) return selected;
    let timer;
    // Several quick picks make one reload; the floating list stays put meanwhile.
    const reload = () => {
        clearTimeout(timer);
        timer = setTimeout(() => owner.loadModels(), 160);
    };
    const row = document.createElement('div');
    row.className = 'amb-mtag-row';
    row.setAttribute('role', 'toolbar');
    row.setAttribute('aria-label', t('gfModelTags'));
    row.appendChild(scanIcon('name', 'anomalous-model-bar-lead')).title = t('gfModelTags');
    const strip = text(row, 'div', '', 'amb-mtag-strip');
    if (!counts.length) text(strip, 'small', t('modelTagsNone'), 'amb-mtag-none');
    const first = [...counts.filter(item => selected.has(item.key)), ...counts.filter(item => !selected.has(item.key))].slice(0, ROW);
    for (const item of first) chip(strip, item, selected, reload);
    if (counts.length) {
        // 「全部」 stays while any tag is off the row; when every one fits it goes.
        const all = text(row, 'button', t('modelTagsAll', { n: counts.length }), 'anomalous-model-base-chip amb-mtag-more');
        all.type = 'button';
        all.setAttribute('aria-haspopup', 'dialog');
        all.onclick = () => openAll(all, counts, selected, reload);
        fitChips(strip, row, {
            before: () => { all.hidden = false; },
            after: shown => { all.hidden = shown >= counts.length; },
        });
    }
    if (selected.size) {
        const clear = text(row, 'button', t('modelTagsClear', { n: selected.size }), 'anomalous-model-base-chip amb-mtag-clear');
        clear.type = 'button';
        clear.onclick = () => {
            selected.clear();
            owner.loadModels();
        };
    }
    if (unasked || busy) fillButton(owner, row, owner.currentType, unasked);
    bar.after(row);
    return selected;
}

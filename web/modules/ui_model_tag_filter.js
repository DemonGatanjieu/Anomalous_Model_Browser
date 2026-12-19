/**
 * A row under the models page's type chips: the Civitai tags of the models in this category.
 * Smart ranking (`model_tag_rank.js`) keeps redundant structural tags (`base model`, `sdxl`…),
 * overly universal words (>=80%) and long-tail singletons out of the top strip while keeping every
 * raw tag searchable inside 「全部」. Visibility follows the user's `tagBar` preference (`auto` /
 * `show` / `hide` in `model_display_prefs.js`). Models scanned before AMB kept tags show 「补标签」.
 */
import { translate as t } from './locales_gallery.js';
import { fitChips, text } from './ui_dom.js';
import { scanIcon } from './scan_icons.js';
import { openFloat } from './ui_float_pop.js';
import { tagVeilMenu } from './ui_veil_menu.js';
import { fillButton, filling, unaskedCount } from './ui_model_tags_fill.js';
import { modelDisplayPrefs } from './model_display_prefs.js';
import {
    countModelTags, modelTagsOf, orderAllModelTags, selectFeaturedModelTags, shouldShowTagRow,
} from './model_tag_rank.js';

export { countModelTags };

const ROW = 12;

export function matchesModelTags(model, selected) {
    return !selected.size || modelTagsOf(model).some(word => selected.has(word.toLowerCase()));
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
    const ordered = orderAllModelTags(counts, selected);
    openFloat(anchor, pop => {
        const input = text(pop, 'input', '', 'amb-tag-search');
        input.type = 'search';
        input.autocomplete = 'off';
        input.placeholder = t('tagSearch');
        input.setAttribute('aria-label', input.placeholder);
        const list = text(pop, 'div', '', 'amb-mtag-all');
        const render = () => {
            const query = input.value.trim().toLowerCase();
            const found = ordered.filter(item => item.key.includes(query));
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
    const mode = modelDisplayPrefs().tagBar;
    if (mode === 'hide') {
        selected.clear();
        return selected;
    }
    const counts = countModelTags(owner.models);
    const { featured, useful } = selectFeaturedModelTags(owner.models, { selected, counts, limit: ROW });
    const unasked = unaskedCount(owner.models);
    const busy = filling(owner.currentType);
    const show = shouldShowTagRow({
        mode,
        totalModels: owner.models?.length || 0,
        usefulCount: useful.length,
        totalTags: counts.length,
        selectedCount: selected.size,
        unasked,
        busy,
    });
    if (!show) return selected;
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
    else if (!featured.length) text(strip, 'small', t('modelTagsFiltered'), 'amb-mtag-none');
    for (const item of featured) chip(strip, item, selected, reload);
    if (counts.length) {
        // 「全部」 stays while any tag is off the row; when every one fits it goes.
        const all = text(row, 'button', t('modelTagsAll', { n: counts.length }), 'anomalous-model-base-chip amb-mtag-more');
        all.type = 'button';
        all.setAttribute('aria-haspopup', 'dialog');
        all.onclick = () => openAll(all, counts, selected, reload);
        fitChips(strip, row, {
            before: () => { all.hidden = false; },
            after: shown => { all.hidden = shown >= counts.length && featured.length >= counts.length; },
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

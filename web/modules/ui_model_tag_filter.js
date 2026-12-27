/**
 * The 「C 站标签」 part of the models page's filter panel (ui_model_filter.js): the Civitai tags of the
 * models listed, the telling ones first (model_tag_rank.js), the rest behind 「全部」. Those that only repeat
 * the type or the base model ("lora", "moss image") have their chips on the page already: only the search finds them.
 * Picks are `state.tags` (model_filter.js). Models scanned before AMB kept tags show 「补标签」 here.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { tagVeilMenu } from './ui_veil_menu.js';
import { fillButton, filling, unaskedCount } from './ui_model_tags_fill.js';
import { browsableModelTags, countModelTags, selectFeaturedModelTags } from './model_tag_rank.js';

const FIRST = 10;
const MOST = 200;

/** Adds the part to `pop`; `changed()` after a pick, `close()` closes the panel. Returns `sync(pool)`, which draws it for the models of `pool`. */
export function modelTagSection(pop, owner, state, { changed, close }) {
    const section = text(pop, 'section', '', 'amb-mfilter-sec amb-mfilter-tags');
    const head = text(section, 'div', '', 'amb-mfilter-tags-head');
    text(head, 'span', t('gfModelTags'), 'amb-mfilter-label');
    const fill = text(head, 'span', '');
    const input = text(section, 'input', '', 'amb-tag-search');
    input.type = 'search';
    input.autocomplete = 'off';
    input.placeholder = t('tagSearch');
    input.setAttribute('aria-label', input.placeholder);
    const list = text(section, 'div', '', 'amb-mfilter-chips');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', t('gfModelTags'));
    let models = [];
    let whole = false;

    const chip = ({ key, name, count }) => {
        const node = text(list, 'button', '', 'amb-mfilter-chip amb-mtag');
        node.type = 'button';
        node.title = name;
        node.setAttribute('aria-pressed', String(state.tags.has(key)));
        text(node, 'span', name);
        text(node, 'span', count, 'amb-mfilter-chip-count');
        // Right-click: hide or blur by this tag. The menu lies under the panel, which gives way to it.
        tagVeilMenu(node, name, 'models');
        node.addEventListener('contextmenu', event => { if (event.defaultPrevented) close(); });
        node.onclick = () => {
            if (state.tags.has(key)) state.tags.delete(key);
            else state.tags.add(key);
            changed();
        };
    };
    const draw = () => {
        const counts = countModelTags(models);
        const browsable = browsableModelTags(counts);
        const unasked = unaskedCount(owner.models || []);
        const query = input.value.trim().toLowerCase();
        section.hidden = !browsable.length && !state.tags.size && !unasked;
        input.hidden = counts.length <= FIRST;
        fill.replaceChildren();
        if (unasked || filling(owner.currentType)) fillButton(owner, fill, owner.currentType, unasked);
        const { featured } = selectFeaturedModelTags(models, { counts, limit: FIRST });
        const shown = query ? counts.filter(item => item.key.includes(query))
            : whole ? browsable : featured.length ? featured : browsable.slice(0, FIRST);
        // A tag picked from the search or before stays in sight, also when the other filters leave it none.
        const picked = query ? [] : [...state.tags].filter(key => !shown.some(item => item.key === key))
            .map(key => counts.find(item => item.key === key) || { key, name: key, count: 0 });
        list.replaceChildren();
        for (const item of [...picked, ...shown.slice(0, MOST)]) chip(item);
        if (!list.childElementCount) text(list, 'small', t(query ? 'tagsNone' : 'modelTagsNone'), 'amb-tags-empty');
        if (query || whole || shown.length >= browsable.length) return;
        const more = text(list, 'button', t('modelTagsAll', { n: browsable.length }), 'amb-mfilter-chip amb-mtag-more');
        more.type = 'button';
        more.onclick = () => {
            whole = true;
            draw();
            list.querySelector('button')?.focus({ preventScroll: true });
        };
    };
    input.oninput = draw;
    return pool => {
        models = pool || [];
        draw();
    };
}

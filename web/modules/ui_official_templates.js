/**
 * The ComfyUI templates tab of the examples window (ui_recipe_examples.js): ComfyUI's own templates installed
 * here (official_templates.js), searched as one types (250 ms after the last key), by category (as the list
 * names them), "Only ready to run" and "Hide paid API templates" (on at first). Each card shows the template's
 * picture (a quiet placeholder when it has none), its name, a line of what it does and whether it runs here:
 * ready, missing models, missing nodes or a paid API. A card opens its details (ui_official_template_detail.js)
 * in place of the list, which keeps its place for "← All templates". Thirty at a time, "Show more" for the next;
 * a newer search drops the answer of an older one.
 */

import { resolveLocale, translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { TEMPLATE_PAGE, listTemplates } from './official_templates.js';
import { showTemplateDetail } from './ui_official_template_detail.js';

const SEARCH_MS = 250;
const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';
const lang = () => (resolveLocale() === 'zh' ? 'zh' : 'en');

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** The status mark of a template: a coloured dot and its word. */
export function statusBadge(status) {
    const badge = el('span', `anomalous-tpl-badge is-${status}`, t(`tplStatus_${status}`));
    badge.title = t(`tplStatusHint_${status}`);
    return badge;
}

/** A template's picture, or a quiet placeholder when it has none (no broken-picture mark). */
export function templateThumb(item, className = 'anomalous-tpl-thumb') {
    const box = el('span', className);
    const placeholder = () => {
        box.classList.add('is-empty');
        box.replaceChildren(icon('blocks', 30));
    };
    if (!item.thumb) {
        placeholder();
        return box;
    }
    const img = el('img');
    Object.assign(img, { alt: '', loading: 'lazy', decoding: 'async', src: item.thumb });
    img.onerror = placeholder;
    box.append(img);
    return box;
}

/** A labelled switch for one of the list's two filters. */
function filterSwitch(label, checked, onChange) {
    const wrap = el('label', 'anomalous-tpl-switch');
    const input = el('input');
    Object.assign(input, { type: 'checkbox', checked });
    input.setAttribute('role', 'switch');
    input.onchange = () => onChange(input.checked);
    wrap.append(input, el('span', '', label));
    return wrap;
}

/**
 * The tab's content: `node` to show, `start()` reads the first page, `open(item)` goes to a template's details. `owner`: AMB's window; `closeAll()` closes
 * the examples window and AMB's (a template opened on the canvas); `scope`: the window's (createViewScope).
 */
export function templatesPanel(owner, { closeAll, scope }) {
    const state = { q: '', category: '', onlyRunnable: false, hidePaid: true, items: [], total: 0, categories: [], asked: 0 };
    let controller = null;
    let timer = 0;
    const node = el('div', 'anomalous-tpl');
    const listView = el('div', 'anomalous-tpl-list');
    const detailView = el('div', 'anomalous-tpl-detail-view');
    detailView.hidden = true;

    const search = el('input', 'anomalous-tpl-search');
    Object.assign(search, { type: 'search', placeholder: t('tplSearchPlaceholder'), spellcheck: false });
    search.setAttribute('aria-label', t('tplSearchLabel'));
    search.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            state.q = search.value.trim();
            void load(true);
        }, SEARCH_MS);
    };
    scope.onDispose(() => clearTimeout(timer));
    const tools = el('div', 'anomalous-tpl-tools');
    tools.append(search,
        filterSwitch(t('tplOnlyRunnable'), state.onlyRunnable, (on) => { state.onlyRunnable = on; void load(true); }),
        filterSwitch(t('tplHidePaid'), state.hidePaid, (on) => { state.hidePaid = on; void load(true); }));
    const cats = el('div', 'anomalous-tpl-cats');
    const count = el('p', 'anomalous-tpl-count');
    count.setAttribute('role', 'status');
    const grid = el('div', 'anomalous-tpl-grid');
    grid.setAttribute('role', 'list');
    const more = button('anomalous-tpl-more', '', () => void load(false));
    more.hidden = true;
    listView.append(tools, cats, count, grid, more);
    node.append(listView, detailView);

    function drawCats() {
        const all = [{ id: '', title: { zh: t('tplAll'), en: t('tplAll') } }, ...state.categories];
        cats.replaceChildren(...all.map((category) => {
            const pill = button('anomalous-tpl-cat', words(category.title) || category.id, () => {
                if (state.category === category.id) return;
                state.category = category.id;
                drawCats();
                void load(true);
            });
            pill.setAttribute('aria-pressed', String(state.category === category.id));
            return pill;
        }));
    }

    function card(item) {
        const open = button('anomalous-tpl-card', '', () => openDetail(item));
        open.setAttribute('role', 'listitem');
        const text = el('span', 'anomalous-tpl-card-words');
        text.append(el('span', 'anomalous-tpl-card-title', item.display_title || item.name));
        if (item.display_description) text.append(el('span', 'anomalous-tpl-card-desc', item.display_description));
        const tags = words(item.tags);
        if (Array.isArray(tags) && tags.length) text.append(el('span', 'anomalous-tpl-card-tags', tags.slice(0, 3).join(' · ')));
        open.title = item.display_title || item.name;
        open.append(templateThumb(item), statusBadge(item.status), text);
        return open;
    }

    function drawList() {
        grid.replaceChildren(...state.items.map(card));
        count.textContent = state.total ? t('tplCount', { count: state.total })
            : t(state.q || state.category || state.onlyRunnable ? 'tplNoMatch' : 'tplNone');
        more.hidden = state.items.length >= state.total;
        more.textContent = t('tplMore', { count: Math.min(TEMPLATE_PAGE, state.total - state.items.length) });
    }

    /** The first page again (`fresh`: a filter changed) or the next one; a newer request wins. */
    async function load(fresh) {
        controller?.abort();
        controller = new AbortController();
        const mine = ++state.asked;
        const offset = fresh ? 0 : state.items.length;
        if (fresh) count.textContent = t('tplLoading');
        more.disabled = true;
        try {
            const data = await listTemplates({ ...state, lang: lang(), offset }, AbortSignal.any([controller.signal, scope.signal]));
            if (mine !== state.asked) return;
            if (!data.available) {
                count.textContent = t('tplNotInstalled');
                grid.replaceChildren();
                more.hidden = true;
                return;
            }
            if (!state.categories.length) {
                state.categories = data.categories || [];
                drawCats();
            }
            state.items = fresh ? data.items || [] : [...state.items, ...(data.items || [])];
            state.total = data.total || 0;
            drawList();
        } catch (error) {
            if (error.name === 'AbortError' || mine !== state.asked) return;
            count.textContent = t('tplLoadFailed', { error: error.message });
        } finally {
            if (mine === state.asked) more.disabled = false;
        }
    }

    function openDetail(item) {
        const top = listView.closest('.anomalous-ai-connect-dialog')?.scrollTop || 0;
        listView.hidden = true;
        detailView.hidden = false;
        showTemplateDetail(detailView, {
            owner, item, scope, closeAll,
            onBack: () => {
                detailView.hidden = true;
                detailView.replaceChildren();
                listView.hidden = false;
                const dialog = listView.closest('.anomalous-ai-connect-dialog');
                if (dialog) dialog.scrollTop = top;
            },
        });
        listView.closest('.anomalous-ai-connect-dialog')?.scrollTo?.({ top: 0 });
    }

    drawCats();
    return { node, start: () => load(true), open: openDetail };
}

/** One local tag browser for Gallery filtering and bulk rule selection. */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button } from './ui_filter_sheet.js';
import { assignTerm, levels, localRead, ruleLevel, ruleSession } from './ui_rule_state.js';

export function tagBrowser(view, picks, { manage, bulk = false } = {}) {
    const { body, signal, error } = view;
    const box = text(body, 'div', '', 'amb-tags');
    const head = text(box, 'div', '', 'amb-gf-line');
    if (!bulk) text(head, 'b', t('markTags'));
    const field = text(head, 'input', '', 'amb-tag-search');
    field.type = 'search';
    field.autocomplete = 'off';
    field.placeholder = t('tagSearch');
    field.setAttribute('aria-label', field.placeholder);
    if (manage) button(head, t('manageShort'), manage, 'amb-text-btn');
    const info = text(box, 'small', t('tagReading'));
    const area = text(box, 'div', '', 'amb-tag-area');
    const actions = text(box, 'div', '', 'amb-gf-line amb-tag-actions');
    let state, data, active, cursor, timer, loading = false;
    const save = ruleSession(view, next => { state = next; draw(); });

    function group(key) {
        const prompt = key === 'promptTags';
        const selected = picks[key];
        const options = new Map(data[key]);
        const words = new Set([...selected, ...options.keys()]);
        if (!words.size && !prompt) return;
        const section = text(area, 'div', '', 'amb-tag-group');
        section.dataset.group = key;
        const heading = text(section, 'small', t(prompt ? 'commonTags' : 'myTags'));
        if (selected.size) heading.textContent += ' · ' + selected.size;
        if (!words.size) text(section, 'small', t('tagsEmpty'));
        const chips = text(section, 'div', '', 'amb-tag-list');
        for (const word of words) {
            const item = text(chips, 'span', '', 'amb-tag-item');
            const level = prompt && ruleLevel(state, word);
            const pick = button(item, '', () => {
                if (selected.has(word)) selected.delete(word);
                else if (selected.size >= (bulk ? 512 : 32)) {
                    error.textContent = t('tagLimit', { n: bulk ? 512 : 32 });
                    return;
                } else selected.add(word);
                error.textContent = '';
                pick.setAttribute('aria-pressed', String(selected.has(word)));
                heading.textContent = t(prompt ? 'commonTags' : 'myTags') + (selected.size ? ' · ' + selected.size : '');
            }, 'amb-tag-choice');
            pick.title = word;
            pick.setAttribute('aria-label', word);
            pick.setAttribute('aria-pressed', String(selected.has(word)));
            text(pick, 'span', word);
            if (options.has(word)) text(pick, 'small', options.get(word));
            if (level) item.dataset.level = level;
            if (!prompt || bulk) continue;
            const edit = button(item, level ? t('rate_' + level) : '⋯', () => {
                active = active === word ? null : word;
                drawActions();
            }, 'amb-word-action');
            edit.disabled = !state;
            edit.title = t('ruleFor', { word });
            edit.setAttribute('aria-label', edit.title);
        }
    }
    function drawActions() {
        actions.replaceChildren();
        if (!active || !state) return;
        const word = active;
        const current = ruleLevel(state, word);
        text(actions, 'b', word);
        for (const level of [...levels, ...(current ? [''] : [])]) {
            const set = button(actions, t(level ? 'rate_' + level : 'removeRule'), async () => {
                active = null;
                if (!await save((config, base) => assignTerm(config, base, word, level))) drawActions();
            });
            set.disabled = current === level;
        }
        button(actions, '×', () => { active = null; drawActions(); }, 'amb-text-btn').ariaLabel = t('gfCancel');
        actions.scrollIntoView({ block: 'nearest' });
    }
    function draw() {
        if (!data) return;
        area.replaceChildren();
        group('promptTags');
        if (!bulk) group('tags');
        drawActions();
    }
    async function query() {
        if (loading) return;
        loading = true;
        try {
            for (;;) {
                const query = field.value;
                const result = await localRead('gallery_tags', { cursor, query }, signal);
                if (signal.aborted) return;
                cursor = result.cursor;
                if (result.progress) {
                    info.textContent = t('gfLoading', result.progress);
                    continue;
                }
                if (query !== field.value) continue;
                data = result;
                info.textContent = '';
                draw();
                return;
            }
        } catch (e) {
            if (!signal.aborted) info.textContent = t(e.message === '403' ? 'rulesLocal' : 'rulesError');
        } finally { loading = false; }
    }
    field.oninput = () => {
        active = null;
        actions.replaceChildren();
        clearTimeout(timer);
        timer = setTimeout(query, 180);
    };
    field.onkeydown = e => {
        if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); }
    };
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    void query();
    return save;
}

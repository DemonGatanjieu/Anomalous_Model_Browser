/**
 * The words of the Gallery's positive prompts and your own tags, counted per picture. In Filters a
 * click picks a word (`onPick` hears it); with 「设分级」 on a click
 * opens the rating menu beside the word instead. The list grows in place, never inside a second scroll
 * box. `quick` is the small filter panel's version: the most used words, no search and no rating.
 * The editor supplies its own save queue, level and scope. Model picks use only local Civitai tags.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button } from './ui_filter_sheet.js';
import { assignTerm, localRead, openRuleMenu, ruleLevel, ruleSession, rulesFor } from './ui_rule_state.js';
import { tagVeilMenu } from './ui_veil_menu.js';

const FIRST = 24;
const QUICK = 12;
const MAX_PICKS = 32;

export function tagBrowser(view, picks, { parent = view.body, manage, editor, quick = false, onPick } = {}) {
    const { signal, error } = view;
    const rateOnly = !!editor;
    const models = editor?.scope === 'models';
    const box = text(parent, 'section', '', 'amb-tags' + (rateOnly ? '' : ' amb-gf-sec') + (quick ? ' is-quick' : ''));
    let rating = rateOnly;
    let toggle = null;
    if (!rateOnly && !quick) {
        const head = text(box, 'div', '', 'amb-gf-sec-head');
        text(head, 'b', t('tagTitle'));
        toggle = button(head, t('rateMode'), () => {
            rating = !rating;
            toggle.setAttribute('aria-pressed', String(rating));
            draw();
        }, 'amb-tag-rate');
        toggle.setAttribute('aria-pressed', 'false');
        toggle.title = t('rateModeTip');
        if (manage) button(head, t('allRules'), manage, 'amb-text-btn');
    }
    const field = quick ? { value: '' } : text(box, 'input', '', 'amb-tag-search');
    if (!quick) {
        field.type = 'search';
        field.autocomplete = 'off';
        field.placeholder = t('tagSearch');
        field.setAttribute('aria-label', field.placeholder);
    }
    const info = text(box, 'small', t(models ? 'gfReading' : 'tagReading'), 'amb-tags-info');
    info.setAttribute('role', 'status');
    const area = text(box, 'div', '', 'amb-tag-area');
    let state, data, cursor, timer, loading = false, all = false;
    const save = editor?.save || ruleSession(view, next => { state = rulesFor(next, 'gallery'); draw(); });
    const more = manage ? [{ label: t('allRules'), run: manage }] : [];

    function group(key) {
        const prompt = key !== 'tags';
        const selected = picks[key] || new Set();
        const options = new Map(data[key] || []);
        const words = [...new Set([...selected, ...options.keys()])];
        if (!words.length && !prompt) return;
        const section = text(area, 'div', '', 'amb-tag-group');
        section.dataset.group = key;
        const heading = rateOnly ? null : text(section, 'small', '', 'amb-tag-heading');
        const count = () => {
            if (heading) heading.textContent = t(prompt ? 'commonTags' : 'myTags') + (selected.size ? ' · ' + t('markCount', { n: selected.size }) : '');
        };
        count();
        if (!words.length) return void text(section, 'small', t(field.value.trim() ? 'tagsNone' : models ? 'ruleNoTags' : 'tagsEmpty'), 'amb-tags-empty');
        const chips = text(section, 'div', '', 'amb-tag-list');
        const shown = all || field.value.trim() ? words : words.slice(0, quick ? QUICK : FIRST);
        for (const word of shown) {
            const level = prompt ? ruleLevel(state, word) : '';
            const rate = rating && prompt;
            const target = editor?.level();
            const here = level === target;
            const chip = button(chips, '', () => {
                if (editor) return void save((config, base) => assignTerm(config, base, word, here ? '' : target));
                if (rate) return openRuleMenu(chip, word, state, save, more);
                if (selected.has(word)) selected.delete(word);
                else if (selected.size >= MAX_PICKS) return void (error.textContent = t('tagLimit', { n: MAX_PICKS }));
                else selected.add(word);
                error.textContent = '';
                chip.setAttribute('aria-pressed', String(selected.has(word)));
                count();
                onPick?.();
            }, 'amb-tag-chip');
            chip.setAttribute('aria-label', word);
            chip.title = level ? word + ' · ' + t('rate_' + level) : word;
            if (level) chip.dataset.level = level;
            if (editor) {
                chip.disabled = !state;
                chip.setAttribute('aria-pressed', String(here));
            } else if (rate) {
                chip.setAttribute('aria-haspopup', 'menu');
                chip.disabled = !state;
                chip.classList.toggle('is-picked', selected.has(word));
            } else chip.setAttribute('aria-pressed', String(selected.has(word)));
            text(chip, 'span', word);
            if (options.has(word)) text(chip, 'small', options.get(word));
            if (!prompt) tagVeilMenu(chip, word, 'gallery'); // your own tags: right-click hides or blurs every picture with it
        }
        if (shown.length < words.length) {
            button(chips, t('tagsMore', { n: words.length }), () => { all = true; draw(); }, 'amb-tag-more');
        }
    }
    function draw() {
        if (!data) return;
        box.classList.toggle('is-rating', rating);
        info.textContent = rating && !rateOnly ? t('rateHint') : '';
        area.replaceChildren();
        group(models ? 'modelTags' : 'promptTags');
        if (!rateOnly) group('tags');
    }
    let modelTags;
    async function query() {
        if (loading) return;
        loading = true;
        try {
            if (models) {
                if (!modelTags) {
                    const response = await fetch('/anomalous/media_veils/tags?scope=models', { signal });
                    if (!response.ok) throw Error(String(response.status));
                    modelTags = (await response.json()).common;
                }
                if (signal.aborted) return;
                const filter = field.value.trim().toLowerCase().replace(/_/g, ' ');
                data = { modelTags: modelTags.filter(([tag]) => tag.includes(filter)) };
                return draw();
            }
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
                draw();
                return;
            }
        } catch (e) {
            if (!signal.aborted) info.textContent = t(e.message === '403' ? 'rulesLocal' : 'rulesError');
        } finally { loading = false; }
    }
    if (!quick) field.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(query, 180);
    };
    if (!quick) field.onkeydown = e => {
        if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); }
    };
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    void query();
    return next => { state = next; draw(); };
}

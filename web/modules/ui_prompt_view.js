/**
 * How prompt words are shown: as tags or as the whole text, and in which language each tag's meaning stands under it
 * (prompt_gloss.js; none by default). One choice for the Prompts page and a combo's prompt (ui_prompt_box_editor.js
 * reads it), remembered in this browser.
 */

import { translate as t } from './locales.js';
import { GLOSS_LANGUAGES } from './prompt_gloss.js';
import { button, el } from './ui_dom.js';

const PREFS_KEY = 'anomalous_prompt_studio_prefs';

/** { view: 'tags' | 'text', glossLang, tab } as last chosen; `tab` is the Prompts page's list of words to add. */
export function loadPromptPrefs() {
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
        // An older switch kept only "Chinese on".
        const lang = saved.glossLang ?? (saved.gloss === true ? 'zh-CN' : '');
        return { view: saved.view === 'text' ? 'text' : 'tags', glossLang: GLOSS_LANGUAGES.some(([code]) => code === lang) ? lang : '',
            tab: ['model', 'saved', 'presets'].includes(saved.tab) ? saved.tab : '' };
    } catch {
        return { view: 'tags', glossLang: '', tab: '' };
    }
}

export function savePromptPrefs({ view, glossLang, tab }) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ view, glossLang, tab })); } catch { /* remembered for this visit only */ }
}

/** The two controls for `prefs`: [the tags / text switch, the meanings' language]. A change is kept, then `onChange()`. */
export function createPromptView(prefs, onChange) {
    const viewSwitch = el('div', 'anomalous-ps-switch');
    viewSwitch.setAttribute('role', 'group');
    viewSwitch.title = t('promptStudioViewHint');
    const changed = () => {
        savePromptPrefs(prefs);
        draw();
        onChange();
    };
    const viewButtons = ['tags', 'text'].map(mode => {
        const item = button('anomalous-ps-switch-btn', t(mode === 'tags' ? 'promptStudioViewTags' : 'promptStudioViewText'), () => {
            prefs.view = mode;
            changed();
        });
        item.dataset.mode = mode;
        return item;
    });
    viewSwitch.append(...viewButtons);

    const glossPicker = el('select', 'anomalous-ps-gloss');
    glossPicker.title = t('promptStudioGlossHint');
    glossPicker.setAttribute('aria-label', t('promptStudioGlossHint'));
    glossPicker.append(new Option(t('promptStudioGlossOff'), ''),
        ...GLOSS_LANGUAGES.map(([code, name]) => new Option(t('promptStudioGlossIn', { language: name }), code)));
    glossPicker.onchange = () => {
        prefs.glossLang = glossPicker.value;
        changed();
    };

    function draw() {
        for (const item of viewButtons) item.classList.toggle('is-active', item.dataset.mode === prefs.view);
        glossPicker.value = prefs.glossLang;
        glossPicker.classList.toggle('is-active', Boolean(prefs.glossLang));
    }
    draw();
    return [viewSwitch, glossPicker];
}

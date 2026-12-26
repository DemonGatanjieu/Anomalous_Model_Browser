/**
 * Prompt Studio's column of words to add, one list at a time behind three tabs: "This model" (the packs of the
 * canvas's main model and LoRAs, ui_prompt_model_words.js), "Mine" (the prompts saved) and "Common" (three ready
 * ones; both ui_prompt_source_deck.js). It opens at the tab last picked (remembered in this browser), at first at
 * the model when the canvas has one. A card opened as a reference takes the column's place (ui_prompt_reference.js).
 */

import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';
import { createModelWords } from './ui_prompt_model_words.js';
import { createPromptSourceDeck } from './ui_prompt_source_deck.js';

const TABS = [['model', 'promptTabModel'], ['saved', 'promptDeckSaved'], ['presets', 'promptDeckPresets']];

/**
 * Fills `parent`. `target` is the prompt side (ui_prompt_target.js), `prefs` the studio's { tab }, kept by
 * `savePrefs()`; `onPick(card)` and `onAdd(card)` as the cards call them. Returns { element, sync(), setOpen(id) }.
 */
export function createPromptMaterials(parent, { drawer, scope, target, prefs, savePrefs, onPick, onAdd }) {
    const element = el('section', 'anomalous-ps-deck');
    const tabs = el('div', 'anomalous-ps-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', t('promptTabs'));
    element.append(tabs);
    parent.append(element);
    const words = createModelWords(scope, { target, onWords: map => target.markWords(map) });
    const deck = createPromptSourceDeck(element, drawer, scope, { onPick, onAdd, onWanted: () => show('saved') });
    element.append(words.element);

    const items = TABS.map(([key, label]) => {
        const item = button('anomalous-ps-tab', t(label), () => {
            prefs.tab = key;
            savePrefs();
            show(key);
        });
        item.dataset.tab = key;
        return item;
    });
    tabs.append(...items);

    function show(key) {
        for (const item of items) item.setAttribute('aria-pressed', String(item.dataset.tab === key));
        words.element.hidden = key !== 'model';
        deck.show(key === 'model' ? null : key);
    }
    show(deck.wanted() ? 'saved' : prefs.tab || (words.any() ? 'model' : 'presets'));
    return { element, sync: deck.sync, setOpen: deck.setOpen };
}

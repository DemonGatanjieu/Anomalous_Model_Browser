/**
 * Prompt Studio's column of words to add, one list at a time behind three tabs: "This model" (the packs of the
 * canvas's main model and LoRAs, ui_prompt_model_words.js), "Mine" (the prompts saved) and "Common" (three ready
 * ones; both ui_prompt_source_deck.js). It opens at the tab last picked (remembered in this browser), at first at
 * the model when the canvas has one. Where the studio is narrow (21-prompt-studio.css) the column is one row under
 * the boxes instead: the models' covers (ui_prompt_model_covers.js), "Mine" and "Common"; a press opens that one
 * model's packs, or that list, over the row, another folds it. A card opened as a reference takes the column's place
 * (ui_prompt_reference.js).
 */

import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';
import { createModelWords } from './ui_prompt_model_words.js';
import { createPromptSourceDeck } from './ui_prompt_source_deck.js';

const TABS = [['model', 'promptTabModel'], ['saved', 'promptDeckSaved'], ['presets', 'promptDeckPresets']];

/**
 * Fills `parent`. `target` is the prompt side (ui_prompt_target.js), `prefs` the studio's { tab }, kept by
 * `savePrefs()`; `onPick(card)` and `onAdd(card)` as the cards call them. Returns { element, sync() }.
 */
export function createPromptMaterials(parent, { drawer, scope, target, prefs, savePrefs, onPick, onAdd }) {
    const element = el('section', 'anomalous-ps-deck');
    const tabs = el('div', 'anomalous-ps-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', t('promptTabs'));
    element.append(tabs);
    parent.append(element);
    const words = createModelWords(scope, { target, onPacks: packs => target.markPacks(packs), onPick: toggle });
    const deck = createPromptSourceDeck(element, drawer, scope, { onPick, onAdd, onWanted: () => unfold('saved') });
    // The row, at the foot: what it opens comes over it, so it stays where it was pressed.
    const shelf = el('div', 'anomalous-ps-shelf');
    shelf.setAttribute('role', 'group');
    shelf.setAttribute('aria-label', t('promptTabs'));
    const lists = el('div', 'anomalous-ps-shelf-lists');
    const listItems = TABS.filter(([key]) => key !== 'model').map(([key, label]) => {
        const item = button('anomalous-ps-mini', t(label), () => toggle(key));
        item.dataset.tab = key;
        return item;
    });
    lists.append(...listItems);
    shelf.append(words.covers, lists);
    element.append(words.element, shelf);
    let opened = ''; // what the row has open: a list, or a model's key; '' for nothing

    const items = TABS.map(([key, label]) => {
        const item = button('anomalous-ps-tab', t(label), () => {
            prefs.tab = key;
            savePrefs();
            show(key);
            unfold('');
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

    /** Opens `what` over the row, '' folds it; in the column a list opened this way is the one shown too. */
    function unfold(what) {
        opened = what;
        const list = listItems.some(item => item.dataset.tab === what);
        if (what) show(list ? what : 'model');
        element.classList.toggle('is-open', Boolean(what));
        words.pick(list ? '' : what);
        for (const item of listItems) item.setAttribute('aria-expanded', String(item.dataset.tab === what));
    }
    function toggle(what) {
        unfold(what === opened ? '' : what);
    }

    show(prefs.tab || (words.any() ? 'model' : 'presets'));
    unfold(deck.wanted() ? 'saved' : '');
    return { element, sync: deck.sync };
}

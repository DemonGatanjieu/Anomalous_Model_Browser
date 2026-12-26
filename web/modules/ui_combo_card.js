/**
 * One ingredient of a combo in its editor, as a card: its cover large, what it is for, its name, what there is to say of
 * it and what can be done; a press anywhere but on a button does the first action. The models of both kinds of combo
 * (ui_combo_models.js, ui_combo_structure.js) and the picture a combo was kept from (ui_combo_head.js).
 */

import { translate as t } from './locales.js';
import { modelIndex, modelInFolder } from './model_names.js';
import { fillCover, ingredientName, shortType } from './ui_combo_recipe.js';
import { button, el } from './ui_dom.js';

/** `cover` fills the frame, `lines` are elements under the name, `actions` [{ label, title, run }]; `onPress` when not the first of them. */
export function comboCard({ label, name, cover, lines = [], actions = [], onPress = actions[0]?.run }) {
    const card = el('article', 'amb-combo-item');
    const thumb = el('div', 'amb-combo-thumb');
    cover(thumb);
    const copy = el('div', 'amb-combo-item-copy');
    copy.append(el('span', 'amb-combo-item-label', label), name, ...lines);
    const row = el('div', 'amb-combo-item-actions');
    row.append(...actions.map(action => button('anomalous-node-btn', action.label, action.run, action.title)));
    if (actions.length) copy.append(row);
    if (onPress) {
        card.classList.add('is-pickable');
        card.onclick = (event) => { if (!event.target.closest('button')) onPress(); };
    }
    card.append(thumb, copy);
    return card;
}

/**
 * A model's card. `value` is its path, `folder` its models folder, `meta` what the combo kept of it, `cover` the cover
 * it had (else the one it has here). A model this computer lacks says so.
 */
export function modelCard({ label, value, folder, meta, cover, lines = [], ...rest }) {
    const missing = el('span', 'amb-combo-item-missing', t('readingModelMissing'));
    missing.hidden = true;
    const card = comboCard({ ...rest, label, name: ingredientName(value, folder, meta, 'amb-combo-item-name'), lines: [missing, ...lines],
        cover: thumb => fillCover(thumb, cover, null, shortType(folder)) });
    modelIndex().then((index) => {
        const here = modelInFolder(index, value, folder);
        missing.hidden = Boolean(here);
        if (cover || !here?.preview_url || !card.isConnected) return;
        const thumb = card.querySelector('.amb-combo-thumb');
        thumb.replaceChildren();
        fillCover(thumb, here.preview_url, null, shortType(folder));
    }, () => {});
    return card;
}

/** The place of a model not chosen yet. */
export function addCard(label, onPress, hint = '') {
    return button('amb-combo-add', `＋ ${label}`, onPress, hint);
}

/** A part of the editor: `title` with how many there are, what stands at the end of its line, and its content. */
export function comboPart(className, title, count, tools, ...content) {
    const part = el('section', `amb-combo-part ${className}`);
    const head = el('div', 'amb-combo-part-head');
    const heading = el('h3', 'amb-combo-part-title', title);
    if (count > 1) heading.append(el('span', 'amb-combo-part-count', String(count)));
    head.append(heading, ...tools);
    part.append(head, ...content);
    return part;
}

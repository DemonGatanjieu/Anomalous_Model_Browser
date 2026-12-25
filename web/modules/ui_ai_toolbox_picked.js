/**
 * 「这次带上的」 in the materials picker (ui_ai_toolbox.js): what goes with the message being written, the newest on
 * top, each with its small picture, its name (a press shows it in full), what the AI should do with it, and × to
 * put it back. It keeps nothing: the things and their notes are the message box's (`refs`, ui_ai_mention.js).
 */

import { MAX_REF_NOTE } from './ai_chat_plus.js';
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { itemName, kindIcon, picture, tbButton } from './ui_ai_toolbox_cards.js';
import { emptyPicture, sourceBadge } from './ui_ai_toolbox_icons.js';
import { el } from './ui_dom.js';

function lead(ref, item) {
    if (item?.source?.kind) return sourceBadge(item.source, 46);
    if (['models', 'combos', 'workflows'].includes(item?.kind)) return picture(item, 'anomalous-tb-got-cover');
    const box = el('span', 'anomalous-tb-got-cover');
    box.append(icon(kindIcon(ref.kind), 18));
    return box;
}

function row(ref, ctx) {
    const item = ctx.itemOf(ref);
    const node = el('div', 'anomalous-tb-got');
    const name = tbButton('anomalous-tb-got-name', item ? itemName(item) : ref.label, () => item && ctx.openDetail(item), ref.label);
    name.append(el('small', '', t(`aiToolboxKind_${ref.kind}`)));
    const drop = tbButton('anomalous-tb-got-x', icon('close', 13), () => ctx.removePicked(ref), t('aiTbDrop'));
    drop.setAttribute('aria-label', `${t('aiTbDrop')}: ${ref.label}`);
    const note = el('input', 'anomalous-tb-note-input');
    note.type = 'text';
    note.maxLength = MAX_REF_NOTE;
    note.value = ref.note || '';
    note.placeholder = t(ctx.privateTask() ? 'aiRefNotePrivate' : 'aiTbNote');
    note.setAttribute('aria-label', `${ref.label}: ${note.placeholder}`);
    note.addEventListener('keydown', event => event.stopPropagation());
    note.addEventListener('input', () => ctx.setNote(ref, note.value));
    node.append(lead(ref, item), name, drop, note);
    return node;
}

/** The rows of `refs` ({kind, id, label, note}), or how picking works while there are none. */
export function pickedList(refs, ctx) {
    if (refs.length) return [...refs].reverse().map(ref => row(ref, ctx));
    const box = el('div', 'anomalous-tb-pane-empty');
    box.append(emptyPicture(), el('p', 'anomalous-tb-text', t('aiTbPaneTips')));
    return [box];
}

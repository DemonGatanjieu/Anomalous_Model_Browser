/**
 * What a combo is, in its editor (ui_notebook_editor.js): on the left its picture large, a press opens it and 「换封面」
 * changes it, over the pictures made with its words (ui_combo_cover.js); at the top of the right side what it is a card of and
 * the user's own note on it. Every change saves itself.
 */

import { ABOUTS } from './combo_cards.js';
import { translate as t } from './locales.js';
import { modelIndex } from './model_names.js';
import { pictureTile } from './ui_ai_gallery_pick.js';
import { openPictures } from './ui_ai_images.js';
import { outputPictureOf, paintComboCover, picturesWith, pickComboCover } from './ui_combo_cover.js';
import { button, el } from './ui_dom.js';
import { scheduleComboSave } from './ui_notebooks.js';

const NOTE_CHARS = 2000;

/** The left side for `note`: its cover and the pictures made with it. `scope`: the editor's. */
export function createComboSide(owner, note, scope) {
    const { data } = note;
    const side = el('aside', 'amb-combo-side');
    const frame = el('div', 'amb-combo-side-cover');
    const cover = button('amb-combo-side-picture', '', () => {
        const image = outputPictureOf(data);
        if (image) openPictures(owner, [image], image);
    });
    const found = picturesWith(data, scope.signal);
    const change = button('amb-combo-side-change', t('coverChange'), () => pickComboCover(note, found, (kept) => {
        Object.assign(data, kept);
        void owner.saveCurrentNotebook(note); // an older save still on its way knows nothing of it
        paint();
    }));
    frame.append(cover, change);
    side.append(frame);
    let index = null;
    const paint = () => {
        const image = outputPictureOf(data);
        cover.disabled = !image;
        cover.title = image ? t('drawSee') : '';
        paintComboCover(cover, data, { index, words: t('deckNoCover') });
    };
    paint();
    modelIndex(scope.signal).then((read) => {
        index = read;
        if (side.isConnected) paint();
    }, () => {});
    found.then((images) => {
        if (!images.length || scope.signal.aborted) return;
        const grid = el('div', 'amb-combo-side-grid');
        grid.append(...images.map(image => pictureTile(image, () => openPictures(owner, images, image))));
        side.append(el('h3', 'amb-combo-part-title', t('deckMade')), grid);
    }, () => { /* the gallery could not be read: the card is the same without */ });
    return side;
}

/** What the combo is a card of, and what the user wrote down about it. */
export function createComboAbout(owner, note) {
    const { data } = note;
    const box = el('section', 'amb-combo-about');
    const kinds = el('div', 'amb-combo-about-kinds');
    kinds.setAttribute('role', 'radiogroup');
    kinds.setAttribute('aria-label', t('deckThisIs'));
    const choices = ABOUTS.map((about) => {
        const choice = button('amb-combo-about-kind', t(`comboKind_${about}`), () => {
            data.about = about;
            mark();
            void owner.saveCurrentNotebook(note);
        });
        choice.setAttribute('role', 'radio');
        choice.dataset.about = about;
        return choice;
    });
    const mark = () => choices.forEach(choice => choice.setAttribute('aria-checked', String(choice.dataset.about === data.about)));
    mark();
    kinds.append(el('span', 'amb-combo-about-label', t('deckThisIs')), ...choices);
    const words = el('textarea', 'anomalous-nb-textarea amb-combo-note');
    words.rows = 2;
    words.maxLength = NOTE_CHARS;
    words.value = data.note || '';
    words.placeholder = t('deckNoteHint');
    words.setAttribute('aria-label', t('deckNote'));
    words.onkeydown = (event) => { if (event.key !== 'Escape') event.stopPropagation(); };
    words.oninput = () => {
        data.note = words.value;
        scheduleComboSave(owner, note);
    };
    box.append(kinds, words);
    return box;
}

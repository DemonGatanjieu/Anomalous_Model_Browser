/**
 * What a combo is, in its editor (ui_notebook_editor.js): on the left its picture large, a press opens it and 「换封面」
 * changes it, over the pictures made with its words (ui_combo_cover.js); at the top of the right side the user's own note on
 * it. Every change saves itself.
 */

import { BIO_CHARS, bioOf, isCast, setBio } from './cast_cards.js';
import { translate as t } from './locales.js';
import { modelIndex } from './model_names.js';
import { pictureTile } from './ui_ai_gallery_pick.js';
import { openPictures } from './ui_ai_images.js';
import { keptPictureUrl, outputPictureOf, paintComboCover, picturesWith, pickComboCover } from './ui_combo_cover.js';
import { button, el } from './ui_dom.js';
import { scheduleComboSave } from './ui_notebooks.js';

/** The left side for `note`: its cover and the pictures made with it. `scope`: the editor's. */
export function createComboSide(owner, note, scope) {
    const { data } = note;
    const side = el('aside', 'amb-combo-side');
    const frame = el('div', 'amb-combo-side-cover');
    const cover = button('amb-combo-side-picture', '', () => {
        if (data.cover_pic) return void owner.showGalleryViewer(keptPictureUrl(data.cover_pic), false);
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
        cover.disabled = !data.cover_pic && !outputPictureOf(data);
        cover.title = cover.disabled ? '' : t('drawSee');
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

/** What the user wrote down about the combo. */
export function createComboNote(owner, note) {
    const { data } = note;
    const words = el('textarea', 'anomalous-nb-textarea amb-combo-note');
    words.rows = 2;
    words.maxLength = BIO_CHARS;
    words.value = bioOf(data);
    words.placeholder = t('deckNoteHint');
    words.setAttribute('aria-label', t('deckNote'));
    words.onkeydown = (event) => { if (event.key !== 'Escape') event.stopPropagation(); };
    words.oninput = () => {
        if (isCast(data) || 'bio' in data) setBio(data, words.value); // a card of the Characters page: the same words as there
        else data.note = words.value;
        scheduleComboSave(owner, note);
    };
    return words;
}

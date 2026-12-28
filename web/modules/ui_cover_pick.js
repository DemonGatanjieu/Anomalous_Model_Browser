/**
 * The window a cover is picked in, a voice character's (voice_covers.js) or a workflow's (ui_recipe_cover.js): a press on a
 * picture of the gallery (the AI box's grid, ui_ai_gallery_pick.js), or a picture from the computer, and it is the cover.
 */

import { translate as t } from './locales.js';
import { aiWindow } from './ui_ai_connect.js';
import { pictureGrid, pictureTile } from './ui_ai_gallery_pick.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';

const OWN = 6; // pictures of its own: a row, the gallery has the rest

/**
 * Opens it. `take(picture)` keeps the picked one, { image: { filename, subfolder } } of output or { file }, and throws when it
 * cannot; `remove`, when there is one to take away: { label, run }. `own`: a promise of the pictures that go first, each a
 * { filename, subfolder }, under `ownWords` { looking, none, title }.
 */
export function pickCover({ title, lead, take, remove = null, own = null, ownWords = null }) {
    const body = el('div', 'anomalous-cover-pick');
    const said = el('div', 'anomalous-cover-pick-said');
    let close = () => {};
    const done = async (work) => {
        if (body.inert) return;
        body.inert = true;
        said.textContent = t('coverSaving');
        try {
            await work();
            close();
        } catch (error) {
            console.error('[AMB] The cover could not be changed:', error);
            said.textContent = '';
            await anomalousAlert(t('coverFailed', { why: String(error.message || error).slice(0, 200) }));
        } finally {
            body.inert = false;
        }
    };
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    file.onchange = () => { if (file.files?.[0]) void done(() => take({ file: file.files[0] })); };
    const actions = el('div', 'anomalous-cover-pick-actions');
    actions.append(button('anomalous-btn-ghost', t('coverFromFile'), () => file.click()));
    if (remove) actions.append(button('anomalous-btn-ghost', remove.label, () => void done(remove.run)));
    const press = item => void done(() => take({ image: item.image }));
    const pictures = pictureGrid({ picked: () => false, pick: press });
    body.append(el('p', 'anomalous-cover-pick-lead', t(lead)), actions, file);
    if (own) {
        const head = el('div', 'anomalous-cover-pick-head', t(ownWords.looking));
        const row = el('div', 'anomalous-cover-pick-own');
        body.append(head, row, el('div', 'anomalous-cover-pick-head', t('coverFromGallery')));
        own.catch(() => []).then((images) => {
            head.textContent = t(images.length ? ownWords.title : ownWords.none);
            row.append(...images.slice(0, OWN).map(image => pictureTile(image, press)));
            row.hidden = !images.length;
        });
    }
    body.append(pictures.search, pictures.grid, said);
    close = aiWindow(title, body, pictures.stop);
}

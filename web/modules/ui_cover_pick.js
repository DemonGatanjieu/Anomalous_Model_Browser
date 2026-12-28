/**
 * The window a picture is picked in: a cover, a voice character's (voice_covers.js), a workflow's (ui_recipe_cover.js), a card's
 * (ui_combo_cover.js), or what the Characters page needs one for (ui_cast_make.js, ui_cast_sheet.js). The gallery (the AI box's
 * grid, ui_ai_gallery_pick.js) in the very shape it will have, a press on a picture and it is taken; or one from the computer.
 * Pictures of its own go first.
 */

import { translate as t } from './locales.js';
import { aiWindow } from './ui_ai_connect.js';
import { pictureGrid, pictureTile } from './ui_ai_gallery_pick.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';

const OWN = 10; // pictures of its own: two rows, the gallery has the rest
const OWN_MS = 700; // the gallery waits this long for them, so that it does not move away under the pointer

/**
 * Opens it for `name`. `take(picture)` keeps the picked one, { image: { filename, subfolder } } of output or { file }, and throws
 * when it cannot; `remove`, when there is one to take away: { label, run }. `own`: a promise of the pictures that go first, each a
 * { filename, subfolder }, headed `ownTitle`. `square`: the cover is one, cut from a tall picture's top; `lead`: what to know first;
 * `title`: the window's, when it is no cover; `many`: it stays open for one picture after another.
 */
export function pickCover({ name = '', take, remove = null, own = null, ownTitle = '', square = false, lead = '', title = t('coverChange'), many = false }) {
    const body = el('div', 'anomalous-cover-pick');
    const said = el('div', 'anomalous-cover-pick-said');
    let close = () => {};
    const chosen = new Set();
    const mark = (id) => {
        if (!many) chosen.clear();
        if (id) chosen.add(id);
        for (const tile of body.querySelectorAll('.anomalous-ai-pics-tile')) tile.classList.toggle('is-picked', chosen.has(tile.dataset.id));
    };
    let taken = 0;
    const done = async (work) => {
        if (body.inert) return;
        body.inert = true;
        said.textContent = t('coverSaving');
        try {
            await work();
            taken += 1;
            if (many) said.textContent = t('coverTaken', { count: taken });
            else close();
        } catch (error) {
            console.error('[AMB] The picture could not be kept:', error);
            said.textContent = '';
            chosen.clear();
            mark('');
            await anomalousAlert(t('coverFailed', { why: String(error.message || error).slice(0, 200) }));
        } finally {
            body.inert = false;
        }
    };
    const file = el('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    file.multiple = many;
    file.onchange = async () => { for (const one of file.files) await done(() => take({ file: one })); };
    const press = (item) => {
        if (many && chosen.has(item.id)) return; // taken already
        mark(item.id);
        void done(() => take({ image: item.image }));
    };
    const scroller = el('div', 'anomalous-cover-pick-scroll');
    const pictures = pictureGrid({ picked: id => chosen.has(id), pick: press, scroller });
    const tools = el('div', 'anomalous-cover-pick-tools');
    tools.append(pictures.search, button('anomalous-btn-ghost', t('coverFromFile'), () => file.click()));
    if (remove) tools.append(button('anomalous-btn-ghost', remove.label, () => void done(remove.run)));
    if (lead) body.append(el('p', 'anomalous-cover-pick-lead', lead));
    body.append(tools, file, scroller, said);
    scroller.append(pictures.grid);
    if (own) {
        scroller.classList.add('is-waiting');
        const show = () => scroller.classList.remove('is-waiting');
        setTimeout(show, OWN_MS);
        own.catch(() => []).then((images) => {
            if (images.length) {
                const first = el('div', 'anomalous-cover-pick-own');
                const row = el('div', 'anomalous-ai-pics-grid');
                row.append(...images.slice(0, OWN).map(image => pictureTile(image, press)));
                first.append(el('div', 'anomalous-cover-pick-head', ownTitle), row, el('div', 'anomalous-cover-pick-head', t('coverFromGallery')));
                first.hidden = Boolean(pictures.search.value);
                pictures.search.addEventListener('input', () => { first.hidden = Boolean(pictures.search.value); });
                scroller.prepend(first);
            }
            show();
        });
    }
    close = aiWindow(title, body, pictures.stop);
    const dialog = body.closest('.anomalous-ai-connect-dialog');
    dialog.classList.add('is-cover-pick');
    dialog.classList.toggle('is-square', square);
    const of = el('span', 'anomalous-cover-pick-of', name);
    of.title = name;
    dialog.querySelector('.anomalous-ai-connect-title').append(of);
}

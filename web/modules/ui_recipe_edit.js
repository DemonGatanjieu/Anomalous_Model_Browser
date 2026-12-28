/**
 * 改名称和封面: a workflow card's cover, name, tags and notes in one window (ui_recipe_dialogs.js), from the ⋯ of the card and
 * of its details. The cover is changed by pressing it (ui_cover_pick.js), or one of the pictures made with it under it;
 * nothing is kept before Save.
 */

import { translate as t } from './locales.js';
import { pictureCover } from './recipe_save.js';
import { button, el } from './ui_dom.js';
import { recipeCoverUrl } from './ui_recipe_cards.js';
import { pickRecipeCover, setRecipeCover } from './ui_recipe_cover.js';
import { cardWindow } from './ui_recipe_dialogs.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { previewIsVideo } from './ui_recipe_media.js';
import { saveCardDetails } from './ui_recipe_metadata.js';

const OWN = 5; // pictures of its own under the cover: a row, the window has the rest

/** The cover of `recipe` large, a button, and its own pictures under it; `picked(picture)` hears the choice, { image } or { file }. */
function coverSide(parent, { name, url, own }, picked) {
    const side = el('div', 'anomalous-wfs-cover-side');
    const press = button('anomalous-wfs-cover is-press', '', () => pickRecipeCover({ name, own, take: choose }));
    const image = el('img');
    image.alt = '';
    const none = el('span', 'anomalous-wfs-cover-empty', t('recipeNoImage'));
    press.append(image, none, el('span', 'anomalous-wfs-cover-change', t('coverChange')));
    const row = el('div', 'anomalous-wfs-choices');
    const words = el('span', 'anomalous-wfs-label', t('recipeCoverOwn'));
    words.hidden = row.hidden = true;
    side.append(press, words, row);
    parent.append(side);

    const show = (src) => {
        image.hidden = !src;
        none.hidden = Boolean(src);
        if (src) image.src = src;
    };
    async function choose(picture) {
        const src = picture.image ? outputThumbnailUrl({ ...picture.image, type: 'output' }) : await pictureCover(picture.file);
        picked(picture);
        show(src);
        for (const tile of row.children) tile.classList.toggle('is-selected', tile.dataset.src === src);
    }
    show(url);
    own.catch(() => []).then((images) => {
        const pictures = images.slice(0, OWN);
        words.hidden = row.hidden = !pictures.length;
        if (!url && pictures.length && image.hidden) show(outputThumbnailUrl(pictures[0])); // as its card does without a cover
        row.append(...pictures.map((picture) => {
            const src = outputThumbnailUrl(picture);
            const tile = button('anomalous-wfs-choice', '', () => void choose({ image: picture }), t('gallerySetCover'));
            const thumb = el('img');
            thumb.alt = '';
            thumb.src = src;
            tile.dataset.src = src;
            tile.append(thumb);
            return tile;
        }));
    });
}

/**
 * Opens the window on `recipe`, a card's whole data; `filename` when it has a card, `card()` its file, made first when there is
 * none (`fresh`); `own`: its pictures (ui_recipe_cover.js ownPictures). Whether something was saved; `recipe` holds it then.
 */
export async function editCard(owner, { recipe, filename = null, card, own, fresh = false }) {
    let cover = null;
    const name = recipe.name || t('recipeUntitled');
    const now = recipeCoverUrl({ filename, data: recipe });
    const url = previewIsVideo(now) ? outputThumbnailUrl(recipe.source_image) : now;
    const details = await cardWindow(owner, {
        title: t('recipeEditTitle'), ok: t('recipeUpdate'), values: recipe,
        cover: body => coverSide(body, { name, url, own }, (picture) => { cover = picture; }),
        save: async (changes) => {
            const file = await card();
            await saveCardDetails(owner, file, recipe, changes);
            if (cover) await setRecipeCover(owner, file, cover, { recipe, fresh });
        },
    });
    return Boolean(details);
}

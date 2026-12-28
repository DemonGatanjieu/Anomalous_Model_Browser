/**
 * Changing a workflow's cover: 换封面 in the corner of its card's cover, or on the cover in the window for its name and cover
 * (ui_recipe_edit.js), both the same window (ui_cover_pick.js: the pictures made with it first, then the whole gallery, or one
 * from the computer), and 设为封面 on its pictures (ui_recipe_gallery.js).
 */

import { translate as t } from './locales.js';
import { json, post } from './http_json.js';
import { pictureCover } from './recipe_save.js';
import { pickCover } from './ui_cover_pick.js';
import { button } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

/**
 * Makes `picture`, { image: { filename, subfolder } } of output or { file }, the cover of card `filename`, and shows it on the
 * page; `recipe`, the open details' own copy, hears of it. `fresh`: the card was made for it, of ComfyUI's workflow.
 */
export async function setRecipeCover(owner, filename, { image, file }, { recipe = null, fresh = false } = {}) {
    const source_image = image ? { type: 'output', filename: image.filename, subfolder: image.subfolder || '' } : null;
    const { cover } = await post('/anomalous/set_recipe_gallery_cover', { filename, ...(source_image ? { source_image } : { image: await pictureCover(file) }) });
    if (recipe) Object.assign(recipe, { source_image, thumbnail: null, presentation: { ...recipe.presentation, cover_asset_id: cover.asset_id } });
    void owner.refreshRecipes?.();
    showWorkbenchToast(t('recipeCoverSet') + (fresh ? ` · ${t('comfyCardKept')}` : ''));
}

/** The pictures made with a workflow's nodes, newest first: of card `filename`, or of the workflow with node signature `fingerprint`. */
export const ownPictures = async query => (await json(`/anomalous/recipe_gallery?${new URLSearchParams(query)}`)).images || [];

/** Opens the window for a cover of the workflow `name`; `own`: a promise of its pictures (ownPictures); `take(picture)` keeps the picked one. */
export const pickRecipeCover = ({ name, own, take }) => pickCover({
    title: t('coverTitle', { name }), lead: 'recipeCoverLead', own, take,
    ownWords: { looking: 'recipeCoverLooking', none: 'recipeCoverNone', title: 'recipeCoverOwn' },
});

/**
 * 换封面 in the corner of the cover of a workflow's card, there while the pointer or the focus is on it. `own()`: its pictures;
 * `card()`: the file of its card, made first when there is none (`fresh`).
 */
export function coverCorner(owner, { name, own, card, fresh = false }) {
    const press = button('anomalous-wf-recover', t('coverChange'), (event) => {
        event.stopPropagation(); // the card opens its details
        pickRecipeCover({ name, own: own(), take: async picture => setRecipeCover(owner, await card(), picture, { fresh }) });
    });
    press.onkeydown = event => event.stopPropagation();
    return press;
}

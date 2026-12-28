/**
 * A combo's one picture, the same wherever the combo shows: the cover the user gave it (the card's own copy, or one from before
 * there were any), else the picture it was kept from, the skeleton it loads, its main model's cover, its first LoRA's; one that is gone
 * gives way to the next. Also the pictures made with a combo's words, and the window to pick its cover among them.
 */

import { api } from '../../../scripts/api.js';
import { MAIN_FOLDERS, partsOf, pictureTerms } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { modelInFolder } from './model_names.js';
import { keepPicture } from './cast_from_picture.js';
import { fileCombo } from './image_keep.js';
import { json } from './http_json.js';
import { translate as t } from './locales.js';
import { pictureCover } from './recipe_save.js';
import { pickCover } from './ui_cover_pick.js';
import { el } from './ui_dom.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { mountCover } from './ui_model_cover.js';

const MADE_SHOWN = 24;
const POSE_FILE = /(^|[\\/])amb_(pose|depth)_[^\\/]+$/; // what the control library rendered into the input folder (notebooks.py _POSE_PICTURE)

/** A skeleton of the control library, in ComfyUI's input folder, where the combo loads it. */
function poseUrl(value) {
    const path = String(value).replaceAll('\\', '/');
    const cut = path.lastIndexOf('/');
    return api.apiURL(`/view?${new URLSearchParams({ filename: path.slice(cut + 1), subfolder: cut < 0 ? '' : path.slice(0, cut), type: 'input' })}`);
}

/** A picture card_pictures.py keeps for a card, by its name. */
export const keptPictureUrl = name => `/anomalous/card_picture?${new URLSearchParams({ name })}`;

/** What cast_from_picture.js keepPicture takes of a picked picture, one of output or a file of the user's. */
export const pickedPicture = async ({ image, file }) => (image ? { image } : { data: await pictureCover(file, { maxEdge: 1600, quality: 0.9 }) });

/** The output picture that stands for `data`, null when none does. */
export const outputPictureOf = data => [data.cover_image, data.cover_data ? null : data.source_image].find(image => image?.filename) || null;

/** The pictures to try for a combo, a whole one or its card (notebooks.py), the first that loads showing: [{ url, still, pose }]. */
function candidates(data, index) {
    const main = (data.structure?.slots || []).find(slot => MAIN_FOLDERS.includes(slot.folder));
    const whole = data.kind === STRUCTURED ? [data.covers?.[main?.id], ...Object.values(data.covers || {})] : [data.mainModel?.preview_url, ...(data.loras || []).map(lora => lora.preview_url)];
    const pose = data.pose_image || (data.structure?.nodes || []).flatMap(node => node.widgets || []).map(([, value]) => value).find(value => typeof value === 'string' && POSE_FILE.test(value));
    const refs = data.model_refs || (index ? partsOf(data).loras.map(lora => ['loras', lora.path]) : []);
    const output = image => (image?.filename ? { url: outputThumbnail(image), still: true } : null);
    return [data.cover_pic && { url: keptPictureUrl(data.cover_pic), still: true }, output(data.cover_image), data.cover_data && { url: data.cover_data }, output(data.source_image), pose && { url: poseUrl(pose), pose: true },
        ...[data.cover, ...whole, ...refs.map(([folder, path]) => modelInFolder(index, path, folder)?.preview_url)].map(url => url && { url })].filter(Boolean);
}

/** Shows the picture of combo `data` in `box`, `words` in its place when it has none; `index` (modelIndex) finds the covers of its LoRAs. */
export function paintComboCover(box, data, { index = null, words = '' } = {}) {
    const show = ([first, ...rest]) => {
        box.classList.toggle('is-pose', Boolean(first?.pose));
        box.replaceChildren();
        if (first) return void mountCover(box, first.url, { imageUrl: first.still ? first.url : undefined, fallback: () => show(rest) });
        if (words) box.append(el('span', 'amb-combo-placeholder', words));
    };
    show(candidates(data, index));
    return box;
}

/** The address of the picture tried first, '' when there is none. */
export const comboThumb = data => candidates(data, null)[0]?.url || '';

export const comboCover = (data = {}, options) => paintComboCover(el('div', 'anomalous-combo-cover'), data, options);

/** The output pictures whose own words have all of combo `data`'s, the newest first. */
export async function picturesWith(data, signal) {
    const terms = pictureTerms(data);
    if (!terms.length) return [];
    return (await json('/anomalous/gallery_images?' + new URLSearchParams([['limit', MADE_SHOWN], ...terms.map(term => ['term', term])]), { signal })).images || [];
}

/** Opens the window for the cover of combo `note`, `own` (a promise) its pictures first; `changed(what of its data)` once it is kept. */
export function pickComboCover(note, own, changed) {
    pickCover({ name: note.name, own, ownTitle: t('deckMade'), async take({ image, file }) {
        const change = { cover_pic: await keepPicture(await pickedPicture({ image, file })), cover_image: image ? { type: 'output', filename: image.filename, subfolder: image.subfolder || '' } : null };
        await fileCombo(note.filename, change);
        changed({ ...change, cover_data: '' });
    } });
}

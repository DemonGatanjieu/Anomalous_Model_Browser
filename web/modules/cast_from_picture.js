/**
 * A card of the Characters page out of a picture: what the picture's workflow says (image_keep.js), sorted by what it is about
 * (cast_cards.js). A character gets its traits, and what else the picture shows of them as a first outfit, pose and style, so
 * that drawing them gives the like of that picture; a style and a scene get their own words. LoRAs go with the part their
 * tags on Civitai say, one that says nothing with whose card it is; every word and number as in the picture. No DOM.
 */

import { ITEMS, newItem, sortPrompt } from './cast_cards.js';
import { jsonResponse } from './ui_dom.js';
import { MAIN_TYPES, UNLABELED_BASE_MODEL, localModels, readImage, withStrength } from './image_keep.js';
import { translate as t } from './locales.js';
import { joinWords } from './prompt_composition.js';

const SAID = 6000; // characters kept of the picture's prompt
const LORA_TAGS = { character: /^(?:character|clothing|celebrity)$/i, style: /^style$/i, scene: /^(?:background|buildings?|vehicle|objects?)$/i };

const ITEM_TAGS = { outfits: /^clothing$/i, poses: /^poses?$/i, styles: /^style$/i };

const post = body => fetch('/anomalous/card_picture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Keeps a copy of a picture for a card, one of output ({ image }) or a data URL ({ data }), and gives its name (card_pictures.py). */
export async function keepPicture({ image, data }) {
    return (await jsonResponse(await post(image ? { image: { filename: image.filename, subfolder: image.subfolder || '' } } : { data }), 'keep picture')).name;
}

function partOfLora(model, about) {
    const tags = model?.metadata?.civitai_tags || [];
    return Object.keys(LORA_TAGS).find(kind => tags.some(tag => LORA_TAGS[kind].test(tag))) || about;
}

/** What output picture `image` was made with: { sorted, main, loras: [{ model, lora }], negative, said }; null when it does not say. */
export async function readPicture(image) {
    let read;
    try {
        read = (await readImage({ type: 'output', filename: image.filename, subfolder: image.subfolder || '' })).metadata;
    } catch {
        return null; // no workflow in it: a picture like any other
    }
    const names = [...new Set(read.loras.map(lora => lora.name).filter(Boolean))];
    const [mains, found] = await Promise.all([localModels(read.baseModel ? [read.baseModel] : [], MAIN_TYPES), localModels(names, ['loras'])]);
    const said = read.promptPositive.join('\n').trim();
    return { sorted: sortPrompt(said), main: mains[read.baseModel] || null, negative: read.promptNegative.join('\n').trim(), said: said.slice(0, SAID),
        loras: names.filter(name => found[name]).map(name => ({ model: found[name], lora: read.loras.find(lora => lora.name === name) })) };
}

/** The LoRAs of a picture readPicture() read that are for its `kind` of item, by their tags, as strong as there. */
export const lorasOf = (read, kind) => read.loras.filter(({ model }) => (model.metadata?.civitai_tags || []).some(tag => ITEM_TAGS[kind].test(tag))).map(({ model, lora }) => withStrength(model, lora));

/** A new card's data. `read`: readPicture's, or null; `pic`: the name of its picture's copy; `image`: the picture of output it is from. */
export function cardData(about, { read = null, pic = '', image = null } = {}) {
    const empty = { about, baseModel: '', mainModel: null, loras: [], promptEn: '', promptZh: '',
        ...(pic && { cover_pic: pic, cover_image: image && { type: 'output', filename: image.filename, subfolder: image.subfolder || '' } }) };
    if (!read) return empty;
    const { sorted, main, loras, negative, said } = read;
    const lorasFor = (...parts) => loras.filter(({ model }) => parts.includes(partOfLora(model, about))).map(({ model, lora }) => withStrength(model, lora));
    const mainModel = about === 'scene' ? null : main; // a place is drawn with whatever draws the rest
    const data = { ...empty, said, mainModel, baseModel: mainModel ? String(mainModel.metadata?.baseModel || '').trim() || UNLABELED_BASE_MODEL : '',
        loras: lorasFor(about), promptEn: joinWords(sorted[about === 'character' ? 'traits' : about]), ...(negative && about !== 'scene' && { promptNegative: negative }) };
    if (about !== 'character') return data;
    const first = { outfits: { words: joinWords(sorted.outfits) }, poses: { words: joinWords(sorted.poses) }, styles: { words: joinWords(sorted.style), loras: lorasFor('style', 'scene') } };
    for (const kind of ITEMS) {
        const { words, loras: own = [] } = first[kind];
        if (words || own.length) data[kind] = [newItem({ name: t(`castFirst_${kind}`), words, pic, ...(own.length && { loras: own }) })];
    }
    return data;
}

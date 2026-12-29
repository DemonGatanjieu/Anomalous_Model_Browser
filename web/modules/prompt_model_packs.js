/**
 * Models named as their loaders name them, with their word packs, for the prompt boxes: the canvas's models in Prompt
 * Studio (ui_prompt_model_words.js) and a combo's own (ui_combo_words.js). The boxes find the packs in a prompt and
 * frame them (ui_prompt_pack_groups.js).
 */

import { translate as t } from './locales.js';
import { loraPacks, WORD_PACK_FOLDERS } from './lora_words_data.js';
import { modelName, nameAndVersion, showsFileNames } from './model_names.js';
import { wordSets } from './prompt_model_words.js';
import { packLabel } from './ui_pack_preview.js';

const MAIN_FOLDERS = WORD_PACK_FOLDERS.filter(folder => folder !== 'loras');

const setLabel = set => (set.index < 0 ? [t('promptWordsOwn'), set.nth || ''].join(' ').trim() : packLabel(set, set.index));

/** `entries` ([{ name, main, ... }]) with what is known of each: key, model (null: not here), meta, cover, title (with the version), short. */
export async function readModels(entries, signal) {
    const named = main => entries.filter(entry => entry.main === main).map(entry => entry.name);
    const [mains, loras] = await Promise.all([loraPacks(named(true), { signal, folderTypes: MAIN_FOLDERS }), loraPacks(named(false), { signal })]);
    return entries.map((entry) => {
        const { model } = (entry.main ? mains : loras).get(entry.name);
        const meta = model?.metadata || {};
        const file = model?.filename || entry.name.split(/[\\/]/).pop();
        const title = modelName(meta, file);
        return { ...entry, key: `${entry.main ? 'main' : 'lora'}:${entry.name}`, model, meta, cover: model?.preview_url || '',
            title, short: showsFileNames() ? title : nameAndVersion(meta, file)[0] || title };
    });
}

/** The packs of a model readModels() gave, as the boxes know them: [{ id, label, own: its trigger words, model, title, cover, words, loose }]. */
export function packsOf({ key, meta, title, short, cover }) {
    return wordSets(meta).map(set => ({ id: [key, set.index, set.nth, set.words].join('|'), label: setLabel(set), own: set.index < 0, model: short, title, cover, words: set.words, loose: set.loose }));
}

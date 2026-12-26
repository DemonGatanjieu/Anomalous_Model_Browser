/**
 * The word packs (lora_words.js) of LoRAs named as their loaders name them ("style/x.safetensors"),
 * read from their metadata through POST /anomalous/resolve_paths_to_previews (the LoRA folders only,
 * exact names only), and saving a model's packs. Kept for this page visit, at most 200 names; a save
 * forgets them all (`packsVersion()` moves on), so the next look reads the new words.
 */

import { everyWord, wordPack, wordPacks } from './lora_words.js';

export const WORD_PACK_FOLDERS = ['loras', 'checkpoints', 'diffusion_models', 'unet', 'unet_gguf'];

/** The most packs one model keeps (api/lora_packs.py). */
export const PACKS_MAX = 12;

const MAX_KEPT = 200;
let version = 0;
const kept = new Map(); // cacheKey → { pack, packs, every, model } (model null: no such model here)

const entryOf = model => {
    const meta = model?.metadata || {};
    return { pack: wordPack(meta), packs: wordPacks(meta), every: everyWord(meta), model };
};

/** Forgets every pack read (after the user changed a model's words or weight). */
export function forgetLoraPacks() {
    kept.clear();
    version++;
}

/** Changes whenever packs were saved: what was read before is old. */
export const packsVersion = () => version;

/** Saves `packs` ([{ name, words: [...], weight }]) as those of the model at `place`
 * ({ type, path_idx, subfolder, filename }); returns them as kept. */
export async function savePacks(place, packs) {
    const response = await fetch('/anomalous/update_metadata', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...place, prompt_packs: packs.map(pack => ({ name: pack.name, words: pack.words.join(', '), weight: pack.weight })) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== 'success') throw new Error(data.message || `HTTP ${response.status}`);
    forgetLoraPacks();
    return data.prompt_packs || [];
}

/**
 * Map name → { pack (the default, else the words it comes with), packs (the user's, lora_words.wordPacks),
 * every (each word of them all), model } for `names`; a model not found has nothing and model null.
 */
export async function loraPacks(names, { signal, folderTypes = ['loras'] } = {}) {
    const wanted = [...new Set(names.filter(name => typeof name === 'string' && name))];
    const types = Array.isArray(folderTypes) && folderTypes.length ? folderTypes : ['loras'];
    const scope = types.join(',');
    const keyOf = name => `${scope}\0${name}`;
    if (kept.size + wanted.length > MAX_KEPT) kept.clear();
    const missing = wanted.filter(name => !kept.has(keyOf(name)));
    if (missing.length) {
        const response = await fetch('/anomalous/resolve_paths_to_previews', {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths: missing, folder_types: types, exact_only: true }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const models = (await response.json()).models || {};
        for (const name of missing) {
            const model = models[name] || null;
            kept.set(keyOf(name), entryOf(model));
        }
    }
    return new Map(wanted.map(name => [name, kept.get(keyOf(name)) || entryOf(null)]));
}

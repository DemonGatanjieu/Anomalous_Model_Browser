/**
 * The word packs (lora_words.js) of LoRAs named as their loaders name them ("style/x.safetensors"),
 * read from their metadata through POST /anomalous/resolve_paths_to_previews (the LoRA folders only,
 * exact names only). Kept for this page visit, at most 200 names; a save in the model editor
 * forgets them all, so the next look reads the new words.
 */

import { wordPack } from './lora_words.js';

const MAX_KEPT = 200;
const kept = new Map(); // name → { pack, model } (model null: no such LoRA here)

/** Forgets every pack read (after the user changed a LoRA's words or weight). */
export function forgetLoraPacks() {
    kept.clear();
}

/** Map name → { pack, model } for `names`; a LoRA not found has an empty pack and model null. */
export async function loraPacks(names, { signal } = {}) {
    const wanted = [...new Set(names.filter(name => typeof name === 'string' && name))];
    if (kept.size + wanted.length > MAX_KEPT) kept.clear();
    const missing = wanted.filter(name => !kept.has(name));
    if (missing.length) {
        const response = await fetch('/anomalous/resolve_paths_to_previews', {
            method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paths: missing, folder_types: ['loras'], exact_only: true }),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const models = (await response.json()).models || {};
        for (const name of missing) {
            const model = models[name] || null;
            kept.set(name, { pack: wordPack(model?.metadata || {}), model });
        }
    }
    return new Map(wanted.map(name => [name, kept.get(name) || { pack: wordPack({}), model: null }]));
}

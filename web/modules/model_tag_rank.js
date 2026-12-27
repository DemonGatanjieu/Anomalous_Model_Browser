/**
 * Ranking and noise filtering of Civitai tags for the models page's filter panel (pure logic, no DOM).
 *
 * Raw tag counts (`countModelTags`) stay untouched so details, `#tag` search, manual rules and the
 * panel's own search never lose a single tag. The panel's 「全部」 list (`browsableModelTags`) drops:
 * 1. Structural meta-tags redundant with AMB's type and base model chips (`base model`, `sdxl`…).
 * The few shown first drop these too:
 * 2. Overly universal tags (>= 80% of tagged models when >= 5 models are tagged, or 100% at >= 4).
 * 3. Singleton long-tail tags (`count < 2`) once a category has at least 6 tagged models.
 *
 * Remaining tags rank by discriminating power (peaking around 35%–45% coverage) so tags that split
 * a library cleanly (`character`, `style`, `clothing`) surface ahead of broad filler words.
 */

import { saysOnlyBase } from './model_bases.js';

export const STRUCTURAL_MODEL_TAGS = new Set([
    'base model', 'model', 'checkpoint', 'ckpt', 'lora', 'lycoris', 'locon', 'loha', 'lokr', 'dora',
    'embedding', 'textual inversion', 'hypernetwork', 'diffusion', 'stable diffusion', 'unet',
]);

export const MIN_TAGGED_FOR_RATIO = 5;
export const MIN_TAGGED_FOR_MULTI = 6;
export const MAX_FEATURED_RATIO = 0.8;

/** Whether a tag says only what the type and base model chips do. Kontext stays: its chip is just "Flux". */
export function isStructuralModelTag(value) {
    const word = String(value || '').trim().toLowerCase();
    return STRUCTURAL_MODEL_TAGS.has(word) || saysOnlyBase(word) && !word.includes('kontext');
}

export function modelTagsOf(model) {
    const values = model?.metadata?.civitai_tags;
    return Array.isArray(values) ? values.map(word => (typeof word === 'string' ? word.trim() : '')).filter(Boolean) : [];
}

/** Raw tag counts for every model in `models`, highest count first (alphabetical tie-break). */
export function countModelTags(models) {
    const counts = new Map();
    for (const model of models || []) {
        const seen = new Set();
        for (const name of modelTagsOf(model)) {
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            if (!counts.has(key)) counts.set(key, { name, key, count: 0 });
            counts.get(key).count++;
        }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Discriminating score in [0, ~0.21]: rises monotonically up to ~45% coverage, then gently demotes
 * broad 55%–79% tags below sharper 25%–50% tags.
 */
export function discriminatingScore(count, taggedTotal) {
    if (taggedTotal <= 0 || count <= 0 || count >= taggedTotal) return 0;
    const ratio = count / taggedTotal;
    return ratio * (1 - ratio) * (1 - 0.35 * ratio);
}

/** The tags to show first, the most telling `limit` of them: `{ featured, useful, taggedModels, all }`. */
export function selectFeaturedModelTags(models, { counts = null, limit = 12 } = {}) {
    const list = models || [];
    const all = counts || countModelTags(list);
    let taggedModels = 0;
    for (const model of list) {
        if (modelTagsOf(model).length) taggedModels++;
    }
    const useful = all.filter(item => {
        if (isStructuralModelTag(item.key)) return false;
        if (taggedModels >= MIN_TAGGED_FOR_RATIO && item.count / taggedModels >= MAX_FEATURED_RATIO) return false;
        if (taggedModels >= 4 && item.count >= taggedModels) return false;
        if (taggedModels >= MIN_TAGGED_FOR_MULTI && item.count < 2) return false;
        return true;
    });
    if (taggedModels >= MIN_TAGGED_FOR_MULTI) {
        useful.sort((a, b) => (
            discriminatingScore(b.count, taggedModels) - discriminatingScore(a.count, taggedModels)
            || b.count - a.count
            || a.name.localeCompare(b.name)
        ));
    }
    return { featured: useful.slice(0, limit), useful, taggedModels, all };
}

/** The tags of the 「全部」 list: those that say more than the type and base model chips, in the order of `counts`. */
export const browsableModelTags = counts => (counts || []).filter(item => !isStructuralModelTag(item.key));

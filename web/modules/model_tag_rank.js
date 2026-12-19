/**
 * Smart ranking and noise filtering for Civitai tags on the Models page (pure logic, no DOM).
 *
 * Raw tag counts (`countModelTags`) stay untouched so details, `#tag` search, manual rules and the
 * searchable 「全部」 list never lose a single tag. Only the top featured strip drops:
 * 1. Structural meta-tags redundant with AMB's Type tabs and Base Model bar (`base model`, `sdxl`…).
 * 2. Overly universal tags (>= 80% of tagged models when >= 5 models are tagged, or 100% at >= 4).
 * 3. Singleton long-tail tags (`count < 2`) once a category has at least 6 tagged models.
 *
 * Remaining tags rank by discriminating power (peaking around 35%–45% coverage) so tags that split
 * a library cleanly (`character`, `style`, `clothing`) surface ahead of broad filler words.
 */

export const STRUCTURAL_MODEL_TAGS = new Set([
    // Redundant with AMB's model type tabs
    'base model', 'model', 'checkpoint', 'ckpt', 'lora', 'lycoris', 'locon', 'loha', 'lokr', 'dora',
    'controlnet', 'vae', 'upscaler', 'upscale', 'embedding', 'textual inversion', 'hypernetwork',
    'diffusion', 'stable diffusion', 'unet',
    // Redundant with AMB's base model bar
    'sdxl', 'sdxl 1.0', 'sd 1.5', 'sd1.5', 'sd15', 'sd 2.1', 'sd2.1', 'sd3', 'sd 3', 'sd3.5',
    'pony', 'pony diffusion', 'illustrious', 'noobai', 'noobai xl', 'flux', 'flux.1', 'flux.1 d', 'flux.1 s', 'anima',
]);

export const MIN_AUTO_MODELS = 6;
export const MIN_AUTO_USEFUL_TAGS = 2;
export const MIN_TAGGED_FOR_RATIO = 5;
export const MIN_TAGGED_FOR_MULTI = 6;
export const MAX_FEATURED_RATIO = 0.8;

export function isStructuralModelTag(value) {
    return STRUCTURAL_MODEL_TAGS.has(String(value || '').trim().toLowerCase());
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

/**
 * Chooses tags for the top featured strip while keeping every currently selected tag visible.
 * Returns `{ featured, useful, taggedModels, all }`.
 */
export function selectFeaturedModelTags(models, { selected = new Set(), counts = null, limit = 12 } = {}) {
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
    const picked = all.filter(item => selected.has(item.key));
    const featured = [...picked, ...useful.filter(item => !selected.has(item.key))].slice(0, limit);
    return { featured, useful, taggedModels, all };
}

/**
 * Whether the Models page's top tag row should mount under the current display preference (`auto`,
 * `show`, or `hide`). Active selections and pending 「补标签」 keep the row visible unless hidden.
 */
export function shouldShowTagRow({
    mode = 'auto',
    totalModels = 0,
    usefulCount = 0,
    totalTags = 0,
    selectedCount = 0,
    unasked = 0,
    busy = false,
} = {}) {
    if (mode === 'hide') return false;
    if (selectedCount > 0 || unasked > 0 || busy) return true;
    if (mode === 'show') return totalTags > 0;
    return totalModels >= MIN_AUTO_MODELS && usefulCount >= MIN_AUTO_USEFUL_TAGS;
}

/**
 * Orders the searchable 「全部」 popup: selected tags first, then non-structural tags by frequency,
 * then structural meta-tags at the end (never deleting any tag from search).
 */
export function orderAllModelTags(counts, selected = new Set()) {
    const list = counts || [];
    const picked = [];
    const normal = [];
    const structural = [];
    for (const item of list) {
        if (selected.has(item.key)) picked.push(item);
        else if (isStructuralModelTag(item.key)) structural.push(item);
        else normal.push(item);
    }
    return [...picked, ...normal, ...structural];
}

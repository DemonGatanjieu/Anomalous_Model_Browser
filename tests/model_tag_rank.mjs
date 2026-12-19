import assert from 'node:assert/strict';
import {
    countModelTags,
    discriminatingScore,
    isStructuralModelTag,
    orderAllModelTags,
    selectFeaturedModelTags,
    shouldShowTagRow,
} from '../web/modules/model_tag_rank.js';
import {
    DEFAULT_MODEL_DISPLAY,
    hasCustomModelDisplay,
    modelDisplayPrefs,
    normalizeModelDisplay,
    onModelDisplayChange,
    resetModelDisplayPrefs,
    setModelDisplayPrefs,
} from '../web/modules/model_display_prefs.js';

function makeModels(spec) {
    return spec.map((tags, idx) => ({
        filename: `m_${idx}.safetensors`,
        metadata: tags ? { civitai_tags: tags } : {},
    }));
}

// 1. Structural noise detection (redundant with Type & Base bars, never blocks content themes).
assert.equal(isStructuralModelTag('base model'), true);
assert.equal(isStructuralModelTag('  Base Model '), true);
assert.equal(isStructuralModelTag('SDXL'), true);
assert.equal(isStructuralModelTag('Illustrious'), true);
assert.equal(isStructuralModelTag('lora'), true);
assert.equal(isStructuralModelTag('anime'), false);
assert.equal(isStructuralModelTag('character'), false);
assert.equal(isStructuralModelTag('realistic'), false);

// 2. Realistic Checkpoint-20 scenario: 20 models, 18 tagged.
// base model (18) & model (3) -> structural; anime (16/18 = 88.9%) -> >=80% too broad; rare (1) -> singleton.
const ckpts = makeModels([
    ['base model', 'anime', '2d', 'girls', 'model', 'rare_one'],
    ['base model', 'anime', '2d', 'girls', 'model'],
    ['base model', 'anime', '2d', 'girls', 'model'],
    ['base model', 'anime', '2d', 'illustration'],
    ['base model', 'anime', 'illustration', 'landscape'],
    ['base model', 'anime', 'landscape', 'realistic'],
    ['base model', 'anime', 'realistic', 'nsfw'],
    ['base model', 'anime', 'nsfw'],
    ...Array.from({ length: 8 }, () => ['base model', 'anime']),
    ['base model', 'female'],
    ['base model', 'female'],
    null,
    null,
]);

const rawCounts = countModelTags(ckpts);
assert.equal(rawCounts[0].key, 'base model', 'raw countModelTags preserves every tag for search/details');
assert.equal(rawCounts[0].count, 18);

const ckptRank = selectFeaturedModelTags(ckpts);
assert.equal(ckptRank.taggedModels, 18);
const ckptKeys = ckptRank.featured.map(t => t.key);
assert.equal(ckptKeys.includes('base model'), false, 'structural base model dropped from top strip');
assert.equal(ckptKeys.includes('model'), false, 'structural model dropped from top strip');
assert.equal(ckptKeys.includes('anime'), false, 'overly broad >=80% anime dropped from top strip');
assert.equal(ckptKeys.includes('rare_one'), false, 'singleton dropped on >=6 tagged pool');
assert.deepEqual(ckptKeys.slice(0, 2), ['2d', 'girls'], 'most discriminating tags lead the strip');
assert.ok(ckptKeys.includes('illustration') && ckptKeys.includes('realistic') && ckptKeys.includes('female'));

// Searchable All popup keeps every raw tag, pushing structural meta-tags to the end.
const orderedAll = orderAllModelTags(rawCounts);
assert.equal(orderedAll.length, rawCounts.length);
assert.equal(orderedAll[0].key, 'anime');
assert.ok(orderedAll.slice(-2).every(item => isStructuralModelTag(item.key)));

// Explicitly selected structural/broad tags stay visible at the front while active.
const withPicked = selectFeaturedModelTags(ckpts, { selected: new Set(['base model', 'anime']) });
assert.deepEqual(withPicked.featured.slice(0, 2).map(t => t.key), ['base model', 'anime']);

// 3. Discriminating power on LoRA-60: 30%–45% tags outrank broad 70% tags.
assert.ok(discriminatingScore(24, 60) > discriminatingScore(42, 60), '40% beats 70%');
assert.ok(discriminatingScore(18, 60) > discriminatingScore(42, 60), '30% beats 70%');
const loras = makeModels(Array.from({ length: 60 }, (_, i) => {
    const tags = ['lora', 'sdxl'];
    if (i < 42) tags.push('anime');
    if (i < 24) tags.push('character');
    if (i >= 24 && i < 42) tags.push('style');
    if (i < 12) tags.push('clothing');
    return tags;
}));
const loraFeatured = selectFeaturedModelTags(loras).featured.map(t => t.key);
assert.equal(loraFeatured.includes('lora'), false);
assert.equal(loraFeatured.includes('sdxl'), false);
assert.deepEqual(loraFeatured.slice(0, 3), ['character', 'style', 'anime']);

// 4. Small pools: 1-tagged model preserves count=1 non-structural tags; 4/4 (100%) tag dropped.
const tinyOne = makeModels([['Ink wash', 'Painting', 'base model'], null, []]);
assert.deepEqual(selectFeaturedModelTags(tinyOne).featured.map(t => t.name), ['Ink wash', 'Painting']);

const fourAllSame = makeModels([
    ['shared_everywhere', 'cat'],
    ['shared_everywhere', 'cat'],
    ['shared_everywhere', 'dog'],
    ['shared_everywhere', 'dog'],
]);
const fourKeys = selectFeaturedModelTags(fourAllSame).featured.map(t => t.key);
assert.equal(fourKeys.includes('shared_everywhere'), false, '100% coverage tag dropped at 4+ tagged models');
assert.deepEqual(fourKeys, ['cat', 'dog']);

// 5. shouldShowTagRow rules for auto / show / hide.
assert.equal(shouldShowTagRow({ mode: 'hide', totalModels: 50, usefulCount: 10, totalTags: 20, unasked: 3 }), false);
assert.equal(shouldShowTagRow({ mode: 'auto', totalModels: 5, usefulCount: 4, totalTags: 5 }), false, 'small pool (<6) auto-hides');
assert.equal(shouldShowTagRow({ mode: 'auto', totalModels: 3, usefulCount: 2, totalTags: 14, unasked: 1 }), true, 'pending fetch tags keeps row');
assert.equal(shouldShowTagRow({ mode: 'auto', totalModels: 12, usefulCount: 1, totalTags: 4 }), false, 'fewer than 2 useful tags auto-hides');
assert.equal(shouldShowTagRow({ mode: 'auto', totalModels: 12, usefulCount: 2, totalTags: 4 }), true, 'enough models & useful tags shows');
assert.equal(shouldShowTagRow({ mode: 'show', totalModels: 3, usefulCount: 0, totalTags: 2 }), true, 'show mode displays when any tags exist');
assert.equal(shouldShowTagRow({ mode: 'show', totalModels: 3, usefulCount: 0, totalTags: 0 }), false, 'empty tags stay hidden even in show mode');

// 6. Display preferences normalization, storage, reset & subscriptions.
const mem = new Map();
const fakeStorage = {
    getItem: key => (mem.has(key) ? mem.get(key) : null),
    setItem: (key, val) => mem.set(key, String(val)),
};
assert.deepEqual(modelDisplayPrefs(fakeStorage), DEFAULT_MODEL_DISPLAY);
assert.equal(hasCustomModelDisplay(modelDisplayPrefs(fakeStorage)), false);
assert.deepEqual(normalizeModelDisplay({ tagBar: 'bogus', baseBar: 'yes', cardFilename: 0, cardBadges: 'none' }), DEFAULT_MODEL_DISPLAY);

const updated = setModelDisplayPrefs({ tagBar: 'hide', cardFilename: false, cardBadges: 'hover' }, fakeStorage);
assert.deepEqual(updated, { tagBar: 'hide', baseBar: true, cardFilename: false, cardBadges: 'hover' });
assert.equal(hasCustomModelDisplay(updated), true);
assert.deepEqual(modelDisplayPrefs(fakeStorage), updated);

const reset = resetModelDisplayPrefs(fakeStorage);
assert.deepEqual(reset, DEFAULT_MODEL_DISPLAY);
assert.equal(hasCustomModelDisplay(reset), false);

// Live listener works against global localStorage shim.
const prevStorage = globalThis.localStorage;
const liveMem = new Map();
globalThis.localStorage = {
    getItem: key => (liveMem.has(key) ? liveMem.get(key) : null),
    setItem: (key, val) => liveMem.set(key, String(val)),
};
try {
    const events = [];
    const off = onModelDisplayChange((next, prev) => events.push({ next, prev }));
    setModelDisplayPrefs({ baseBar: false });
    setModelDisplayPrefs({ baseBar: false }); // no-op does not emit duplicate event
    off();
    setModelDisplayPrefs({ tagBar: 'show' });
    assert.equal(events.length, 1);
    assert.equal(events[0].prev.baseBar, true);
    assert.equal(events[0].next.baseBar, false);
} finally {
    globalThis.localStorage = prevStorage;
}

console.log('model_tag_rank & model_display_prefs: ok');

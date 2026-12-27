// node tests/model_filter.mjs — pure Models page filtering, status counting, format extraction and sorting.
import assert from 'node:assert/strict';
import {
    SORT_STORAGE_KEY, activeFilterCount, clearModelFilters, countModelFormats, countModelStatuses,
    createModelFilterState, filterModels, hasNonDefaultControls, loadModelSort, modelFormat, scopeFilterTags,
    modelStatuses, ratingOfModel, resetModelFilter, saveModelSort, sortModelEntries,
} from '../web/modules/model_filter.js';
import { groupByPage } from '../web/modules/model_versions.js';

function memoryStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: key => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
    };
}

// 1. Sort persistence & fallback
const storage = memoryStorage();
assert.equal(loadModelSort(storage), 'name');
saveModelSort('newest', storage);
assert.equal(storage.getItem(SORT_STORAGE_KEY), 'newest');
assert.equal(loadModelSort(storage), 'newest');
assert.equal(loadModelSort(memoryStorage({ [SORT_STORAGE_KEY]: 'bogus' })), 'name');

const state = createModelFilterState(storage);
assert.equal(state.sort, 'newest');
assert.equal(activeFilterCount(state), 0);
assert.equal(hasNonDefaultControls(state), true);

// 2. Status & format classification
const models = [
    {
        filename: 'alpha_v2.safetensors', size_bytes: 2000, mtime: 300,
        preview_url: '/anomalous/image?type=loras&filename=alpha_v2.png',
        metadata: { info_source: 'civitai', name: 'Beta Style', model_id: 10, version_id: 200, trainedWords: ['ink wash'] },
    },
    {
        filename: 'alpha_v1.safetensors', size_bytes: 5000, mtime: 100,
        preview_url: '/anomalous/image?type=loras&filename=alpha_v1.png',
        metadata: { info_source: 'civitai', name: 'Beta Style', model_id: 10, version_id: 100 },
    },
    {
        filename: 'fresh_drop.safetensors', size_bytes: 1500, mtime: 900,
        preview_url: '',
        metadata: { info_source: '' },
    },
    {
        filename: 'local_guess.safetensors', size_bytes: 800, mtime: 500,
        preview_url: '/anomalous/image?type=loras&filename=local_guess.png',
        metadata: { info_source: 'local', custom_notes: 'great lighting' },
    },
    {
        filename: 'wan-Q4_K_M.gguf', size_bytes: 4000, mtime: 700,
        preview_url: '',
        metadata: { info_source: '', prompt_packs: [{ name: 'Main', words: 'cinematic' }] },
    },
    {
        filename: 'skip_me.safetensors', size_bytes: 1200, mtime: 200,
        preview_url: '/anomalous/image?type=loras&filename=skip_me.png',
        metadata: { info_source: '', scan_choice: 'skip', ai_note: 'keep for sketch' },
    },
    {
        filename: 'corrupt.safetensors', size_bytes: 0, mtime: 50,
        preview_url: '',
        metadata: { info_source: 'local', unmatched_reason: 'damaged' },
    },
];

assert.deepEqual(modelStatuses(models[0]), ['has_notes']);
assert.deepEqual(modelStatuses(models[2]), ['unscanned', 'no_cover']);
assert.deepEqual(modelStatuses(models[3]), ['unmatched', 'has_notes']);
assert.deepEqual(modelStatuses(models[4]), ['no_cover', 'has_notes'], 'non-safetensors GGUF is not marked unscanned');
assert.deepEqual(modelStatuses(models[5]), ['skipped', 'has_notes']);
assert.deepEqual(modelStatuses(models[6]), ['damaged', 'no_cover']);

assert.deepEqual(countModelStatuses(models), {
    unscanned: 1, unmatched: 1, no_cover: 3, has_notes: 4, skipped: 1, damaged: 1,
});
assert.equal(modelFormat(models[4]), 'gguf');
assert.equal(modelFormat({ filename: 'noext' }), '');
assert.deepEqual(countModelFormats(models), [['safetensors', 6], ['gguf', 1]]);

// 3. Multi-group AND, within-group OR, and rating lookup
const ratingMap = new Map([
    [models[0].preview_url, 'safe'],
    [models[1].preview_url, 'sensitive'],
    [models[3].preview_url, 'adult'],
]);
assert.equal(ratingOfModel(models[0], ratingMap), 'safe');
assert.equal(ratingOfModel(models[2], ratingMap), 'unknown', 'no cover always counts as unknown');
assert.equal(ratingOfModel(models[5], ratingMap), 'unknown', 'uncached cover defaults to unknown');

state.statuses.add('unscanned');
state.statuses.add('unmatched');
assert.deepEqual(filterModels(models, state, ratingMap).map(m => m.filename),
    ['fresh_drop.safetensors', 'local_guess.safetensors'], 'OR within statuses');

state.ratings.add('adult');
assert.deepEqual(filterModels(models, state, ratingMap).map(m => m.filename),
    ['local_guess.safetensors'], 'AND across status and rating');

clearModelFilters(state);
assert.equal(activeFilterCount(state), 0);
assert.equal(state.sort, 'newest', 'clearModelFilters preserves sort choice');

state.formats.add('gguf');
assert.deepEqual(filterModels(models, state, ratingMap).map(m => m.filename), ['wan-Q4_K_M.gguf']);

resetModelFilter(state, storage);
assert.equal(state.sort, 'name');
assert.equal(storage.getItem(SORT_STORAGE_KEY), 'name');
assert.equal(hasNonDefaultControls(state), false);

// 4. Entry sorting across grouped versions
const entries = groupByPage(models);
const byDisplayName = sortModelEntries(entries, 'name', { fileNames: false });
assert.equal(byDisplayName[0].model.filename, 'alpha_v2.safetensors', 'Beta Style sorts before corrupt/fresh');
const byFileName = sortModelEntries(entries, 'name', { fileNames: true });
assert.equal(byFileName[0].model.filename, 'alpha_v2.safetensors');
assert.equal(byFileName[byFileName.length - 1].model.filename, 'wan-Q4_K_M.gguf');

const newest = sortModelEntries(entries, 'newest');
assert.deepEqual(newest.map(e => e.model.filename), [
    'fresh_drop.safetensors',
    'wan-Q4_K_M.gguf',
    'local_guess.safetensors',
    'alpha_v2.safetensors',
    'skip_me.safetensors',
    'corrupt.safetensors',
]);

const largest = sortModelEntries(entries, 'largest');
assert.equal(largest[0].model.filename, 'alpha_v2.safetensors', 'grouped entry uses largest version (5000 bytes)');
assert.equal(largest[1].model.filename, 'wan-Q4_K_M.gguf');

const smallest = sortModelEntries(entries, 'smallest');
assert.equal(smallest[0].model.filename, 'local_guess.safetensors', '800 bytes is smallest positive');
assert.equal(smallest[smallest.length - 1].model.filename, 'corrupt.safetensors', 'zero-byte size sorts last');

// Civitai tags: any of the picked ones, in any case, together with the other conditions; one category's own.
{
    const state = createModelFilterState(null);
    const ink = { filename: 'a.safetensors', metadata: { civitai_tags: ['Ink Wash', 'style'] } };
    const girl = { filename: 'b.gguf', metadata: { civitai_tags: ['girls'] } };
    const bare = { filename: 'c.gguf', metadata: {} };
    scopeFilterTags(state, 'loras');
    state.tags.add('ink wash').add('girls');
    assert.deepEqual(filterModels([ink, girl, bare], state), [ink, girl]);
    assert.equal(activeFilterCount(state), 2);
    state.formats.add('gguf');
    assert.deepEqual(filterModels([ink, girl, bare], state), [girl]);
    scopeFilterTags(state, 'loras');
    assert.equal(state.tags.size, 2, 'the same category keeps them');
    scopeFilterTags(state, 'checkpoints');
    assert.deepEqual([state.tags.size, state.formats.size], [0, 1], 'another category drops the tags alone');
    // Sorted as the card shows it, without the "[Anima]" the badge repeats.
    const named = (name, baseModel) => ({ model: { filename: name, metadata: { name, baseModel } }, versions: [] });
    assert.deepEqual(sortModelEntries([named('[Anima] Zebra', 'Anima'), named('Moon', 'Anima')]).map(entry => entry.model.filename), ['Moon', '[Anima] Zebra']);
}

console.log('model_filter ok');

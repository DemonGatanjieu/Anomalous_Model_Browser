/**
 * Pure filtering, status counting, format extraction and sorting for the Models page.
 * No DOM: ui_model_filter.js renders the floating panel and active strip from these rules,
 * and ui_grid.js runs them in its render pipeline (filter before version grouping, sort entries after).
 */

import { splitBaseHead } from './model_bases.js';
import { nameAndVersion } from './model_names.js';
import { modelTagsOf } from './model_tag_rank.js';
import { ratings } from './media_visibility.js';

export const MODEL_SORTS = ['name', 'newest', 'largest', 'smallest'];
export const CORE_STATUSES = ['unscanned', 'unmatched', 'no_cover', 'has_notes'];
export const EXTRA_STATUSES = ['skipped', 'damaged'];
export const MODEL_STATUSES = [...CORE_STATUSES, ...EXTRA_STATUSES];
export const MODEL_RATINGS = [...ratings];
export const SORT_STORAGE_KEY = 'anomalous.modelSort';

const SCANNABLE = /\.safetensors$/i;

export function loadModelSort(storage = globalThis.localStorage) {
    try {
        const saved = storage?.getItem(SORT_STORAGE_KEY);
        return MODEL_SORTS.includes(saved) ? saved : 'name';
    } catch {
        return 'name';
    }
}

export function saveModelSort(sort, storage = globalThis.localStorage) {
    const next = MODEL_SORTS.includes(sort) ? sort : 'name';
    try {
        storage?.setItem(SORT_STORAGE_KEY, next);
    } catch { /* storage disabled: sort stays for this visit */ }
    return next;
}

export function createModelFilterState(storage = globalThis.localStorage) {
    return {
        sort: loadModelSort(storage),
        statuses: new Set(),
        formats: new Set(),
        ratings: new Set(),
        tags: new Set(), // Civitai tags, lower case
        tagScope: '', // the category they were picked in
    };
}

/** Tags belong to one category: listing another (`scope`) drops the ones picked. */
export function scopeFilterTags(state, scope) {
    if (state.tagScope !== scope) state.tags.clear();
    state.tagScope = scope;
}

export function activeFilterCount(state) {
    if (!state) return 0;
    return (state.statuses?.size || 0) + (state.formats?.size || 0) + (state.ratings?.size || 0) + (state.tags?.size || 0);
}

export function hasNonDefaultControls(state) {
    return Boolean(state && (state.sort !== 'name' || activeFilterCount(state) > 0));
}

export function clearModelFilters(state) {
    if (!state) return;
    state.statuses?.clear();
    state.formats?.clear();
    state.ratings?.clear();
    state.tags?.clear();
}

export function resetModelFilter(state, storage = globalThis.localStorage) {
    if (!state) return;
    state.sort = saveModelSort('name', storage);
    clearModelFilters(state);
}

export function isScannable(model) {
    return SCANNABLE.test(String(model?.filename || ''));
}

export function hasNotesOrTriggers(model) {
    const meta = model?.metadata || {};
    if (String(meta.custom_notes || '').trim()) return true;
    if (String(meta.ai_note || '').trim()) return true;
    if (String(meta.prompt_words || '').trim()) return true;
    if (Array.isArray(meta.prompt_packs) && meta.prompt_packs.some(pack => String(pack?.words || '').trim())) return true;
    return Array.isArray(meta.trainedWords) && meta.trainedWords.some(word => String(word || '').trim());
}

/** All metadata/housekeeping status keys a model satisfies (mirrors model_source.js). */
export function modelStatuses(model) {
    const meta = model?.metadata || {};
    const out = [];
    const scannable = isScannable(model);
    if (meta.info_source === 'local' && meta.unmatched_reason === 'damaged') out.push('damaged');
    else if (meta.info_source === 'local') out.push('unmatched');
    else if (scannable && meta.scan_choice === 'skip') out.push('skipped');
    else if (scannable && !meta.info_source) out.push('unscanned');
    if (scannable && meta.scan_choice === 'skip' && meta.info_source && !out.includes('skipped')) out.push('skipped');
    if (!model?.preview_url) out.push('no_cover');
    if (hasNotesOrTriggers(model)) out.push('has_notes');
    return out;
}

/** Lowercased file extension without the leading dot, e.g. "safetensors" or "gguf". */
export function modelFormat(model) {
    const name = String(model?.filename || '');
    const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
    const dot = name.lastIndexOf('.');
    return dot > slash + 1 ? name.slice(dot + 1).toLowerCase() : '';
}

export function countModelStatuses(models) {
    const counts = Object.fromEntries(MODEL_STATUSES.map(key => [key, 0]));
    for (const model of models || []) {
        for (const key of modelStatuses(model)) counts[key]++;
    }
    return counts;
}

export function countModelFormats(models) {
    const counts = new Map();
    for (const model of models || []) {
        const ext = modelFormat(model);
        if (!ext) continue;
        counts.set(ext, (counts.get(ext) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function ratingOfModel(model, ratingMap) {
    if (!model?.preview_url) return 'unknown';
    return ratingMap?.get(model.preview_url) || 'unknown';
}

/** Filters models: OR within each group (statuses, formats, ratings, tags), AND across groups. */
export function filterModels(models, state, ratingMap = null) {
    const list = models || [];
    if (!activeFilterCount(state)) return list;
    return list.filter(model => {
        if (state.statuses?.size && !modelStatuses(model).some(key => state.statuses.has(key))) return false;
        if (state.formats?.size && !state.formats.has(modelFormat(model))) return false;
        if (state.ratings?.size && !state.ratings.has(ratingOfModel(model, ratingMap))) return false;
        if (state.tags?.size && !modelTagsOf(model).some(tag => state.tags.has(tag.toLowerCase()))) return false;
        return true;
    });
}

function displayName(model, fileNames) {
    const filename = String(model?.filename || '');
    return fileNames ? filename : (splitBaseHead(nameAndVersion(model?.metadata || {}, filename)[0], model)[1] || filename);
}

function compareText(a, b) {
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function compareByName(a, b, fileNames) {
    return compareText(displayName(a.model, fileNames), displayName(b.model, fileNames))
        || compareText(a.model?.filename || '', b.model?.filename || '')
        || compareText(a.model?.subfolder || '', b.model?.subfolder || '');
}

function entryMetric(entry, field, mode) {
    const list = entry?.versions?.length ? entry.versions : [entry?.model];
    const values = list.map(item => Number(item?.[field]) || 0);
    if (mode === 'minPos') {
        const positive = values.filter(n => n > 0);
        return positive.length ? Math.min(...positive) : Infinity;
    }
    return Math.max(0, ...values);
}

/** Returns a new array of grouped model entries sorted by `sort` without mutating the input array. */
export function sortModelEntries(entries, sort = 'name', { fileNames = false } = {}) {
    const list = [...(entries || [])];
    if (sort === 'newest') {
        return list.sort((a, b) => (entryMetric(b, 'mtime', 'max') - entryMetric(a, 'mtime', 'max')) || compareByName(a, b, fileNames));
    }
    if (sort === 'largest') {
        return list.sort((a, b) => (entryMetric(b, 'size_bytes', 'max') - entryMetric(a, 'size_bytes', 'max')) || compareByName(a, b, fileNames));
    }
    if (sort === 'smallest') {
        return list.sort((a, b) => {
            const left = entryMetric(a, 'size_bytes', 'minPos');
            const right = entryMetric(b, 'size_bytes', 'minPos');
            if (left !== right) return left < right ? -1 : 1;
            return compareByName(a, b, fileNames);
        });
    }
    return list.sort((a, b) => compareByName(a, b, fileNames));
}

/**
 * The models page's base model filter: which family a model is listed under (its scanned base
 * model, else what its header tells, named as download_places.js names base model folders, so
 * "SDXL 1.0" and "SDXL" are one) and how many of each a list has. No DOM.
 */

import { baseFolder } from './download_places.js';

/** The base model family a model is listed under; '' when not known. */
export function baseFamily(model) {
    const meta = model?.metadata || {};
    const base = String(meta.baseModel || meta.base_guess || '').trim();
    return /^(unknown|other)?$/i.test(base) ? '' : baseFolder(base);
}

/** [[family, count]] of `models`, most first, the unknown ones last. */
export function countBases(models) {
    const counts = new Map();
    for (const model of models || []) {
        const family = baseFamily(model);
        counts.set(family, (counts.get(family) || 0) + 1);
    }
    return [...counts].sort((a, b) => Number(a[0] === '') - Number(b[0] === '') || b[1] - a[1] || a[0].localeCompare(b[0]));
}

// Base models as authors write them at the head of a name or as a tag ("SDXL", "Krea2", "MOSSH3 image").
const BASE_WORD = /^(sd ?[\d.]+|sdxl|xl(?![a-z])|il(?![a-z])|pony(?!tail)|illustrious|noob ?ai|flux|kontext|krea(?![a-z])|anima(?![a-z])|moss(?!y)|qwen|wan(?![a-z])|hunyuan|hidream|chroma(?![a-z])|z-?image)/i;
const squash = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Whether a word or tag only names a base model, which the base chips and the badge say already. */
export const namesBase = word => BASE_WORD.test(String(word || '').trim());

/**
 * A model's name as [head, rest]: a bracket at its start that lists base models, the model's own among
 * them ("[Anima] Artist Style", "[MOSS & Krea2] Yoneyama"), apart from the name; else ['', name]. One that
 * names another base than the badge does stays, as it says something the badge does not.
 */
export function splitBaseHead(name, model) {
    const text = String(name || '');
    const found = text.match(/^\s*(?:\[([^\]]+)\]|【([^】]+)】)\s*(?=\S)/);
    const family = squash(baseFamily(model));
    if (!found || !family) return ['', text];
    const parts = (found[1] || found[2]).split(/[&/|+,，、]/).map(part => part.trim()).filter(Boolean);
    const own = parts.some(part => squash(part).startsWith(family));
    return own && parts.every(namesBase) ? [found[0], text.slice(found[0].length)] : ['', text];
}

/** Whether a model is listed under `family` (null: every model). */
export const inFamily = (model, family) => family === null || family === undefined || baseFamily(model) === family;

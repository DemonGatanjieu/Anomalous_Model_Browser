/**
 * A saved workflow's missing models, without DOM: what this computer has in their place and putting it
 * into the card. A candidate is found as Model Check finds one on the canvas (model_check.js), from what
 * the card recorded: the same file by hash (`via` 'hash'), else the one file of the recorded size
 * ('size', or 'name-size' when its name is the same too); a file of the same name only is offered by the
 * panel's list (`sameName`), never taken as the same file. Fixing (fixCard) is the backend's
 * (api/recipe_model_fix.py): it keeps the card's old state in its version history first, then swaps the
 * value everywhere the card names it. cardsUsing names the cards whose workflow names given values, for
 * Model Check's sync (ui_model_sync.js).
 */

import { normaliseIdentity, referenceFolderTypes } from './recipe_identity.js';

/** Folders the hash route looks in (api/model_constants.py RESOLVABLE_MODEL_TYPES); another would fail the whole batch. */
const RESOLVABLE = new Set(['checkpoints', 'loras', 'unet', 'diffusion_models', 'controlnet', 'vae', 'vae_approx',
    'clip', 'text_encoders', 'clip_vision', 'upscale_models', 'model_patches', 'style_models']);
const MODEL_FILE = /\.(safetensors|ckpt|pt|bin|pth|sft|gguf)$/i;

const slashes = value => String(value || '').replace(/\\/g, '/');
/** A model value's file name, without its folders. */
export const fileName = value => slashes(value).split('/').pop();

async function posted(url, body) {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || (payload.status && payload.status !== 'success')) throw new Error(payload.message || payload.error || `HTTP ${response.status}`);
    return payload;
}

/** What the card recorded about a reference's file: { hash, size } ('' / null when not). */
export function recordOf(reference) {
    const identity = normaliseIdentity(reference?.identity);
    return { hash: identity.sha256 || '', size: Number.isFinite(Number(identity.size)) ? Number(identity.size) : null };
}

/** The folders a reference's candidates may come from: its own folders this computer's lists know. */
export function candidateFolders(reference) {
    return (referenceFolderTypes(reference) || []).filter(folder => RESOLVABLE.has(folder));
}

/**
 * Finds a candidate for every missing reference the card recorded a hash or size for: sets
 * `reference.candidate` = { to, folder, via } or `reference.candidateConflict` (a file with the hash
 * but another size). The references it looked at.
 */
export async function findCandidates(references) {
    const asked = references.filter((reference) => {
        const record = recordOf(reference);
        return reference.currentAvailability === 'missing' && (record.hash || record.size !== null);
    });
    if (!asked.length) return [];
    const items = asked.map((reference, at) => {
        const record = recordOf(reference);
        return { key: String(at), hash: record.hash, size: record.size ?? '', type: candidateFolders(reference).join(','), name: fileName(reference.saved_value) };
    });
    const results = new Map();
    for (let at = 0; at < items.length; at += 256) {
        const payload = await posted('/anomalous/resolve_hash_batch', { items: items.slice(at, at + 256) });
        for (const entry of payload.results || []) results.set(entry.key, entry.result || {});
    }
    asked.forEach((reference, at) => {
        const result = results.get(String(at)) || {};
        delete reference.candidate;
        reference.candidateConflict = Boolean(result.identity_conflict);
        if (!result.filename || !(result.found || result.confirmation_required)) return;
        const sameName = fileName(result.filename).toLowerCase() === fileName(reference.saved_value).toLowerCase();
        reference.candidate = { to: result.filename, folder: result.type, via: result.found ? 'hash' : sameName ? 'name-size' : 'size' };
    });
    return asked;
}

/** The model files ComfyUI lists in `folders` (its own /models route): [{ value, folder }], each value once. */
export async function localModels(folders) {
    const lists = await Promise.all(folders.map(async (folder) => {
        const response = await fetch(`/models/${encodeURIComponent(folder)}`);
        const values = response.ok ? await response.json().catch(() => []) : [];
        return (Array.isArray(values) ? values : []).filter(value => typeof value === 'string' && MODEL_FILE.test(value)).map(value => ({ value, folder }));
    }));
    const seen = new Set();
    return lists.flat().filter(item => !seen.has(slashes(item.value)) && seen.add(slashes(item.value)));
}

/** Whether a listed file has the same name as the missing value (a candidate to look at, never proof). */
export const sameName = (value, missing) => fileName(value).toLowerCase() === fileName(missing).toLowerCase();

/**
 * Puts files into card `filename` in place of missing values: `fixes` [{ from, to, folders }]. The card's
 * old state is kept in its version history first. Answers the route's { changed, fixed, receipt }; throws with its message.
 */
export function fixCard(filename, fixes) {
    return posted('/anomalous/recipe_model_fix', { filename, fixes });
}

/** The saved workflows naming any of `values`: [{ filename, name, values: [{ value, sha256 }] }]. */
export async function cardsUsing(values) {
    return (await posted('/anomalous/recipe_model_users', { values })).cards || [];
}

/** How many model files of `references` are missing here (one used by two nodes is one), how many of those have a file here found in their place, and one reference for each. */
export function missingCounts(references) {
    const files = new Map(references.filter(reference => reference.currentAvailability === 'missing').map(reference => [slashes(reference.saved_value), reference]));
    return { missing: files.size, found: [...files.values()].filter(reference => reference.candidate).length, files: [...files.values()] };
}

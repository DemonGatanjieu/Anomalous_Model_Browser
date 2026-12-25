/**
 * How a model is called on AMB's pages. By default the name AMB keeps for it (the user's own, else
 * Civitai's) with its version, "MiaoMiao RealSkin · Anima1.3"; a file never matched shows its file
 * name. The "Show file names" switch (ui_model_name_switch.js) shows the file's own name everywhere
 * instead; the choice is kept in this browser and every page that names models redraws on it.
 * `modelIndex` reads GET /anomalous/quick_index?scan=1 (kept a minute) for pages that only have a node's
 * value, "Anima\\file.safetensors", to name; `versionChange` tells one model in two versions, so a
 * comparison says only the versions. Every page naming a model to the user goes through here.
 */

import { onVeils } from './media_veils.js';
import { pageWatchers } from './page_watchers.js';

const KEY = 'anomalous_model_names'; // 'file' while file names are shown
const CHANGE = 'anomalous-model-names-change';
const KEEP_MS = 60 * 1000;

const baseName = file => String(file || '').split(/[\\/]/).pop();
const stem = file => baseName(file).replace(/\.[^.]+$/, '');
const pathKey = value => String(value || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();

export function showsFileNames() {
    try {
        return localStorage.getItem(KEY) === 'file';
    } catch {
        return false;
    }
}

export function setShowsFileNames(on) {
    try {
        localStorage.setItem(KEY, on ? 'file' : 'name');
    } catch { /* storage off: names until the page reloads */ }
    window.dispatchEvent(new Event(CHANGE));
}

/** `listener` on every switch; returns the way to stop. */
export function onModelNamesChange(listener) {
    window.addEventListener(CHANGE, listener);
    return () => window.removeEventListener(CHANGE, listener);
}

const followers = pageWatchers();
let followed = null;

/** `draw()` on every switch for as long as `node` is on the page. */
export function followModelNames(node, draw) {
    followed ||= onModelNamesChange(() => followers.live().forEach(run => run()));
    followers.add(node, draw);
}

/**
 * [the name to show big, the version beside it] from `meta` ({ custom_name, name, version_name }): a name
 * that ends in its version ("Model - v2", the scan's "Model_v2") in two; else the name as it is, the version
 * apart when it is not in it. No name: the file name without its extension.
 */
export function nameAndVersion(meta = {}, filename = '') {
    const version = String(meta.version_name || '').trim();
    const name = String(meta.custom_name || meta.name || stem(filename)).trim();
    if (version && name.length > version.length && name.endsWith(version)) {
        const head = name.slice(0, -version.length).replace(/[\s_\-–·]+$/, '');
        if (head) return [head, version];
    }
    return [name, version && !name.includes(version) ? version : ''];
}

/** The one line a model is called by now: "Name · Version", or its file name with the switch on. */
export function modelName(meta, filename) {
    if (showsFileNames()) return baseName(filename);
    const [name, version] = nameAndVersion(meta || {}, filename);
    return version ? `${name} · ${version}` : name;
}

export function forgetModelIndex() {
    index = null;
    reading = null;
}
onVeils(forgetModelIndex); // a list offering models reads who is set to 「不显示」 again

let index = null; // { at, byPath: Map(lower-case "sub/file" -> quick index entry) }
let reading = null; // the read under way, shared by everyone asking meanwhile

/** Every model file by its place, as a node's value names it; read again after a minute. */
export async function modelIndex(signal, now = Date.now()) {
    if (index && now - index.at < KEEP_MS) return index;
    if (reading) return reading;
    const pending = (async () => {
        const response = await fetch('/anomalous/quick_index?scan=1', { signal });
        if (!response.ok) throw new Error(`quick index ${response.status}`);
        const { models = [] } = await response.json();
        const byPath = new Map();
        const byFolder = new Map();
        for (const model of models) {
            const path = pathKey([model.subfolder, model.filename].filter(Boolean).join('/'));
            const key = folderKey(model.type) + '/' + path;
            const first = byPath.get(path);
            if (!first || (first.type === model.type && first.path_idx > model.path_idx)) byPath.set(path, model);
            if (!byFolder.has(key) || byFolder.get(key).path_idx > model.path_idx) byFolder.set(key, model);
        }
        const result = { at: now, byPath, byFolder };
        if (reading === pending) index = result;
        return result;
    })().finally(() => { if (reading === pending) reading = null; });
    reading = pending;
    return pending;
}

const folderKey = folder => ({ unet: 'diffusion_models', clip: 'text_encoders' }[folder] || folder);
export function modelInFolder(found, value, folder) {
    return folder ? found?.byFolder.get(folderKey(folder) + '/' + pathKey(value)) : indexedModel(found, value);
}

export const indexedModel = (found, value) => (typeof value === 'string' && found?.byPath.get(pathKey(value))) || null;
const metaOf = model => ({ custom_name: model.name, name: model.civitai_name, version_name: model.version_name });

/**
 * Whether two node values are likely one file under two names: Civitai calls the one what the other is
 * called ("animaTile_v20" as downloaded there, renamed since). A name proves nothing, so it is only likely;
 * two files here of different sizes are not one.
 */
export function likelyOneFile(found, one, two) {
    const [a, b] = [indexedModel(found, one), indexedModel(found, two)];
    if (a && b && a.size !== b.size) return false;
    const called = (model, value) => Boolean(model?.site_file) && stem(model.site_file).toLowerCase() === stem(value).toLowerCase();
    return called(a, two) || called(b, one);
}

/** What a node's model value ("Anima\\file.safetensors") is called, or '' to show the value as it is (file names on, or no file here). */
export function nameForValue(found, value) {
    if (showsFileNames()) return '';
    const model = indexedModel(found, value);
    return model ? modelName(metaOf(model), model.filename) : '';
}

/** A node's model value as [name, version] (version '' when it has none), or null: file names on, or no file here. */
export function nameParts(found, value) {
    if (showsFileNames()) return null;
    const model = indexedModel(found, value);
    return model ? nameAndVersion(metaOf(model), model.filename) : null;
}

/** A node's model value as shown: its name and version, else its file name (the switch on, or a file not here). */
export function valueLabel(found, value) {
    return nameForValue(found, value) || baseName(value);
}

/**
 * One model in two versions, `from` and `to` node values: { name, from, to } (the versions), when both
 * are files here of one Civitai page, or of one name, in two named versions; else null, and null with
 * file names shown. A narrow place says "Name: v1 → v2" instead of the name twice, cut off.
 */
export function versionChange(found, from, to) {
    if (showsFileNames() || modelRelation(found, from, to).kind !== 'version') return null;
    const [a, b] = [indexedModel(found, from), indexedModel(found, to)];
    const [nameA, versionA] = nameAndVersion(metaOf(a), a.filename);
    const [, versionB] = nameAndVersion(metaOf(b), b.filename);
    return { name: nameA, from: versionA, to: versionB };
}

/**
 * How the model of node value `to` stands to the one of `from`: 'version' (one model, another version),
 * 'sameBase' or 'otherBase' (two models, on one base model or not; `from`/`to` the bases), '' when
 * either file is not here or a base is not known. Whatever the names switch says.
 */
export function modelRelation(found, from, to) {
    const [a, b] = [indexedModel(found, from), indexedModel(found, to)];
    if (!a || !b || a === b) return { kind: '' };
    const [nameA, versionA] = nameAndVersion(metaOf(a), a.filename);
    const [nameB, versionB] = nameAndVersion(metaOf(b), b.filename);
    const [baseA, baseB] = [a.base || a.base_guess, b.base || b.base_guess];
    if (baseA && baseB && baseA.toLowerCase() !== baseB.toLowerCase()) return { kind: 'otherBase', from: baseA, to: baseB };
    if (((Boolean(a.page) && a.page === b.page) || nameA === nameB) && versionA && versionB && versionA !== versionB) return { kind: 'version' };
    if (!baseA || !baseB) return { kind: '' };
    return { kind: 'sameBase', from: baseA, to: baseB };
}

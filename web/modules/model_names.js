/**
 * How a model is called on AMB's pages. By default the name AMB keeps for it (the user's own, else
 * Civitai's) with its version, "MiaoMiao RealSkin · Anima1.3"; a file never matched shows its file
 * name. The "Show file names" switch (ui_model_name_switch.js) shows the file's own name everywhere
 * instead; the choice is kept in this browser and every page that names models redraws on it.
 * `modelIndex` reads GET /anomalous/quick_index (kept a minute) for pages that only have a node's
 * value, "Anima\\file.safetensors", to name; `versionChange` tells one model in two versions, so a
 * comparison says only the versions. Every page naming a model to the user goes through here.
 */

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

let index = null; // { at, byPath: Map(lower-case "sub/file" -> quick index entry) }
let reading = null; // the read under way, shared by everyone asking meanwhile

/** Every model file by its place, as a node's value names it; read again after a minute. */
export async function modelIndex(signal, now = Date.now()) {
    if (index && now - index.at < KEEP_MS) return index;
    reading ||= (async () => {
        const response = await fetch('/anomalous/quick_index', { signal });
        if (!response.ok) throw new Error(`quick index ${response.status}`);
        const { models = [] } = await response.json();
        const byPath = new Map();
        for (const model of models) byPath.set(pathKey(`${model.subfolder || ''}/${model.filename}`), model);
        index = { at: now, byPath };
        return index;
    })().finally(() => { reading = null; });
    return reading;
}

const indexed = (found, value) => (typeof value === 'string' && found?.byPath.get(pathKey(value))) || null;
const metaOf = model => ({ custom_name: model.name, name: model.civitai_name, version_name: model.version_name });

/** What a node's model value ("Anima\\file.safetensors") is called, or '' to show the value as it is (file names on, or no file here). */
export function nameForValue(found, value) {
    if (showsFileNames()) return '';
    const model = indexed(found, value);
    return model ? modelName(metaOf(model), model.filename) : '';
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
    if (showsFileNames()) return null;
    const [a, b] = [indexed(found, from), indexed(found, to)];
    if (!a || !b || a === b) return null;
    const [nameA, versionA] = nameAndVersion(metaOf(a), a.filename);
    const [nameB, versionB] = nameAndVersion(metaOf(b), b.filename);
    const onePage = Boolean(a.page) && a.page === b.page;
    if (!(onePage || nameA === nameB) || !versionA || !versionB || versionA === versionB) return null;
    return { name: nameA, from: versionA, to: versionB };
}

/**
 * How the model of node value `to` stands to the one of `from`: 'version' (one model, another version),
 * 'sameBase' or 'otherBase' (two models, on one base model or not; `from`/`to` the bases), '' when
 * either file is not here or a base is not known. Whatever the names switch says.
 */
export function modelRelation(found, from, to) {
    const [a, b] = [indexed(found, from), indexed(found, to)];
    if (!a || !b || a === b) return { kind: '' };
    const [nameA, versionA] = nameAndVersion(metaOf(a), a.filename);
    const [nameB, versionB] = nameAndVersion(metaOf(b), b.filename);
    if (((Boolean(a.page) && a.page === b.page) || nameA === nameB) && versionA !== versionB) return { kind: 'version' };
    const [baseA, baseB] = [a.base || a.base_guess, b.base || b.base_guess];
    if (!baseA || !baseB) return { kind: '' };
    return { kind: baseA.toLowerCase() === baseB.toLowerCase() ? 'sameBase' : 'otherBase', from: baseA, to: baseB };
}

const SEPARATOR = /^(\s+|[·•|/_–—-]+)$/;
const COMMON_ENOUGH = 3; // characters two differing words must share for only the rest to be marked

/** Two words that differ as [a's parts, b's parts], each [{ text, differs }]: the characters they share at both ends stay plain. */
function wordDiff(a, b) {
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head++;
    let tail = 0;
    while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
    if (head + tail < COMMON_ENOUGH) return [[{ text: a, differs: true }], [{ text: b, differs: true }]];
    const split = word => [{ text: word.slice(0, head), differs: false }, { text: word.slice(head, word.length - tail), differs: true },
        { text: word.slice(word.length - tail), differs: false }].filter(part => part.text);
    return [split(a), split(b)];
}

/**
 * Two names side by side as [a's parts, b's parts], each [{ text, differs }]: the words both have stay
 * plain, the others are marked; a word against one word in its place marks only the characters that differ
 * ("Anima1.3" against "Anima_1.5" marks "1.3" and "_1.5"). Two names sharing nothing are not marked.
 */
export function markDiff(a, b) {
    const words = text => String(text).split(/(\s+|[·•|/]+)/).filter(Boolean);
    const [x, y] = [words(a), words(b)];
    const common = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i--) {
        for (let j = y.length - 1; j >= 0; j--) common[i][j] = x[i] === y[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
    }
    const out = [[], []];
    let gap = [[], []]; // the words between two shared ones
    const close = () => {
        const [left, right] = gap.map(list => list.filter(word => !SEPARATOR.test(word)));
        if (left.length && left.length === right.length) {
            let k = 0;
            const paired = gap[0].map(word => (SEPARATOR.test(word) ? null : k++));
            const [pairsA, pairsB] = left.map((word, n) => wordDiff(word, right[n])).reduce((sides, [pa, pb]) => [[...sides[0], pa], [...sides[1], pb]], [[], []]);
            gap[0].forEach((word, n) => out[0].push(...(paired[n] === null ? [{ text: word, differs: false }] : pairsA[paired[n]])));
            let m = 0;
            gap[1].forEach(word => out[1].push(...(SEPARATOR.test(word) ? [{ text: word, differs: false }] : pairsB[m++])));
        } else {
            gap.forEach((list, side) => out[side].push(...list.map(word => ({ text: word, differs: !SEPARATOR.test(word) }))));
        }
        gap = [[], []];
    };
    let [i, j] = [0, 0];
    while (i < x.length || j < y.length) {
        if (i < x.length && j < y.length && x[i] === y[j]) {
            close();
            out[0].push({ text: x[i++], differs: false });
            out[1].push({ text: y[j++], differs: false });
        } else if (j < y.length && (i >= x.length || common[i][j + 1] >= common[i + 1][j])) gap[1].push(y[j++]);
        else gap[0].push(x[i++]);
    }
    close();
    // Nothing shared: marking every word would only shout, so neither name is marked.
    const shares = out[0].some(part => !part.differs && !SEPARATOR.test(part.text));
    return shares ? out : [[{ text: String(a), differs: false }], [{ text: String(b), differs: false }]];
}

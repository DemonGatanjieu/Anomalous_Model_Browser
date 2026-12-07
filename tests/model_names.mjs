import assert from 'node:assert/strict';

// The browser's storage and events, as model_names.js uses them.
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)) };
const listeners = new Set();
globalThis.window = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn), dispatchEvent: () => listeners.forEach(fn => fn()) };
let asked = 0;
globalThis.fetch = async () => (asked += 1, {
    ok: true,
    json: async () => ({ models: [
        { subfolder: 'Anima', filename: 'realskin_12.safetensors', name: '', civitai_name: 'MiaoMiao RealSkin - Anima1.2', version_name: 'Anima1.2', page: 9001 },
        { subfolder: 'Anima', filename: 'realskin_13.safetensors', name: '', civitai_name: 'MiaoMiao RealSkin - Anima1.3', version_name: 'Anima1.3', page: 9001 },
        { subfolder: 'Anima', filename: 'harem_15.safetensors', name: '', civitai_name: 'Harem - 1.5', version_name: '1.5', page: 77 },
        { subfolder: '', filename: 'plain.safetensors', name: '', civitai_name: 'plain', version_name: '', page: 0 },
    ] }),
});

const { markDiff, modelIndex, modelName, modelRelation, nameAndVersion, nameForValue, setShowsFileNames, valueLabel, versionChange } = await import('../web/modules/model_names.js');

// Names: the name and version in two, the file name for a file never matched.
assert.deepEqual(nameAndVersion({ name: 'MiaoMiao RealSkin - Anima1.3', version_name: 'Anima1.3' }), ['MiaoMiao RealSkin', 'Anima1.3']);
assert.equal(modelName({ custom_name: 'Mine', version_name: 'v2' }, 'a.safetensors'), 'Mine · v2');
assert.equal(modelName({}, 'Anima/x.safetensors'), 'x');

// One read for everyone asking at once, kept a minute.
const [found, again] = await Promise.all([modelIndex(), modelIndex()]);
assert.equal(found, again);
assert.equal(asked, 1);
assert.equal(nameForValue(found, 'Anima\\realskin_13.safetensors'), 'MiaoMiao RealSkin · Anima1.3');
assert.equal(valueLabel(found, 'Anima\\gone.safetensors'), 'gone.safetensors'); // not here: its file name
assert.equal(valueLabel(found, 'plain.safetensors'), 'plain');

// One model in two versions: only the versions; two models, or one version, are no such change.
assert.deepEqual(versionChange(found, 'Anima\\realskin_12.safetensors', 'Anima/realskin_13.safetensors'), { name: 'MiaoMiao RealSkin', from: 'Anima1.2', to: 'Anima1.3' });
assert.equal(versionChange(found, 'Anima\\realskin_13.safetensors', 'Anima\\harem_15.safetensors'), null);
assert.equal(versionChange(found, 'Anima\\realskin_13.safetensors', 'Anima\\realskin_13.safetensors'), null);
assert.equal(versionChange(found, 'Anima\\realskin_13.safetensors', 'Anima\\gone.safetensors'), null);

// "Show file names": every name is the file's, no version change is told, and the pages hear of it.
let heard = 0;
listeners.add(() => { heard += 1; });
setShowsFileNames(true);
assert.equal(heard, 1);
assert.equal(valueLabel(found, 'Anima\\realskin_13.safetensors'), 'realskin_13.safetensors');
assert.equal(versionChange(found, 'Anima\\realskin_12.safetensors', 'Anima\\realskin_13.safetensors'), null);
assert.equal(modelName({ name: 'Model - v1', version_name: 'v1' }, 'Anima/m.safetensors'), 'm.safetensors');
setShowsFileNames(false);

// Two names side by side: the shared words plain, a word against its counterpart marked only where it differs.
const marks = pair => pair.map(parts => parts.map(part => (part.differs ? `[${part.text}]` : part.text)).join(''));
assert.deepEqual(marks(markDiff('MiaoMiao RealSkin · Anima1.3', 'MiaoMiao Harem · Anima_1.5')), ['MiaoMiao [RealSkin] · Anima[1.3]', 'MiaoMiao [Harem] · Anima[_1.5]']);
assert.deepEqual(marks(markDiff('Model A · v2.0', 'Model A · v2.1')), ['Model A · v2.[0]', 'Model A · v2.[1]']);
assert.deepEqual(marks(markDiff('euler', 'euler')), ['euler', 'euler']);
assert.deepEqual(marks(markDiff('fixed', 'normal')), ['fixed', 'normal']); // nothing shared: nothing marked
assert.deepEqual(marks(markDiff('A · B', 'A · B · C')), ['A · B', 'A · B · [C]']);

// What one model is to another: another version of one page, two models on one base, or on two.
const at = (...models) => ({ byPath: new Map(models.map(model => [`${model.subfolder}/${model.filename}`.toLowerCase(), model])) });
const rs13 = { subfolder: 'a', filename: 'rs13.safetensors', civitai_name: 'RealSkin', version_name: '1.3', page: 1, base: 'Anima' };
const rs15 = { subfolder: 'a', filename: 'rs15.safetensors', civitai_name: 'RealSkin', version_name: '1.5', page: 1, base: 'Anima' };
const harem = { subfolder: 'a', filename: 'h.safetensors', civitai_name: 'Harem', version_name: '1.5', page: 2, base: '', base_guess: 'anima' };
const xl = { subfolder: 'a', filename: 'xl.safetensors', civitai_name: 'XL', version_name: 'v1', page: 3, base: 'SDXL 1.0' };
const all = at(rs13, rs15, harem, xl);
assert.deepEqual(modelRelation(all, 'a/rs13.safetensors', 'a/rs15.safetensors'), { kind: 'version' });
assert.deepEqual(modelRelation(all, 'a/rs13.safetensors', 'a/h.safetensors'), { kind: 'sameBase', from: 'Anima', to: 'anima' });
assert.deepEqual(modelRelation(all, 'a/rs13.safetensors', 'a/xl.safetensors'), { kind: 'otherBase', from: 'Anima', to: 'SDXL 1.0' });
assert.deepEqual(modelRelation(all, 'a/rs13.safetensors', 'a/gone.safetensors'), { kind: '' });

console.log('model names: name and version, file names switch, one model in two versions, marked differences, model relations OK');

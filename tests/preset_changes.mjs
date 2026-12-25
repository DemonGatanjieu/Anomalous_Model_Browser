// node tests/preset_changes.mjs — what a preset sets unlike its workflow, as facts said in words on its card
// (preset_changes.js): the size as one thing, then switched nodes, models, other values, words; a seed is none,
// and a model whose file only moved or was renamed is no other model.
import assert from 'node:assert/strict';
import { readParams } from '../web/modules/param_compare.js';
import { changesBetween, filesBetween, modelChange } from '../web/modules/preset_changes.js';
import { likelyOneFile } from '../web/modules/model_names.js';
import { modelKind, recordedHash } from '../web/modules/recipe_identity.js';
import { widgetLabel } from '../web/modules/widget_labels.js';

const node = (id, type, widgets, extra = {}) => ({
    id, type, title: type, mode: 0, inputs: [], widgets: Object.entries(widgets).map(([name, value]) => ({ name, value })), ...extra,
});
const flow = change => readParams({ links: {}, _nodes: [
    node(1, 'CheckpointLoaderSimple', { ckpt_name: 'anima/base.safetensors' }),
    node(2, 'LoraLoader', { lora_name: 'fox.safetensors', strength_model: 0.8, strength_clip: 0.8, ...change.lora }),
    node(3, 'Power Lora Loader (rgthree)', { lora_1: { on: true, lora: 'ink.safetensors', strength: 1, ...change.row } }),
    node(4, 'CLIPTextEncode', { text: '1girl, fennec ears, lake, dusk', ...change.text }),
    node(5, 'EmptyLatentImage', { width: 832, height: 1216, batch_size: 1, ...change.size }),
    node(6, 'KSampler', { seed: 1, steps: 35, cfg: 4.4, sampler_name: 'euler', scheduler: 'beta', denoise: 1, ...change.sampler }),
    node(7, 'ImageSharpen', { sharpen_radius: 1 }, { mode: change.sharpen ?? 4 }),
] });
const own = flow({});
const changes = change => changesBetween(own, flow(change));

assert.deepEqual(changes({}), [], 'the same values');
assert.deepEqual(changes({ sampler: { seed: 99 } }), [], 'a seed changes with every run');
assert.deepEqual(changes({ size: { width: 1344, height: 768 } }), [{ kind: 'size', label: '分辨率', from: '832×1216', to: '1344×768' }], 'width and height are one size');
assert.deepEqual(changes({ size: { width: 1024 } }).map(item => item.to), ['1024×1216'], 'only the width changed: still the whole size');
assert.deepEqual(changes({ sampler: { steps: 12 } }), [{ kind: 'value', label: '步数', from: '35', to: '12' }]);
assert.deepEqual(changes({ sharpen: 0 }).map(item => [item.kind, item.on]), [['switch', true]], 'a node the preset turns on');

// a LoRA's two strengths moved together are said once, of the LoRA
assert.deepEqual(changes({ lora: { strength_model: 0.5, strength_clip: 0.5 } }), [{ kind: 'value', label: '', file: 'fox.safetensors', from: '0.8', to: '0.5' }]);
assert.deepEqual(changes({ lora: { lora_name: 'cat.safetensors' } }).map(item => [item.kind, item.from, item.to]), [['model', 'fox.safetensors', 'cat.safetensors']]);

// a row of a LoRA stack: another strength, off, another file
assert.deepEqual(changes({ row: { strength: 0.4 } }), [{ kind: 'value', file: 'ink.safetensors', from: '1', to: '0.4' }]);
assert.deepEqual(changes({ row: { on: false } }), [{ kind: 'switch', file: 'ink.safetensors', on: false }]);
assert.deepEqual(changes({ row: { lora: 'oil.safetensors' } }), [{ kind: 'model', label: 'LoRA', from: 'ink.safetensors', to: 'oil.safetensors' }]);

assert.deepEqual(changes({ row: { lora: 'oil.safetensors', strength: 0.4 } }).map(item => item.kind), ['model', 'value'], 'another file and its strength');

// the same model under another path: by the hashes recorded, else a move by its file name, and said as such
const place = (from, to, hashes) => { const change = modelChange('', from, to, hashes); return change.kind === 'place' ? [change.how, change.proven] : change.kind; };
const [A, B] = ['a'.repeat(64), 'b'.repeat(64)];
assert.deepEqual(place('tile.safetensors', 'Anima\\Tile.safetensors', [A, A]), ['folder', true]);
assert.deepEqual(place('tile.safetensors', 'Anima/tile.safetensors', ['', A]), ['folder', false], 'a name alone proves no model');
assert.deepEqual(place('tile_v2.safetensors', 'Anima/Tile & Repair.safetensors', [A, A]), ['name', true]);
assert.deepEqual(place('Anima/tile.safetensors', 'Anima\\tile.safetensors'), ['spelling', false]);
assert.equal(place('tile.safetensors', 'Anima/tile.safetensors', [A, B]), 'model', 'two files of one name');
assert.equal(place('tile_v2.safetensors', 'repair.safetensors', ['', B]), 'model');
const recorded = file => ({ workflow: { extra: { anomalous_hashes: { [`2_${file}`]: { hash: A.toUpperCase() } } } } });
const hashOf = [recorded('fox.safetensors'), recorded('sd/cat.safetensors')].map(data => (id, file) => recordedHash(data, id, file));
assert.deepEqual(changesBetween(own, flow({ lora: { lora_name: 'sd/cat.safetensors' } }), undefined, { hashOf }).map(item => [item.kind, item.how]), [['place', 'name']]);
// an old record without a hash: Civitai's name for the file here is the old one, so it is likely the same; a known hash decides first
const index = { byPath: new Map([
    ['anima/tile & repair.safetensors', { site_file: 'animaTileRepair_v20.safetensors', size: 9, sha256: A }],
    ['animatilerepair_v20.safetensors', { size: 7 }],
]) };
const onlyNew = { byPath: new Map([...index.byPath].slice(0, 1)) };
const [older, newer] = ['old/animaTileRepair_v20.safetensors', 'Anima\\Tile & Repair.safetensors'];
const likely = (one, two) => likelyOneFile(onlyNew, one, two);
for (const [from, to] of [[older, newer], [newer, older]]) {
    const change = modelChange('', from, to, [], likely);
    assert.deepEqual([change.kind, change.how, change.proven], ['place', 'name', false], 'told both ways, and only as likely');
}
assert.equal(modelChange('', older, newer, [B, A], likely).kind, 'model', 'two hashes that differ are two files');
assert.equal(likelyOneFile(onlyNew, 'animaTileRepair_v10.safetensors', newer), false, 'another version');
assert.equal(likelyOneFile(index, 'animaTileRepair_v20.safetensors', newer), false, 'both here, of other sizes');
assert.equal(likelyOneFile(undefined, older, newer), false, 'the index not read');

// a hash is looked for where the card has none: in its other versions, then of the file there now
const bare = { workflow: {} };
const told = (cards, found) => { const { hashOf: of, likely: one } = filesBetween(bare, bare, cards, found); return modelChange('', older, newer, [of[0](1, older), of[1](1, newer)], one); };
const kept = { params: { model_references: [{ saved_value: older, identity: { status: 'verified', sha256: A } }] } };
assert.deepEqual([told([kept], onlyNew).how, told([kept], onlyNew).proven], ['name', true], 'another version recorded it: the same model');
assert.deepEqual([told([bare], onlyNew).how, told([bare], onlyNew).proven], ['name', false]);
assert.equal(told([bare], undefined).kind, 'model', 'nothing known: another model, as it is written');
assert.equal(recordedHash({ params: { model_references: [{ saved_value: 'x.gguf', identity: { status: 'verified', sha256: B } }] } }, 9, 'x.gguf'), B, 'or as the references keep it');
assert.equal(modelKind('AnimaLLLiteApply_sdscripts', 'lllite_name'), 'ControlNet', 'a box without a plain name goes by the kind of its model');
assert.equal(modelKind('SomeNode', 'file'), '');

// what one asks about first comes first: the size, a switch, a model, a value, the words
const all = changes({ text: { text: '1girl, fennec ears, city, night' }, sampler: { steps: 12 }, sharpen: 0, size: { width: 1024 }, lora: { lora_name: 'cat.safetensors' } });
assert.deepEqual(all.map(item => item.kind), ['size', 'switch', 'model', 'value', 'text']);

// a name of our own only for what is in the list
assert.equal(widgetLabel('sampler_name'), '采样器');
assert.equal(widgetLabel('sharpen_radius'), '');
assert.equal(widgetLabel('constructor'), '');
console.log('preset_changes: ok');

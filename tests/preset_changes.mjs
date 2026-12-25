// node tests/preset_changes.mjs — what a preset sets unlike its workflow, as facts said in words on its card
// (preset_changes.js): the size as one thing, then switched nodes, models, other values, words; a seed is none.
import assert from 'node:assert/strict';
import { readParams } from '../web/modules/param_compare.js';
import { changesBetween } from '../web/modules/preset_changes.js';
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

// what one asks about first comes first: the size, a switch, a model, a value, the words
const all = changes({ text: { text: '1girl, fennec ears, city, night' }, sampler: { steps: 12 }, sharpen: 0, size: { width: 1024 }, lora: { lora_name: 'cat.safetensors' } });
assert.deepEqual(all.map(item => item.kind), ['size', 'switch', 'model', 'value', 'text']);

// a name of our own only for what is in the list
assert.equal(widgetLabel('sampler_name'), '采样器');
assert.equal(widgetLabel('sharpen_radius'), '');
assert.equal(widgetLabel('constructor'), '');
console.log('preset_changes: ok');

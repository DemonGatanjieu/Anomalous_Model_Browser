// What each frame of a job sheet is called (web/modules/job_sheet_names.js): only what it has unlike the others, of
// its words the parts of its own, then its settings by their plain names; nothing when all are alike.
import assert from 'node:assert/strict';
import { frameNames, readModelNames, rowName, short } from '../web/modules/job_sheet_names.js';

const words = (label, more = {}) => ({ label, count: 1, values: { 6: { text: label }, ...more } });

// Settings alone: said by name, not "as the canvas is".
assert.deepEqual(frameNames([4, 8].map(steps => ({ count: 2, values: { steps } }))), ['步数 4', '步数 8']);
assert.deepEqual(frameNames([{ count: 1, values: { steps: 4, cfg: 3 } }, { count: 1, values: { steps: 8, cfg: 3 } }]), ['步数 4', '步数 8'], 'a setting all share is left out');
assert.deepEqual(frameNames([{ count: 1 }, { count: 1, values: { cfg: 5.123456 } }]), ['照画布原样', 'CFG 5.1235'], 'the one that changes nothing among others that do');
assert.deepEqual(frameNames([{ values: { 3: { cfg: 1 }, 9: { cfg: 2 } } }, { values: { 3: { cfg: 3 }, 9: { cfg: 4 } } }]), ['#3 CFG 1 · #9 CFG 2', '#3 CFG 3 · #9 CFG 4'], 'one setting of two nodes says which');

// Words: the parts not every frame has, wherever they stand; frames copied from the last begin alike.
assert.deepEqual(frameNames([words('1girl, rooftop, red umbrella, rain'), words('1girl, rooftop, blue hat, rain')]), ['red umbrella', 'blue hat']);
assert.deepEqual(frameNames([words('1girl'), words('1girl, blue hat')]), ['1girl', 'blue hat'], 'one with nothing of its own says its words');
assert.deepEqual(frameNames([words('same', { 7: { text: 'bad hands' } }), words('same', { 7: { text: 'blur' } })]), ['bad hands', 'blur'], 'only the other box differs');
assert.deepEqual(frameNames([{ prompt: 'a cat', values: { steps: 4 } }, { prompt: 'a dog', values: { steps: 8 } }]), ['a cat · 步数 4', 'a dog · 步数 8']);

// All alike: no name; one frame alone: all it sets.
assert.deepEqual(frameNames([{ count: 1 }, { count: 1 }]), ['', '']);
assert.deepEqual(frameNames([words('same'), words('same')]), ['', '']);
assert.deepEqual(frameNames([{ count: 3 }]), ['']);
assert.deepEqual(frameNames([words('a cat, a hat')]), ['a cat, a hat']);
assert.equal(rowName({ count: 1 }), '照画布原样');
assert.equal(short('abcdef', 4), 'abcd…');

// A model by the name AMB has for it, once read; till then its file's.
const rows = ['Anima\\one.safetensors', 'Anima\\two.safetensors'].map(unet_name => ({ count: 1, values: { unet_name } }));
assert.deepEqual(frameNames(rows), ['模型 one.safetensors', '模型 two.safetensors']);
let reads = 0;
globalThis.fetch = async () => { reads += 1; return { ok: true, json: async () => ({ models: [{ type: 'diffusion_models', path_idx: 0, subfolder: 'Anima', filename: 'one.safetensors', name: 'MiaoMiao', version_name: '1.5' }] }) }; };
readModelNames([{ count: 1, values: { steps: 4 } }], () => assert.fail('no model, nothing read'));
await new Promise((resolve) => { readModelNames(rows, resolve); readModelNames(rows, () => assert.fail('asked once')); });
assert.equal(reads, 1);
assert.deepEqual(frameNames(rows), ['模型 MiaoMiao · 1.5', '模型 two.safetensors']);

console.log('job_sheet_names: ok');

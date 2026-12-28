// Combos as cards (web/modules/combo_cards.js): what each brings however it was kept, strengths and words exactly as saved,
// several put together, a prompt cut into pieces to pick from, and only sure guesses about them.
import assert from 'node:assert/strict';
import { installPage } from './fake_page/dom.mjs';

installPage({});
const { STRUCTURED } = await import('../web/modules/combo_slots.js');
const { joinWords } = await import('../web/modules/prompt_composition.js');
const { aboutOf, clashes, guessAbout, partsOf, pictureTerms, piecesOf, putTogether, wordsOf } = await import('../web/modules/combo_cards.js');

const file = (type, filename, subfolder = '') => ({ type, filename, subfolder });
const girl = { about: 'character', mainModel: file('diffusion_models', 'castle.safetensors', '/Anima'), promptEn: '1girl, red hair,',
    loras: [{ ...file('loras', 'girl.safetensors', '\\people'), strength: 0.8 }, file('loras', 'plain.safetensors')] };

// ---- the kinds ----
assert.equal(aboutOf(girl), 'character');
assert.equal(aboutOf({ about: 'pose' }), '', 'a kind there is none of is no kind');
assert.equal(aboutOf({}), '');

// ---- a plain combo ----
assert.deepEqual(partsOf(girl), { main: girl.mainModel, words: '1girl, red hair,', negative: '', more: false,
    loras: [{ path: 'people/girl.safetensors', strength: 0.8, clip: null }, { path: 'plain.safetensors', strength: null, clip: null }] });
assert.deepEqual(partsOf({}), { main: null, loras: [], words: '', negative: '', more: false });

// ---- a node group: strengths from the node, a switched off one left out ----
const group = { kind: STRUCTURED, about: 'style', values: { m: 'Anima\\castle.safetensors', l: 'ink.safetensors', off: 'off.safetensors', r: 'row.safetensors', x: 'None', p: 'ink wash', n: 'blurry' }, structure: {
    nodes: [{ key: 'a', type: 'UNETLoader', widgets: [['unet_name', 'Anima\\castle.safetensors']] },
        { key: 'b', type: 'LoraLoader', widgets: [['lora_name', 'old.safetensors'], ['strength_model', 0.65], ['strength_clip', 0]] },
        { key: 'c', type: 'LoraLoader', mode: 4, widgets: [['lora_name', 'off.safetensors'], ['strength_model', 1], ['strength_clip', 1]] },
        { key: 'd', type: 'Power Lora Loader (rgthree)', widgets: [], rows: [{ on: true, lora: 'row.safetensors', strength: 1.2, strengthTwo: null }, { on: true, lora: 'None', strength: 1 }] },
        { key: 'e', type: 'CLIPTextEncode', widgets: [['text', '']] }, { key: 'f', type: 'CLIPTextEncode', widgets: [['text', '']] }],
    links: [], open: [],
    slots: [{ id: 'm', node: 'a', widget: 'unet_name', kind: 'model', folder: 'diffusion_models' }, { id: 'l', node: 'b', widget: 'lora_name', kind: 'model', folder: 'loras' },
        { id: 'off', node: 'c', widget: 'lora_name', kind: 'model', folder: 'loras' }, { id: 'r', node: 'd', widget: 'lora_1', field: 'lora', kind: 'model', folder: 'loras' },
        { id: 'x', node: 'd', widget: 'lora_2', field: 'lora', kind: 'model', folder: 'loras' },
        { id: 'p', node: 'e', widget: 'text', kind: 'text', role: 'positive' }, { id: 'n', node: 'f', widget: 'text', kind: 'text', role: 'negative' }] } };
const parts = partsOf(group);
assert.deepEqual(parts.loras, [{ path: 'ink.safetensors', strength: 0.65, clip: 0 }, { path: 'row.safetensors', strength: 1.2, clip: null }]);
assert.deepEqual([parts.main.type, parts.main.subfolder, parts.main.filename], ['diffusion_models', 'Anima', 'castle.safetensors']);
assert.deepEqual([parts.words, parts.negative], ['ink wash', 'blurry']);

// ---- put together ----
const street = { about: 'scene', promptEn: 'A wet street at night.', loras: [file('loras', 'ink.safetensors')], mainModel: file('checkpoints', 'other.safetensors') };
const all = putTogether([girl, group, street].map(data => ({ about: data.about, data })), 'running');
assert.equal(all.promptEn, '1girl, red hair, running, A wet street at night. ink wash', 'who, what, where, how it is drawn; every word as saved');
assert.deepEqual(wordsOf([{ about: 'style', data: group }, { about: 'character', data: girl }], ' '), ['1girl, red hair,', 'ink wash']);
assert.equal(all.mainModel.filename, 'castle.safetensors', 'the style says the model');
assert.deepEqual(partsOf(all).loras.map(lora => lora.path), ['people/girl.safetensors', 'plain.safetensors', 'ink.safetensors', 'row.safetensors'], 'one LoRA of two cards goes in once');
assert.equal(all.loras[2].strength, 0.65);
assert.deepEqual([all.promptNegative, all.loraNode], ['blurry', 'core']);
assert.equal(putTogether([{ about: 'scene', data: street }]).mainModel.filename, 'other.safetensors');

// ---- what to know before they are drawn ----
const here = { 'Anima/castle.safetensors': 'Anima', 'people/girl.safetensors': 'Anima', 'plain.safetensors': '', 'ink.safetensors': 'SDXL', 'row.safetensors': 'Anima' };
const ask = { find: (folder, path) => (path in here ? { path } : null), familyOf: entry => here[entry.path] };
const named = [{ name: 'Girl', about: 'character', data: girl }, { name: 'Ink', about: 'style', data: group }, { name: 'Street', about: 'scene', data: street }];
assert.deepEqual(clashes(named, 'Anima', ask), [{ kind: 'lora', name: 'Ink', base: 'SDXL' }, { kind: 'missing', name: 'Street', count: 1 }, { kind: 'lora', name: 'Street', base: 'SDXL' }]);
assert.deepEqual(clashes([{ name: 'Girl', data: { ...girl, loras: [] } }], 'SDXL', ask), [{ kind: 'words', name: 'Girl', base: 'Anima' }], 'tried on another base');
assert.deepEqual(clashes(named.slice(0, 1), '', ask), [], 'a model of no known family says nothing');
const more = { ...group, structure: { ...group.structure, nodes: [...group.structure.nodes, { key: 'z', type: 'ModelSampling', widgets: [['shift', 3]] }] } };
assert.deepEqual(clashes([{ name: 'Ink', data: more }], 'SDXL', ask).map(item => item.kind), ['lora'], 'alone it goes down whole');
assert.ok(clashes([{ name: 'Ink', data: more }, named[0]], 'Anima', ask).some(item => item.kind === 'nodes'));
assert.equal(joinWords(['a, ', '', null, 'b。', 'c']), 'a, b。 c');

// ---- a prompt in pieces ----
assert.deepEqual(piecesOf('1girl, (red hair:1.2), rain'), { pieces: ['1girl', '(red hair:1.2)', 'rain'], sentences: false });
const said = 'A young woman with long red hair stands in the rain. She holds a red umbrella, smiling softly. Soft watercolour style.';
assert.equal(piecesOf(said).pieces.length, 3);
assert.ok(piecesOf(said).sentences);
assert.deepEqual(piecesOf('红发女孩站在街上。雨在下。').pieces, ['红发女孩站在街上。', '雨在下。']);

// ---- sure guesses only ----
const guessed = { '1girl': 'character', '(red hair:1.2)': 'character', 'white dress': 'character', 'masterpiece': 'style', 'watercolor': 'style', '@someone': 'style',
    'night': 'scene', 'city street': 'scene', 'simple background': 'scene', 'smile': '', 'holding umbrella': '', 'night sky painting': '' };
for (const [piece, about] of Object.entries(guessed)) assert.equal(guessAbout(piece), about, piece);

// ---- what a card's pictures are found by ----
assert.deepEqual(pictureTerms(girl), ['1girl', 'red hair', 'girl', 'plain']);
assert.deepEqual(pictureTerms({ mainModel: file('checkpoints', 'base.safetensors') }), ['base']);
assert.deepEqual(pictureTerms({}), []);

console.log('combo cards: ok');
process.exit(0);

// The cards of the Characters page (web/modules/cast_cards.js, cast_from_picture.js): a card's words as traits, added and taken
// out with the rest left as written; what a prompt says sorted by what it is about, only when that is sure; and a picture made
// into a character, a style or a scene with its words, LoRAs and strengths as they were; what the user writes down about them
// (who it is, a note on a model, the skeleton of a pose) kept beside all that, and a card of before read as one without it; what is
// chosen on an opened card (cast_choice.js); and a card told to an AI in words and its answer put on the card (cast_brief.js).
import assert from 'node:assert/strict';
import { installPage } from './fake_page/dom.mjs';

installPage({});
const { STRUCTURED } = await import('../web/modules/combo_slots.js');
const { addTraits, bioOf, chooseFamily, chosenFamily, controlOf, dropTrait, dropWords, familyOfRefs, holdsWords, isCast, itemWords, itemsOf, leftOver, noteAt, noteOf, setBio, setControl, setNote, setNoteAt,
    sortPrompt, traitsOf, besides } = await import('../web/modules/cast_cards.js');
const { cardData, lorasOf } = await import('../web/modules/cast_from_picture.js');
const { modelRefs, modelSlots, partsOf, putTogether, wordsOf } = await import('../web/modules/combo_cards.js');

assert.deepEqual([{ about: 'character' }, { about: 'other' }, {}, null].map(isCast), [true, false, false, false]);

// ---- traits: the card's own words ----
const girl = { about: 'character', promptEn: '1girl, (red hair:1.2),\nfreckles, 1girl' };
assert.deepEqual(traitsOf(girl), ['1girl', '(red hair:1.2)', 'freckles']);
dropTrait(girl, '(red hair:1.2)');
assert.equal(girl.promptEn, '1girl,\nfreckles, 1girl', 'the others as they were written');
addTraits(girl, 'Freckles, silver hair');
assert.equal(girl.promptEn, '1girl,\nfreckles, 1girl, silver hair', 'one it has is not added again');
dropTrait(girl, 'silver hair');
dropTrait(girl, 'nothing of hers');
assert.equal(girl.promptEn, '1girl,\nfreckles, 1girl');

const told = { promptEn: 'A young woman with red hair. She has freckles. She smiles.' };
dropTrait(told, 'She has freckles.');
assert.equal(told.promptEn, 'A young woman with red hair. She smiles.');
const chinese = { promptEn: '红色短发的女孩，琥珀色眼睛，雀斑' };
dropTrait(chinese, '琥珀色眼睛');
assert.equal(chinese.promptEn, '红色短发的女孩，雀斑');
const first = { promptEn: 'solo, tall' };
dropTrait(first, 'solo');
assert.equal(first.promptEn, 'tall');
const bare = { promptEn: '' };
addTraits(bare, 'red eyes');
assert.deepEqual([bare.promptEn, traitsOf({})], ['red eyes', []]);

// Words a model knows: found however strong they are, and behind a sentence too; taken out, the rest stays as written.
const lit = { promptEn: 'A girl waits for a train at a quiet station by the sea. @painterly cine, (@Softglow_anime:1.2)' };
const lies = holdsWords(traitsOf(lit).join(', '));
assert.deepEqual(['@painterly cine', '@softglow_anime', 'station', 'cine'].map(lies), [true, true, false, false]);
dropWords(lit, ['@painterly cine', 'rain']);
assert.equal(lit.promptEn, 'A girl waits for a train at a quiet station by the sea. (@Softglow_anime:1.2)');
dropWords(lit, ['@softglow_anime']);
assert.equal(lit.promptEn, 'A girl waits for a train at a quiet station by the sea.');

// ---- a card that is a group of nodes: its boxes hold the words, what is added stands beside them ----
const group = { kind: STRUCTURED, about: 'character', values: { p: '1girl, red hair', n: 'blurry' }, structure: {
    nodes: [{ key: 'a', type: 'CLIPTextEncode', widgets: [['text', '']] }, { key: 'b', type: 'CLIPTextEncode', widgets: [['text', '']] }], links: [], open: [],
    slots: [{ id: 'p', node: 'a', widget: 'text', kind: 'text', role: 'positive' }, { id: 'n', node: 'b', widget: 'text', kind: 'text', role: 'negative' }] } };
addTraits(group, 'freckles, @ink');
dropTrait(group, 'red hair');
dropWords(group, ['@ink']);
assert.deepEqual([group.values, group.traits, traitsOf(group)], [{ p: '1girl', n: 'blurry' }, 'freckles', ['1girl', 'freckles']]);
assert.equal(partsOf(group).words, '1girl, freckles', 'drawn with both');

// ---- what a prompt is about ----
const sorted = sortPrompt('masterpiece, 1girl, red hair, hair ribbon, white dress, sitting, smile, watercolor, rainy street, 1girl, umbrella, city girl');
assert.deepEqual(sorted, { traits: ['1girl', 'red hair'], outfits: ['hair ribbon', 'white dress'], poses: ['sitting', 'smile'],
    style: ['masterpiece', 'watercolor'], scene: ['rainy street'], rest: ['umbrella', 'city girl'] }, 'what could be two things is left to the user');
assert.deepEqual(sortPrompt('红色短发，白色连衣裙，坐着，水彩，雨夜').traits, ['红色短发']);
const sentences = sortPrompt('A young woman with long red hair stands in the rain. The street is wet at night. Soft watercolour style.');
assert.deepEqual([sentences.traits.length, sentences.scene.length, sentences.style.length], [1, 1, 1]);

// ---- a picture made into a card ----
const model = (type, filename, tags = []) => ({ type, path_idx: 0, subfolder: '', filename, metadata: { baseModel: 'Illustrious', civitai_tags: tags } });
const read = { sorted, main: model('checkpoints', 'castle.safetensors'), negative: 'blurry', said: 'red hair, watercolor, umbrella, rainy street',
    loras: [['girl', ['character']], ['ink', ['style']], ['some', []]].map(([name, tags], at) => ({ model: model('loras', `${name}.safetensors`, tags), lora: { name, strength_model: 0.5 + at / 10, strength_clip: 0.4 } })) };
const pic = `${'a'.repeat(24)}.webp`, image = { filename: 'a.png', subfolder: 'day' };
const her = cardData('character', { read, pic, image });
assert.deepEqual([her.about, her.promptEn, her.promptNegative, her.cover_pic, her.baseModel], ['character', '1girl, red hair', 'blurry', pic, 'Illustrious']);
assert.deepEqual(her.cover_image, { type: 'output', ...image });
assert.deepEqual(her.loras.map(lora => [lora.filename, lora.strength]), [['girl.safetensors', 0.5], ['some.safetensors', 0.7]], 'one that says nothing goes with whose card it is');
assert.deepEqual(['outfits', 'poses', 'styles'].map(kind => itemsOf(her, kind).map(item => [item.words, item.pic])),
    [[['hair ribbon, white dress', pic]], [['sitting, smile', pic]], [['masterpiece, watercolor', pic]]]);
assert.deepEqual(her.styles[0].loras.map(lora => [lora.filename, lora.strength]), [['ink.safetensors', 0.6]]);
assert.deepEqual(leftOver(her), ['umbrella'], 'to be added by a press; what is of the place is not offered for her');

const ink = cardData('style', { read, pic, image });
assert.deepEqual([ink.promptEn, ink.loras.map(lora => lora.filename), ink.mainModel.filename, ink.outfits], ['masterpiece, watercolor', ['ink.safetensors', 'some.safetensors'], 'castle.safetensors', undefined]);
const street = cardData('scene', { read, pic });
assert.deepEqual([street.promptEn, street.mainModel, 'promptNegative' in street, street.cover_image], ['rainy street', null, false, null]);
const plain = cardData('character', { pic });
assert.deepEqual([plain.promptEn, plain.loras, plain.outfits, plain.cover_pic], ['', [], undefined, pic], 'a picture that says nothing is a card all the same');

// ---- drawn: who, in what, doing what, where, how ----
assert.equal(itemWords({ name: '水手服', words: ' ' }), '水手服', 'an outfit without words goes by its name');
assert.equal(itemWords({ name: '自然站立', words: '', control_ref: { id: 'stand', kind: 'pose', name: '' } }), '', 'a skeleton shows the pose: its name stays out of the prompt');
assert.equal(itemWords(null), '');
const cards = [{ about: 'character', data: her }, { about: 'scene', data: street }, { about: 'style', data: { promptEn: 'ink wash', loras: her.styles[0].loras } }];
const extra = [itemWords({ name: '水手服' }), itemWords(her.poses[0]), 'on a swing'];
assert.deepEqual(wordsOf(cards, extra), ['1girl, red hair', '水手服', 'sitting, smile', 'on a swing', 'rainy street', 'ink wash']);
const all = putTogether(cards, extra);
assert.deepEqual([all.mainModel.filename, partsOf(all).loras.map(lora => lora.path)], ['castle.safetensors', ['girl.safetensors', 'some.safetensors', 'ink.safetensors']]);

// An outfit with a LoRA of its own brings it, as strong as it was set, and no word twice; what a picture's LoRA is for is in its tags.
const coat = { ...model('loras', 'coat.safetensors', ['clothing']), strength: 0.7 };
const worn = putTogether([...cards, { about: '', data: { loras: [coat, { ...her.styles[0].loras[0], strength: 1 }] } }], extra);
assert.deepEqual(partsOf(worn).loras.map(lora => [lora.path, lora.strength]).slice(-2), [['ink.safetensors', 0.6], ['coat.safetensors', 0.7]], 'one that is in already stays as it was');
assert.equal(worn.promptEn, all.promptEn);
const dressed = { loras: [...read.loras, { model: model('loras', 'coat.safetensors', ['clothing']), lora: { strength_model: 0.7, strength_clip: 0.7 } }] };
assert.deepEqual(['outfits', 'poses', 'styles'].map(kind => lorasOf(dressed, kind).map(lora => lora.filename)), [['coat.safetensors'], [], ['ink.safetensors']]);
const own = putTogether([{ about: 'character', data: her }, { about: 'style', data: { mainModel: model('checkpoints', 'paint.safetensors') } }]);
assert.equal(own.mainModel.filename, 'paint.safetensors', 'a style with a main model of its own is drawn with that');

// ---- what the user writes down, each of it optional: an older card is read as one without, and a file that was saved says all of it again ----
const before = { about: 'character', promptEn: '1girl', note: 'shy, likes rain', loras: [{ type: 'loras', filename: 'girl.safetensors', strength: 0.85, clip: 0.4 }], poses: [{ id: 'p', name: 'sitting' }] };
const asSaved = JSON.stringify(before);
assert.deepEqual([bioOf(before), noteOf(before.loras[0]), controlOf(before.poses[0]), chosenFamily(before)], ['shy, likes rain', '', null, '']);
assert.deepEqual([bioOf({}), bioOf(null), bioOf({ bio: 3 }), noteOf(undefined), controlOf(null), chosenFamily(undefined)], ['', '', '', '', null, '']);
assert.equal(JSON.stringify(before), asSaved, 'reading changes nothing');
const wanted = putTogether([{ about: 'character', data: before }]);
setBio(before, 'shy, likes rain and tea');
setNote(before.loras[0], '超 0.85 会崩眼');
setControl(before.poses[0], { id: 'sit_01', kind: 'pose', name: '坐着', extra: 1 });
chooseFamily(before, 'Anima');
const again = JSON.parse(JSON.stringify(before));
assert.deepEqual([bioOf(again), again.note, noteOf(again.loras[0]), controlOf(again.poses[0]), chosenFamily(again)],
    ['shy, likes rain and tea', 'shy, likes rain', '超 0.85 会崩眼', { id: 'sit_01', kind: 'pose', name: '坐着' }, 'Anima']);
assert.deepEqual([again.loras[0].strength, again.loras[0].clip, again.promptEn], [0.85, 0.4, '1girl'], 'no strength and no word is touched');
assert.deepEqual(putTogether([{ about: 'character', data: again }]), wanted, 'what is drawn is the same with notes as without');
setNote(again.loras[0], '  ');
setControl(again.poses[0], null);
chooseFamily(again, '');
assert.deepEqual(['note' in again.loras[0], 'control_ref' in again.poses[0], 'ecosystem' in again], [false, false, false]);
setBio(again, '');
assert.equal(bioOf(again), '', 'emptied is empty, not the older note again');
for (const control_ref of ['sit', { id: 3, kind: 'pose' }, { id: 'a', kind: 'lora' }, { kind: 'pose' }]) assert.equal(controlOf({ control_ref }), null);

// A group of nodes has the notes on its models beside its nodes: neither a node nor a value of it changes, and an older one has none.
const nodes = { kind: STRUCTURED, about: 'style', values: { m: 'Anima\\castle.safetensors', l: 'ink\\wash.safetensors', r: 'plain.safetensors' }, structure: { links: [], open: [],
    nodes: [{ key: 'a', type: 'UNETLoader', widgets: [['unet_name', '']] }, { key: 'b', type: 'LoraLoader', widgets: [['lora_name', ''], ['strength_model', 0.65], ['strength_clip', 0.4]] }, { key: 'c', type: 'LoraLoaderModelOnly', widgets: [['lora_name', ''], ['strength_model', 0.3]] }],
    slots: [{ id: 'm', node: 'a', widget: 'unet_name', kind: 'model', folder: 'diffusion_models' }, { id: 'l', node: 'b', widget: 'lora_name', kind: 'model', folder: 'loras' }, { id: 'r', node: 'c', widget: 'lora_name', kind: 'model', folder: 'loras' }] } };
const asKept = JSON.stringify(nodes), brought = partsOf(nodes);
assert.deepEqual([modelRefs(nodes).map(([, path]) => noteAt(nodes, path)), JSON.stringify(nodes)], [['', '', ''], asKept], 'reading one of before writes nothing');
setNoteAt(nodes, 'ink/wash.safetensors', '超 0.7 会糊');
setNoteAt(nodes, 'Anima/castle.safetensors', '28 步最稳');
const { model_notes: noted, ...untouchedNodes } = JSON.parse(JSON.stringify(nodes));
assert.deepEqual([noted, JSON.stringify(untouchedNodes)], [{ 'ink/wash.safetensors': '超 0.7 会糊', 'Anima/castle.safetensors': '28 步最稳' }, asKept]);
assert.deepEqual([noteAt(nodes, 'ink\\wash.safetensors'), noteAt(nodes, 'plain.safetensors'), partsOf(nodes)], ['超 0.7 会糊', '', brought]);
setNoteAt(nodes, 'ink/wash.safetensors', ' ');
assert.deepEqual(nodes.model_notes, { 'Anima/castle.safetensors': '28 步最稳' });
setNoteAt(nodes, 'Anima/castle.safetensors', '');
assert.equal(JSON.stringify(nodes), asKept, 'emptied, they leave no trace');
// Its models one by one, each with the slot another goes into: what draws, the LoRAs with their node's strength, then what helps; one switched off is not among them.
const wired = { ...nodes, values: { ...nodes.values, v: 'fine.vae.pt', none: 'None' }, structure: { ...nodes.structure, nodes: [...nodes.structure.nodes, { key: 'd', type: 'VAELoader', widgets: [] }],
    slots: [{ id: 'v', node: 'd', widget: 'vae_name', kind: 'model', folder: 'vae' }, { id: 'none', node: 'd', widget: 'other', kind: 'model', folder: 'vae' }, ...nodes.structure.slots] } };
assert.deepEqual(modelSlots(wired).map(({ slot, type, subfolder, filename, strength }) => [slot, type, subfolder, filename, strength]), [['m', 'diffusion_models', 'Anima', 'castle.safetensors', undefined],
    ['l', 'loras', 'ink', 'wash.safetensors', 0.65], ['r', 'loras', '', 'plain.safetensors', partsOf(nodes).loras[1].strength ?? 1], ['v', 'vae', '', 'fine.vae.pt', undefined]]);
const asleep = { ...nodes, structure: { ...nodes.structure, nodes: nodes.structure.nodes.map(node => (node.key === 'b' ? { ...node, mode: 4 } : node)) } };
assert.deepEqual([modelSlots(asleep).map(({ slot }) => slot), modelSlots({ kind: STRUCTURED })], [['m', 'r'], []]);

// What else its prompts say: the negative one of either kind, and a box that does not say what it is for; nothing written, nothing listed.
const says = (data) => besides(data).map(({ negative, name, get }) => [negative, name, get()]);
assert.deepEqual([says({}), says({ promptNegative: ' ' }), says({ promptEn: 'a', promptNegative: 'blurry' })], [[], [], [[true, '', 'blurry']]]);
const boxes = { kind: STRUCTURED, values: { p: '1girl', n: 'blurry', q: 'soft light', e: '' }, structure: { nodes: [], links: [], slots: [['p', 'positive'], ['n', 'negative'], ['q', '', '第二段'], ['e', 'negative']]
    .map(([id, role, label = '']) => ({ id, node: id, widget: 'text', kind: 'text', role, label })) } };
assert.deepEqual(says(boxes), [[true, '', 'blurry'], [false, '第二段', 'soft light']], 'the core prompt is not said twice');
const [line] = besides(boxes);
line.set('');
assert.deepEqual([boxes.values, line.get(), says(boxes).length], [{ p: '1girl', n: '', q: 'soft light', e: '' }, '', 1], 'the line on the page still writes to its box once emptied');
line.set('lowres');
const flat = { promptNegative: 'blurry' };
besides(flat)[0].set('lowres');
assert.deepEqual([partsOf(boxes).negative, partsOf(flat).negative], ['lowres', 'lowres'], 'and goes along to the canvas');

for (const model_notes of ['x', null, { 'plain.safetensors': 3 }]) assert.equal(noteAt({ ...nodes, model_notes }, 'plain.safetensors'), '');
assert.equal(noteAt({ loras: [{ filename: 'wash.safetensors', subfolder: 'ink', note: 'own' }] }, 'ink/wash.safetensors'), 'own', 'any other card has them on the model');
assert.equal(noteAt({ loras: [{ filename: 'wash.safetensors', note: 'own' }, { filename: 'big_wash.safetensors' }] }, 'big_wash.safetensors'), '', 'and never that of a file whose name ends alike');

// The base model a card is for: its main model's, else the one its LoRAs agree on; two that disagree say nothing.
const bases = { 'a.safetensors': 'Anima', 'b.safetensors': 'Anima', 'c.safetensors': 'MOSS', 'main.safetensors': 'MOSS' };
const baseOf = (folder, path) => bases[path] || '';
const familyWith = (...names) => familyOfRefs(modelRefs({ mainModel: names.includes('main') ? model('checkpoints', 'main.safetensors') : null, loras: names.filter(name => name !== 'main').map(name => ({ filename: `${name}.safetensors` })) }), baseOf);
assert.deepEqual([familyWith(), familyWith('a', 'b'), familyWith('a', 'c'), familyWith('a', 'main'), familyWith('a', 'unknown')], ['', 'Anima', '', 'MOSS', 'Anima']);

// ---- what is chosen: one of a row, as long as the page; a card is read whole before its words go in ----
const { castChoice } = await import('../web/modules/cast_choice.js');
const lin = { filename: 'lin.json', name: '林汐', data: { about: 'character', promptEn: 'silver hair', outfits: [{ id: 'o1', name: '水手服', words: 'sailor uniform', loras: [{ ...model('loras', 'a.safetensors'), strength: 0.7, note: '别超 0.8' }] }, { id: 'o2', name: '泳装' }],
    poses: [{ id: 'p1', name: '挥手', words: '', control_ref: { id: 'wave', kind: 'pose', name: '挥手' } }], styles: [{ id: 's1', name: '清透', words: 'pale', note: '不适合夜景' }] } };
const choice = castChoice(lin);
assert.deepEqual(choice.rows, ['outfits', 'poses', 'style', 'scene']);
assert.deepEqual(choice.rows.map(row => choice.chosen(row)?.name), ['水手服', undefined, '清透', undefined], 'opened as her picture has her');
choice.take([{ filename: 'lin.json', name: '林汐', card: { about: 'character' } }, { filename: 'sea.json', name: '海边', card: { about: 'scene' } }]);
choice.toggle('poses', 'p1');
choice.toggle('scene', 'sea.json');
assert.deepEqual([choice.unread(), choice.now().cards.length], [['sea.json'], 3], 'a scene not read yet has no words to give');
choice.whole.set('sea.json', { data: { about: 'scene', promptEn: 'beach' } });
assert.deepEqual(wordsOf(choice.now().cards, choice.now().extra), ['silver hair', 'sailor uniform', 'beach', 'pale'], 'the skeleton shows the pose: its name is no word');
assert.deepEqual([choice.now().control.id, choice.now().cards.map(card => card.name)], ['wave', ['林汐', '清透', '海边', '水手服']]);
assert.deepEqual(putTogether(choice.now().cards).loras.map(lora => [lora.filename, lora.strength]), [['a.safetensors', 0.7]]);
assert.equal(castChoice(lin).chosen('poses').name, '挥手', 'the same when the card is opened again');
choice.toggle('outfits', 'o1');
choice.take([]);
assert.deepEqual(choice.rows.map(row => choice.chosen(row)?.name), [undefined, '挥手', '清透', undefined], 'let go, and gone with its card');
choice.clear();
assert.equal(choice.any(), false);

// ---- told to an AI, and its answer ----
const { translate: t } = await import('../web/modules/locales.js');
const { castBrief, fillAnswer, readAnswer } = await import('../web/modules/cast_brief.js');
setBio(lin.data, '在海边长大，\n喜欢汽水');
assert.ok(castBrief({ ...lin, data: { ...lin.data, promptNegative: 'extra fingers' } }, { entries: [], nameOf: () => '' }).includes('extra fingers'));
assert.ok(!castBrief(lin, { entries: [], nameOf: () => '' }).includes(t('castBriefNegative', { text: '' }).trim()), 'none is not spoken of');
const chosenNow = [['服装', { name: '水手服', item: lin.data.outfits[0] }], ['动作', { name: '挥手', item: lin.data.poses[0] }]].map(([label, entry]) => ({ label, entry }));
const brief = castBrief(lin, { entries: chosenNow, extra: '黄昏', family: 'Anima', nameOf: (folder, path) => `<${path}>` });
for (const part of ['林汐', 'Anima', '在海边长大， 喜欢汽水', 'silver hair', 'sailor uniform', '<a.safetensors>', '0.7', '别超 0.8', 'wave', '黄昏']) assert.ok(brief.includes(part), `${part} in\n${brief}`);
const ofNodes = castBrief({ name: '水墨', data: { ...nodes, model_notes: { 'ink/wash.safetensors': '超 0.7 会糊' } } }, { entries: [], nameOf: (folder, path) => `<${path}>` }).split('\n');
assert.ok(ofNodes.some(line => line.includes('<ink/wash.safetensors>') && line.includes('0.65') && line.includes('超 0.7 会糊')), ofNodes.join('\n'));
assert.equal(ofNodes.filter(line => line.includes('会糊')).length, 1, 'on the one it is about');
assert.ok(castBrief({ ...lin, data: { ...lin.data, promptEn: 'word, '.repeat(900), outfits: [] } }, { entries: [], nameOf: () => '' }).length < 1900, 'it fits a message');
const answered = readAnswer('好的，看完了：\n- **特征**：freckles, silver hair\n1. 服装：舞台装 | idol costume, ribbons\n服装：水手服 | navy sailor uniform\nPose: running\n画风：无\n小传：另一个说法\n提示：别太暗');
assert.deepEqual(answered, { traits: 'freckles, silver hair', outfits: [{ name: '舞台装', words: 'idol costume, ribbons' }, { name: '水手服', words: 'navy sailor uniform' }], poses: [{ name: 'running', words: '' }], styles: [], bio: '另一个说法' });
assert.equal(readAnswer('画好了，你看看：很漂亮'), null);
const untouched = JSON.stringify(lin.data);
const undo = fillAnswer(lin.data, answered);
assert.deepEqual([lin.data.promptEn, lin.data.outfits.map(item => item.name), lin.data.outfits[0].words, lin.data.poses.length, bioOf(lin.data)],
    ['silver hair, freckles', ['水手服', '泳装', '舞台装'], 'sailor uniform', 2, '在海边长大，\n喜欢汽水'], 'only what was not there');
undo();
assert.equal(JSON.stringify(lin.data), untouched);

console.log('cast cards: ok');
process.exit(0);

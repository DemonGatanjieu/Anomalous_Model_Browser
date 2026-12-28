// The cards of the Characters page (web/modules/cast_cards.js, cast_from_picture.js): a card's words as traits, added and taken
// out with the rest left as written; what a prompt says sorted by what it is about, only when that is sure; and a picture made
// into a character, a style or a scene with its words, LoRAs and strengths as they were.
import assert from 'node:assert/strict';
import { installPage } from './fake_page/dom.mjs';

installPage({});
const { STRUCTURED } = await import('../web/modules/combo_slots.js');
const { addTraits, dropTrait, isCast, itemWords, itemsOf, leftOver, sortPrompt, traitsOf } = await import('../web/modules/cast_cards.js');
const { cardData, lorasOf } = await import('../web/modules/cast_from_picture.js');
const { partsOf, putTogether, wordsOf } = await import('../web/modules/combo_cards.js');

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

// ---- a card that is a group of nodes: its boxes hold the words, what is added stands beside them ----
const group = { kind: STRUCTURED, about: 'character', values: { p: '1girl, red hair', n: 'blurry' }, structure: {
    nodes: [{ key: 'a', type: 'CLIPTextEncode', widgets: [['text', '']] }, { key: 'b', type: 'CLIPTextEncode', widgets: [['text', '']] }], links: [], open: [],
    slots: [{ id: 'p', node: 'a', widget: 'text', kind: 'text', role: 'positive' }, { id: 'n', node: 'b', widget: 'text', kind: 'text', role: 'negative' }] } };
addTraits(group, 'freckles');
dropTrait(group, 'red hair');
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

console.log('cast cards: ok');
process.exit(0);

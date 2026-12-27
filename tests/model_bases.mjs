// The models page's base model filter (web/modules/model_bases.js).
import assert from 'node:assert/strict';
import { baseFamily, countBases, inFamily, namesBase, saysOnlyBase, splitBaseHead } from '../web/modules/model_bases.js';

const model = (baseModel, base_guess = '') => ({ metadata: { baseModel, base_guess } });

// Spellings of one family are one; the header's guess counts when nothing was scanned.
assert.equal(baseFamily(model('SDXL 1.0')), 'SDXL');
assert.equal(baseFamily(model('', 'SDXL')), 'SDXL');
assert.equal(baseFamily(model('Flux.1 D')), 'Flux');
assert.equal(baseFamily(model('Illustrious')), 'Illustrious');
assert.equal(baseFamily(model('Unknown')), '');
assert.equal(baseFamily({}), '');

const list = [model('SDXL 1.0'), model('SDXL'), model('Illustrious'), model(''), model('Pony'), model('Pony')];
assert.deepEqual(countBases(list), [['Pony', 2], ['SDXL', 2], ['Illustrious', 1], ['', 1]]);
assert.equal(list.filter(item => inFamily(item, 'SDXL')).length, 2);
assert.equal(list.filter(item => inFamily(item, '')).length, 1);
assert.equal(list.filter(item => inFamily(item, null)).length, 6);

// A bracket that only says the model's own base goes from the card, as the badge says it.
const rest = (name, base) => splitBaseHead(name, model(base))[1];
assert.deepEqual(splitBaseHead('[Anima] Artist Style', model('Anima')), ['[Anima] ', 'Artist Style']);
assert.equal(rest('[MOSS & Krea2 & Anima & IL] MeioN', 'MOSS Image'), 'MeioN');
assert.equal(rest('[MOSSH3 image] onineko style', 'MOSS Image'), 'onineko style');
assert.equal(rest('【Illustrious】触手', 'Illustrious'), '触手');
// It stays when it says something else: another base than the badge, a kind, or it is the whole name.
assert.equal(rest('[NoobAI-XL 1.0] Furau Style', 'Illustrious'), '[NoobAI-XL 1.0] Furau Style');
assert.equal(rest('[Game Art Style] Memorial Lobby', 'Illustrious'), '[Game Art Style] Memorial Lobby');
assert.equal(rest('[Anima] Style', ''), '[Anima] Style');
assert.equal(rest('[Anima]', 'Anima'), '[Anima]');

for (const word of ['anima', 'Anima 2.9b', 'moss image', 'krea2', 'flux1.d', 'kontext', 'sd 1.5', 'SDXL 1.0', 'pony diffusion', 'pony diffusion v6 xl', 'noobai xl', 'IL', 'MOSSH3 image', 'krea 2', 'wan 2.2 i2v', 'z image turbo']) assert.deepEqual([namesBase(word), saysOnlyBase(word)], [true, true], word);
for (const word of ['anime', 'animal', 'animation', 'ponytail', 'illustration', 'mossy', 'want', 'chromatic', 'style']) assert.deepEqual([namesBase(word), saysOnlyBase(word)], [false, false], word);
// A tag that goes on to say something is a tag of its own.
for (const word of ['moss image editing', 'anima style', 'flux lora pack', 'qwen edition', 'MossKrea2']) assert.deepEqual([namesBase(word), saysOnlyBase(word)], [true, false], word);

console.log('model_bases: ok');

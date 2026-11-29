// Plain words for an AI's canvas change (web/modules/node_guide.js): everyday nodes need none, a known rare node
// has its words in both languages and says whether it may be bypassed, an unknown one says so with its type;
// a size that grew big is named once a node, with both sides; numbers are told apart from text.
import assert from 'node:assert/strict';
import { bothNumbers, nodeGuide, sizeNotes } from '../web/modules/node_guide.js';
import { i18n } from '../web/modules/locales.js';

globalThis.anomalous_browser_lang = 'zh';
assert.equal(nodeGuide('KSampler'), null);
assert.equal(nodeGuide(''), null);
const slg = nodeGuide('SkipLayerGuidanceDiTSimple');
assert.ok(slg.known && slg.tune && slg.text.startsWith('跳层引导'));
assert.equal(nodeGuide('UpscaleModelLoader').tune, false, 'a loader carries the run: no bypass offered');
const unknown = nodeGuide('SomePackNode');
assert.ok(!unknown.known && unknown.text.includes('SomePackNode'));

// Every node with words has them in both languages, none leaning on the line before it.
const keys = Object.keys(i18n.zh).filter(key => key.startsWith('nodeGuide_'));
assert.ok(keys.length >= 30);
for (const key of keys) {
    assert.ok(i18n.en[key], `en missing ${key}`);
    assert.ok(!/同上|as above/i.test(i18n.zh[key] + i18n.en[key]), `${key} reads alone`);
}

// Sizes: one note a node, on its last size change, both sides named; a smaller or modest size says nothing.
const latent = (widget, before, after, node = '空Latent图像 #4') => ({ kind: 'changed', node, widget, before, after });
const changes = [latent('width', '832', '1536'), latent('height', '1216', '1536'), latent('width', '1024', '768', 'Other #9'),
    latent('steps', '20', '3000')];
const notes = sizeNotes(changes);
assert.equal(notes.size, 1);
assert.ok(notes.get(changes[1]).includes('1536×1536'));
assert.equal(sizeNotes([latent('width', '512', '1024')]).size, 0);
globalThis.anomalous_browser_lang = 'en';
assert.ok(sizeNotes(changes).get(changes[1]).startsWith('Set to 1536×1536'));

assert.equal(bothNumbers(latent('width', '832', '1536')), true);
assert.equal(bothNumbers({ before: 'a cat', after: 'a dog' }), false);
assert.equal(bothNumbers({ before: '', after: '3' }), false);
console.log('node guide: ok');

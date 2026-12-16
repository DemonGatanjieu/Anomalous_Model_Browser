import assert from 'node:assert/strict';
import { initialHints, initialMode, mediaRef, policy, screenRating } from '../web/modules/media_visibility.js';
import { i18n } from '../web/modules/locales.js';
import '../web/modules/locales_gallery.js';
import { matchesModelQuery } from '../web/modules/ui_model_search.js';

const tagged = { filename: 'test.sft', metadata: { civitai_tags: ['Ink wash', 'Style'], trainedWords: ['trigger'] } };
assert.ok(matchesModelQuery(tagged, 'TEST ink'));
assert.ok(matchesModelQuery(tagged, '#ink WASH'));
assert.ok(matchesModelQuery(tagged, '#'));
assert.ok(!matchesModelQuery(tagged, '#ink'));
assert.ok(!matchesModelQuery(tagged, '#trigger'));
assert.ok(!matchesModelQuery({}, '#'));

assert.equal(initialMode(), 'all');
assert.equal(initialHints(), false);
const hinted = { stamp: '1', rating: 'unknown', promptHint: true };
assert.equal(screenRating(hinted), 'hint');
assert.equal(screenRating({ ...hinted, rating: 'safe' }), 'safe');
assert.equal(screenRating({ ...hinted, stamp: '' }), null);
assert.deepEqual(['all', 'blur', 'hide', 'sfw'].map(m => policy(m, screenRating(hinted))), ['show', 'blur', 'blur', 'hide']);
for (const [mode, actions] of Object.entries({
    all: ['show', 'show', 'show', 'show'], blur: ['show', 'show', 'blur', 'blur'],
    hide: ['show', 'show', 'blur', 'hide'], sfw: ['show', 'hide', 'hide', 'hide'],
})) {
    assert.deepEqual(['safe', 'unknown', 'sensitive', 'adult'].map(value => policy(mode, value)), actions);
}
globalThis.location = new URL('http://localhost/');
assert.equal(mediaRef('/view?filename=a.png&type=input'), null);
assert.equal(mediaRef('https://example.org/view?filename=a.png&type=output'), null);
assert.equal(mediaRef('/anomalous/output_preview?filename=a.png').type, 'output');
assert.equal(mediaRef('/anomalous/image?type=loras&path_idx=2&filename=a.preview.jpg').path_idx, '2');
for (const key of Object.keys(i18n.zh).filter(k => /^(vis|gf|mark|rate_)/.test(k))) assert.ok(i18n.en[key], key);

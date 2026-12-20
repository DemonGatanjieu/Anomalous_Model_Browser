import assert from 'node:assert/strict';
import { choicesOf, customRatingChoices, galleryListKey, initialCustom, initialMode, manualPolicy, mediaRef, policy, screenRating, showsHiddenItems } from '../web/modules/media_visibility.js';
import { reasonText } from '../web/modules/ui_mask_reason.js';
import { modelVeil, offered } from '../web/modules/media_veils.js';
import { i18n } from '../web/modules/locales.js';
import '../web/modules/locales_gallery.js';
import { countModelTags, matchesModelTags } from '../web/modules/ui_model_tag_filter.js';
import { matchesModelQuery } from '../web/modules/ui_model_search.js';
import { pickerCatalog } from '../web/modules/ui_gallery_models.js';

const byFolder = new Map([
    ['base', { type: 'checkpoints', subfolder: 'line\\art', filename: 'draw.sft', civitai_name: 'Draw', version_name: 'v2' }],
    ['unet', { type: 'diffusion_models', filename: 'light.gguf', base_guess: 'SDXL' }],
    ['alias', { type: 'unet', filename: 'light.gguf' }],
    ['lora', { type: 'loras', filename: 'draw.sft', name: 'My brush' }],
    ['other', { type: 'vae', filename: 'skip.sft' }],
]);
const bases = pickerCatalog({ byFolder }, false);
assert.deepEqual([...bases.keys()], ['line/art/draw.sft', 'light.gguf']);
assert.equal(bases.get('line/art/draw.sft').name, 'Draw · v2');
assert.equal(bases.get('light.gguf').metadata.base_guess, 'SDXL');
const loras = pickerCatalog({ byFolder }, true);
assert.equal(loras.size, 1);
assert.equal(loras.get('draw.sft').name, 'My brush');

const tagged = { filename: 'test.sft', metadata: { civitai_tags: ['Ink wash', 'Style'], trainedWords: ['trigger'] } };
assert.ok(matchesModelQuery(tagged, 'TEST ink'));
assert.ok(matchesModelQuery(tagged, '#ink WASH'));
assert.ok(matchesModelQuery(tagged, '#'));
assert.ok(!matchesModelQuery(tagged, '#ink'));
assert.ok(!matchesModelQuery(tagged, '#trigger'));
assert.ok(!matchesModelQuery({}, '#'));

assert.equal(initialMode(), 'all');
const automatic = { stamp: '1', rating: 'adult', automatic: true };
assert.equal(screenRating(automatic), 'adult');
assert.equal(screenRating({ ...automatic, rating: 'safe' }), 'safe');
assert.equal(screenRating({ ...automatic, stamp: '' }), null);
assert.deepEqual(['all', 'blur', 'hide', 'sfw'].map(m => policy(m, screenRating(automatic))), ['show', 'blur', 'hide', 'hide']);
const other = { metadata: { civitai_tags: ['INK WASH', 'Ink wash', 'Character'] } };
assert.deepEqual(countModelTags([tagged, other, {}])[0], { name: 'Ink wash', key: 'ink wash', count: 2 });
assert.ok(matchesModelTags(other, new Set(['style', 'character'])));
assert.ok(!matchesModelTags(other, new Set(['style'])));
assert.ok(matchesModelTags(tagged, new Set()));
for (const [mode, actions] of Object.entries({
    all: ['show', 'show', 'show', 'show'], blur: ['show', 'show', 'blur', 'blur'],
    hide: ['show', 'show', 'blur', 'hide'], sfw: ['show', 'hide', 'hide', 'hide'],
})) {
    assert.deepEqual(['safe', 'unknown', 'sensitive', 'adult'].map(value => policy(mode, value)), actions);
}
// Row 4 (manual veils): Off shows in UI, Light blurs, Standard applies per-item rules, Green blocks all with no peek.
for (const [mode, [blurred, hidden]] of Object.entries({
    all: [['show', 'show', 'show', 'show'], ['show', 'show', 'show', 'show']],
    blur: [['blur', 'blur', 'blur', 'blur'], ['blur', 'blur', 'blur', 'blur']],
    hide: [['blur', 'blur', 'blur', 'hide'], ['hide', 'hide', 'hide', 'hide']],
    sfw: [['hide', 'hide', 'hide', 'hide'], ['hide', 'hide', 'hide', 'hide']],
})) {
    assert.deepEqual(['safe', 'unknown', 'sensitive', 'adult'].map(value => policy(mode, value, 'blur')), blurred, mode + ':blur');
    assert.deepEqual(['safe', 'unknown', 'sensitive', 'adult'].map(value => policy(mode, value, 'hide')), hidden, mode + ':hide');
    assert.deepEqual(['safe', 'unknown', 'sensitive', 'adult'].map(value => policy(mode, value, 'cover')), hidden, mode + ':cover');
    // The 「不显示」 view blurs each one, whatever its rating; never revealed in a demo.
    assert.ok(['safe', 'unknown', 'sensitive', 'adult'].every(value => policy(mode, value, 'gone') === (mode === 'sfw' ? 'hide' : 'blur')), mode);
}
// 「自定义」: sensitive, R18+, unrated and manual each get their own choice; safe always shows unless manual hides it.
const own = { sensitive: 'show', adult: 'blur', unknown: 'hide', manual: 'hide' };
assert.deepEqual(['safe', 'unknown', 'sensitive', 'adult'].map(value => policy('custom', value, '', own)), ['show', 'hide', 'show', 'blur']);
assert.equal(policy('custom', 'sensitive', 'blur', own), 'blur');
assert.equal(policy('custom', 'safe', 'hide', own), 'hide');
assert.equal(policy('custom', 'safe', 'hide', { ...own, manual: 'show' }), 'show');
assert.equal(policy('custom', 'safe', 'hide', { ...own, manual: 'blur' }), 'blur');
assert.equal(policy('custom', 'unknown', 'blur', { ...own, manual: 'blur' }), 'hide');
assert.equal(manualPolicy('all'), 'show');
assert.equal(manualPolicy('blur'), 'blur');
assert.equal(manualPolicy('hide'), 'hide');
assert.equal(manualPolicy('sfw'), 'hide');
assert.equal(manualPolicy('custom', { ...own, manual: 'show' }), 'show');
assert.equal(showsHiddenItems('all'), true);
assert.equal(showsHiddenItems('blur'), true);
assert.equal(showsHiddenItems('hide'), false);
assert.equal(showsHiddenItems('sfw'), false);
assert.equal(showsHiddenItems('custom', { ...own, manual: 'blur' }), true);
assert.deepEqual(customRatingChoices(own), { sensitive: 'show', adult: 'blur', unknown: 'hide' });
assert.deepEqual(initialCustom(), { sensitive: 'blur', adult: 'hide', unknown: 'show', manual: 'hide' });
// The shield's four rows for each level; custom shows its own.
assert.deepEqual(choicesOf('hide'), { sensitive: 'blur', adult: 'hide', unknown: 'show', manual: 'hide' });
assert.deepEqual(choicesOf('blur'), { sensitive: 'blur', adult: 'blur', unknown: 'show', manual: 'blur' });
assert.deepEqual(choicesOf('all'), { sensitive: 'show', adult: 'show', unknown: 'show', manual: 'show' });
assert.deepEqual(choicesOf('sfw'), { sensitive: 'hide', adult: 'hide', unknown: 'hide', manual: 'hide' });
assert.deepEqual(choicesOf('custom', own), own);
// Which shield switches change the Gallery's server-filtered list (including Row 4 hidden-item visibility).
assert.equal(galleryListKey('all'), '|h:1');
assert.equal(galleryListKey('blur'), '|h:1');
assert.equal(galleryListKey('hide'), 'adult|h:0');
assert.equal(galleryListKey('hide'), galleryListKey('custom', { sensitive: 'show', adult: 'hide', unknown: 'show', manual: 'hide' }));
assert.notEqual(galleryListKey('blur'), galleryListKey('hide'));
assert.notEqual(galleryListKey('custom', { sensitive: 'show', adult: 'hide', unknown: 'show', manual: 'hide' }),
    galleryListKey('custom', { sensitive: 'show', adult: 'hide', unknown: 'show', manual: 'show' }));
assert.equal(galleryListKey('sfw'), 'sfw');
assert.notEqual(galleryListKey('sfw'), galleryListKey('custom', { sensitive: 'hide', adult: 'hide', unknown: 'hide', manual: 'hide' }));
// Why it is covered, in one plain line.
assert.match(reasonText('sensitive', { by: 'prompt', word: 'bikini' }), /bikini/);
assert.match(reasonText('adult', { by: 'own' }), /R18\+/);
assert.notEqual(reasonText('unknown', null), reasonText('sensitive', null));
assert.notEqual(reasonText('sensitive', null, 'blur'), reasonText('sensitive', null, 'hide'));
assert.equal(reasonText('adult', null, 'cover'), reasonText('adult', null, 'hide'));
assert.match(reasonText('adult', null, 'gone'), /不显示/);
// A model set to 「不显示」 is not offered, but the one in use is; a list's own `veil` counts too.
assert.equal(offered({ type: 'loras', filename: 'a.safetensors', veil: 'hide' }), false);
assert.equal(offered({ type: 'loras', filename: 'a.safetensors', veil: 'hide' }, true), true);
assert.equal(offered({ type: 'loras', filename: 'a.safetensors', veil: 'hide' }, false, true), true);
assert.equal(offered({ type: 'loras', filename: 'a.safetensors', veil: 'cover' }), true);
assert.equal(modelVeil({ type: 'loras', subfolder: '/set', filename: 'a.safetensors', veil: 'blur' }), 'blur');
globalThis.location = new URL('http://localhost/');
assert.equal(mediaRef('/view?filename=a.png&type=input'), null);
assert.equal(mediaRef('https://example.org/view?filename=a.png&type=output'), null);
assert.equal(mediaRef('/anomalous/output_preview?filename=a.png').type, 'output');
assert.equal(mediaRef('/anomalous/image?type=loras&path_idx=2&filename=a.preview.jpg').path_idx, '2');
for (const key of Object.keys(i18n.zh).filter(k => /^(vis|why|gone|veil|gf|mark|rate_|rule|tag|manage|pickTerms|commonTags|myTags)/.test(k))) assert.ok(i18n.en[key], key);

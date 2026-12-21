/** The control library's words in both languages and for both tabs, and how a dropped picture is told from a ready-made
 * skeleton or depth map (control_outputs.js controlLook). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window ??= { addEventListener() {}, anomalous_browser_lang: 'zh' };
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
globalThis.document ??= { documentElement: { lang: 'zh' }, addEventListener() {}, querySelector: () => null };
const { translate, kindWords } = await import('../web/modules/locales_control.js');
const { controlLook } = await import('../web/modules/control_outputs.js');

// Every word is there in both languages, with the same places to fill in.
const source = readFileSync(new URL('../web/modules/locales_control.js', import.meta.url), 'utf8');
const keys = [...source.matchAll(/(?:^ +|['"], )([a-zA-Z]+(?:_[a-z_A-Z]+)?): (?=['"])/gm)].map(found => found[1]);
const counts = new Map();
for (const key of keys) counts.set(key, (counts.get(key) || 0) + 1);
assert.ok(counts.size > 60);
for (const [key, count] of counts) {
    assert.equal(count, 2, key + ' must be there once in Chinese and once in English');
    const places = locale => (translate(key, {}, locale).match(/\{\w+\}/g) || []).sort();
    assert.deepEqual(places('zh'), places('en'), key);
    assert.ok(!/[一-鿿]/.test(translate(key, {}, 'en')), key + ' is not English');
}

// The depth tab has its own words, and the common one where it has none.
let kind = 'pose';
const t = kindWords(() => kind);
const pose = t('poseSearch', {}, 'zh'), save = t('cancel', {}, 'zh');
kind = 'depth';
assert.notEqual(t('poseSearch', {}, 'zh'), pose);
assert.match(t('poseSearch', {}, 'zh'), /深度/);
assert.equal(t('cancel', {}, 'zh'), save);

const pixels = paint => Uint8ClampedArray.from({ length: 96 * 96 * 4 }, (_, i) => i % 4 === 3 ? 255 : paint((i >> 2) % 96, Math.floor((i >> 2) / 96))[i % 4]);
assert.equal(controlLook(pixels((x, y) => Math.abs(x - 48) < 2 ? [255, 60, 0] : [0, 0, 0])), 'pose');
assert.equal(controlLook(pixels((x, y) => [y * 2, y * 2, y * 2])), 'depth');
assert.equal(controlLook(pixels((x, y) => [x * 2, 120, 255 - y * 2])), null, 'a photo');
assert.equal(controlLook(pixels(() => [128, 128, 128])), null, 'a flat picture');
assert.equal(controlLook(pixels((x, y) => x > 60 ? [230, 190, 160] : [8, 8, 10])), null, 'a person on a black background');
console.log('control library words and picture kinds: ok');

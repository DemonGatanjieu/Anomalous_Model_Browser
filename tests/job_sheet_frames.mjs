// The job sheet's frames into rows (web/modules/job_sheet_frames.js): after the canvas's words, in their {slot},
// instead of them, or the canvas as it is; one picked box or every positive box; the shared and a frame's negative;
// a saved prompt taken into a frame, less what the canvas's words have.
import assert from 'node:assert/strict';
import { composePrompt, hasSlot, previewOf, sheetRowsOf, takeWords } from '../web/modules/job_sheet_frames.js';

// After the canvas's words, with a comma; a trailing comma is kept as is.
assert.equal(composePrompt('masterpiece, 1girl, red scarf', 'on a rooftop at night', 'append'), 'masterpiece, 1girl, red scarf, on a rooftop at night');
assert.equal(composePrompt('anime style,', 'rain', 'append'), 'anime style, rain');
// In the place the canvas keeps for it.
assert.equal(composePrompt('1girl, {slot}, cinematic light', 'running', 'append'), '1girl, running, cinematic light');
assert.equal(composePrompt('漫画风，{这里}，黑白', '跑过天台', 'append'), '漫画风，跑过天台，黑白');
assert.equal(composePrompt('1girl, {slot}, light', '', 'append'), '1girl, light', 'an empty frame leaves no gap');
assert.ok(hasSlot('a { slot } b') && hasSlot('{这里}') && !hasSlot('{other}'));
// Instead of them; nothing on the canvas or in the frame.
assert.equal(composePrompt('old words', 'new words', 'replace'), 'new words');
assert.equal(composePrompt('', 'only this', 'append'), 'only this');
assert.equal(composePrompt('only canvas', '  ', 'append'), 'only canvas');

const positives = [{ node: '6', name: 'text', text: 'comic, hero', role: 'positive' }, { node: '12', name: 'text', text: 'hires, hero', role: 'positive' }];
const negatives = [{ node: '7', name: 'text', text: 'lowres', role: 'negative' }];
const frames = [{ text: 'jumps' }, { text: '  ' }, { text: 'lands', count: 3, negative: 'blur' }];

// Every positive box keeps its own words and gets the frame's after them; empty frames are left out.
const appended = sheetRowsOf(frames, { mode: 'append', count: 2, positives, negatives, shared: 'watermark' });
assert.deepEqual(appended.rows, [
    { label: 'jumps', count: 2, values: { 6: { text: 'comic, hero, jumps' }, 12: { text: 'hires, hero, jumps' } }, negative: 'lowres, watermark' },
    { label: 'lands', count: 3, values: { 6: { text: 'comic, hero, lands' }, 12: { text: 'hires, hero, lands' } }, negative: 'lowres, watermark, blur' },
]);
assert.deepEqual(appended.texts, ['comic, hero, jumps', 'comic, hero, lands']);

// Instead of the canvas's words: as the sheet always did (the prompt blank), the negative as written.
const replaced = sheetRowsOf(frames, { mode: 'replace', count: 1, positives, negatives, shared: '' });
assert.deepEqual(replaced.rows, [{ label: 'jumps', count: 1, prompt: 'jumps' }, { label: 'lands', count: 3, prompt: 'lands', negative: 'blur' }]);

// One picked box: only it.
const picked = sheetRowsOf([{ text: 'smiles' }], { mode: 'append', count: 1, target: { node: '30', name: 'text_g', text: 'portrait, {slot}', role: '' }, positives });
assert.deepEqual(picked.rows, [{ label: 'smiles', count: 1, values: { 30: { text_g: 'portrait, smiles' } } }]);

// The canvas as it is, or nothing written: one row of the canvas.
assert.deepEqual(sheetRowsOf(frames, { mode: 'asis', count: 4, positives }).rows, [{ count: 4 }]);
assert.deepEqual(sheetRowsOf([{ text: '' }], { mode: 'append', count: 2, positives }).rows, [{ count: 2 }]);
assert.throws(() => sheetRowsOf([{ text: 'x' }], { mode: 'append', count: 1, positives: [] }), /no positive box/);

// The first frame, to check before starting.
assert.deepEqual(previewOf(frames, { mode: 'append', count: 1, positives, negatives, shared: '' }), { positive: 'comic, hero, jumps', negative: '' });
assert.equal(previewOf([], { mode: 'append', count: 1, positives }), null);

// A whole prompt kept from a picture, taken into a frame joined to the canvas's words: only what is new goes in.
assert.deepEqual(takeWords('', 'masterpiece, 1girl, Red  Scarf, looking back, sunset', ['masterpiece, 1girl, red scarf']),
    { text: 'looking back, sunset', skipped: 3 });
// After what the frame holds; its own tags count as there too; only the very same tag is left out.
assert.deepEqual(takeWords('running,', 'running, (red scarf:1.3), rain', ['red scarf']), { text: 'running, (red scarf:1.3), rain', skipped: 1 });
// Brackets and line breaks of a kept prompt read as Prompt Studio reads them; repeats inside the taken words stay.
assert.deepEqual(takeWords('', '(a, b:1.2)\nrain, rain', []), { text: '(a, b:1.2), rain, rain', skipped: 0 });
// Nothing new, or nothing taken: the frame as it was.
assert.deepEqual(takeWords('kick', 'comic, hero', ['comic, hero']), { text: 'kick', skipped: 2 });
assert.deepEqual(takeWords(undefined, '', [undefined, '']), { text: '', skipped: 0 });
console.log('job_sheet_frames: ok');

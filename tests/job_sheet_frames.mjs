// The job sheet's frames into rows (web/modules/job_sheet_frames.js), as they are written: a frame's words in the
// canvas's positive box (the one picked, else the first), its negative in the negative boxes; the first frame is
// the canvas's own words, the next a copy of the last; what an ended sheet's rows wrote.
import assert from 'node:assert/strict';
import { firstFrame, nextFrame, rowWords, sheetRowsOf } from '../web/modules/job_sheet_frames.js';

const positives = [{ node: '6', name: 'text', text: 'comic, 1girl, red scarf', role: 'positive' }, { node: '12', name: 'text_g', text: 'hires', role: 'both' }];
const negatives = [{ node: '7', name: 'text', text: 'lowres, bad anatomy', role: 'negative' }];

// A new sheet starts from the canvas's words as they are; no negative box, no negative.
assert.deepEqual(firstFrame({ positives, negatives }), { text: 'comic, 1girl, red scarf', negative: 'lowres, bad anatomy' });
assert.deepEqual(firstFrame({ positives, negatives }, positives[1]), { text: 'hires', negative: 'lowres, bad anatomy' }, 'the box picked');
assert.deepEqual(firstFrame({ positives: [], negatives: [] }), { text: '' });

// + copies the last frame's words and negative, not its own runs.
assert.deepEqual(nextFrame([{ text: 'a' }, { text: 'comic, jumps', negative: 'blur', count: 3 }]), { text: 'comic, jumps', negative: 'blur' });
assert.deepEqual(nextFrame([]), { text: '' });

// Each frame's words go in the first positive box as they are written; its negative, when it has one.
const frames = [{ text: ' comic, jumps ' }, { text: '' }, { text: 'comic, lands', count: 3, negative: 'blur' }];
const { rows, texts } = sheetRowsOf(frames, { count: 2, target: null, positives });
assert.deepEqual(rows, [
    { label: 'comic, jumps', count: 2, values: { 6: { text: 'comic, jumps' } } },
    { label: 'comic, lands', count: 3, values: { 6: { text: 'comic, lands' } }, negative: 'blur' },
]);
assert.deepEqual(texts, ['comic, jumps', 'comic, lands']);

// The box picked in the run settings.
assert.deepEqual(sheetRowsOf([{ text: 'x' }], { count: 1, target: positives[1], positives }).rows, [{ label: 'x', count: 1, values: { 12: { text_g: 'x' } } }]);

// No words anywhere: the canvas as it is; words but no box: said.
assert.deepEqual(sheetRowsOf([{ text: ' ' }], { count: 4, target: null, positives }), { rows: [{ count: 4 }], texts: [] });
assert.throws(() => sheetRowsOf([{ text: 'x' }], { count: 1, target: null, positives: [] }), /no positive box/);

// What an ended sheet's row wrote: its prompt, the words it put in a box (a sheet from before kept only the frame's
// part as its label), else its label.
assert.equal(rowWords({ prompt: 'p', label: 'l' }), 'p');
assert.equal(rowWords({ label: 'jumps', values: { 6: { text: 'comic, jumps' } } }), 'comic, jumps');
assert.equal(rowWords({ label: 'only' }), 'only');
assert.equal(rowWords({ values: { 3: { seed: 5 } } }), '');
console.log('job_sheet_frames: ok');

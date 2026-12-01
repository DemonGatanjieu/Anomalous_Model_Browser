// The job sheet's frames into rows (web/modules/job_sheet_frames.js), as they are written: each box the sheet
// changes gets the frame's words for it whole, a box left empty keeps the canvas's; the first frame is the canvas's
// own words, the next a copy of the last; a frame's main words.
import assert from 'node:assert/strict';
import { defaultBoxes, firstFrame, mainWords, nextFrame, sheetRowsOf } from '../web/modules/job_sheet_frames.js';

const pos = { key: '6:text', node: '6', name: 'text', text: 'comic, 1girl, red scarf', role: 'positive' };
const neg = { key: '7:text', node: '7', name: 'text', text: 'lowres, bad anatomy', role: 'negative' };
const face = { key: '12:wildcard', node: '12', name: 'wildcard', text: 'detailed face', role: '' };
const canvas = { boxes: [pos, neg, face], positives: [pos], negatives: [neg] };

// A new sheet changes the first positive and the first negative box, starting from their words as they are.
assert.deepEqual(defaultBoxes(canvas), ['6:text', '7:text']);
assert.deepEqual(defaultBoxes({ boxes: [face], positives: [], negatives: [] }), []);
assert.deepEqual(firstFrame(canvas, ['6:text', '7:text', '12:wildcard']).values, { '6:text': 'comic, 1girl, red scarf', '7:text': 'lowres, bad anatomy', '12:wildcard': 'detailed face' });
assert.deepEqual(firstFrame(canvas, ['9:text']).values, {}, 'a box no longer on the canvas has nothing to copy');

// + copies the last frame's words (not its own runs), a copy that changes alone.
const last = { values: { '6:text': 'comic, jumps' }, count: 3 };
const next = nextFrame([{ values: {} }, last]);
assert.deepEqual(next, { values: { '6:text': 'comic, jumps' } });
next.values['6:text'] = 'comic, lands';
assert.equal(last.values['6:text'], 'comic, jumps');
assert.deepEqual(nextFrame([]), { values: {} });

// Each box's words whole into its box; an empty box keeps the canvas's; a frame with no words is left out.
const frames = [
    { values: { '6:text': ' comic, jumps ', '7:text': 'lowres', '12:wildcard': '' } },
    { values: { '6:text': '' } },
    { values: { '6:text': 'comic, lands', '12:wildcard': 'smiling face' }, count: 3 },
];
const { rows, texts } = sheetRowsOf(frames, { count: 2, boxes: [pos, neg, face] });
assert.deepEqual(rows, [
    { label: 'comic, jumps', count: 2, values: { 6: { text: 'comic, jumps' }, 7: { text: 'lowres' } } },
    { label: 'comic, lands', count: 3, values: { 6: { text: 'comic, lands' }, 12: { wildcard: 'smiling face' } } },
]);
assert.deepEqual(texts, ['comic, jumps', 'comic, lands', 'smiling face'], 'negative words are not checked for language');

// Only the boxes given (the sheet's, found on the canvas) are written.
assert.deepEqual(sheetRowsOf(frames, { count: 1, boxes: [neg] }).rows, [{ label: 'lowres', count: 1, values: { 7: { text: 'lowres' } } }]);

// No words anywhere, or no boxes: the canvas as it is.
assert.deepEqual(sheetRowsOf([{ values: { '6:text': ' ' } }], { count: 4, boxes: [pos] }), { rows: [{ count: 4 }], texts: [] });
assert.deepEqual(sheetRowsOf(frames, { count: 2, boxes: [] }), { rows: [{ count: 2 }], texts: [] });

// The main words: the first positive box's, else the first box with words.
assert.equal(mainWords({ values: { '7:text': 'neg', '6:text': 'pos' } }, [neg, pos]), 'pos');
assert.equal(mainWords({ values: { '7:text': 'neg' } }, [pos, neg]), 'neg');
assert.equal(mainWords({}, [pos]), '');
console.log('job_sheet_frames: ok');

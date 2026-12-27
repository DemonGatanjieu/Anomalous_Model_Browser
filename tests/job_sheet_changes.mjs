// What a frame of the job sheet's editor changes (web/modules/job_sheet_changes.js): the first against the canvas,
// the others against the first, part by part.
import assert from 'node:assert/strict';
import { frameChanges, nearOwn, ownFirst, partCounts, partsOf, wordsChange } from '../web/modules/job_sheet_changes.js';

assert.deepEqual(partsOf('1girl, (red hat:1.2),\nrain。 海边，灯塔'), ['1girl', '(red hat:1.2)', 'rain', '海边', '灯塔']);
assert.deepEqual(partsOf('She sits. He waves at 1.5 m! '), ['She sits', 'He waves at 1.5 m'], 'sentences part, numbers do not');

const change = wordsChange('1girl, blue hat, rain, rain', '1girl, red hat, rain');
assert.deepEqual([change.added, change.removed, change.shared, change.same], [['blue hat', 'rain'], ['red hat'], true, false], 'a part said twice is new the second time');
assert.equal(wordsChange('a,b , c', 'a, b, c').same, true, 'only spaces differ');
const turned = wordsChange('b, a', 'a, b');
assert.deepEqual([turned.added, turned.removed, turned.same], [[], [], false], 'the order alone');
assert.equal(wordsChange('dog', 'cat').shared, false);

const box = (key, text, role) => ({ key, text, role });
const boxes = [box('6:text', '1girl, rooftop', 'positive'), box('7:text', 'blurry', 'negative')];
const frame = (positive, negative = 'blurry') => ({ values: { '6:text': positive, '7:text': negative } });
const frames = [frame('1girl, rooftop'), frame('1girl, rooftop, umbrella'), frame('1girl'), frame('1girl, rooftop', 'text'), frame('', ''), frame('1girl, rooftop', '')];
const said = frameChanges(frames, boxes);
assert.deepEqual(said.map(item => item.same), [true, false, false, false, true, true], 'an empty box counts as the canvas\'s words');
assert.deepEqual(said.map(item => item.skipped), [false, false, false, false, true, false], 'one without words of its own does not run');
assert.deepEqual(said[1].boxes.map(item => item.added), [['umbrella'], []]);
assert.deepEqual(said[2].boxes[0].removed, ['rooftop']);
assert.deepEqual(said[3].boxes.map(item => item.same), [true, false]);

// The first frame changed: it against the canvas, the others against it.
const moved = [frame('1girl, beach'), frame('1girl, beach'), frame('1girl, rooftop')];
assert.deepEqual(frameChanges(moved, boxes).map(item => item.boxes[0].added), [['beach'], [], ['rooftop']]);
assert.deepEqual(frameChanges(moved, boxes).map(item => item.same), [false, true, false]);

// What no other frame has comes first; a story of its own stays in its order.
assert.deepEqual(ownFirst(['girl', 'night', 'one'], partCounts(['girl, night, one', 'girl, night, two'])), ['one', 'girl', 'night']);
const pasted = [frame('1girl, rooftop'), frame('solo, best, scene one'), frame('solo, best, scene two'), frame('A dog. It runs. It sleeps')];
assert.deepEqual(frameChanges(pasted, boxes).map(item => item.boxes[0].added.join(', ')), ['', 'scene one, solo, best', 'scene two, solo, best', 'A dog, It runs, It sleeps']);

// All empty: the canvas runs as it is, once.
const bare = [{ values: {} }, { values: {} }];
assert.deepEqual(frameChanges(bare, boxes).map(item => item.skipped), [false, true]);
assert.deepEqual(frameChanges([{ values: {} }], []), [{ skipped: false, same: true, boxes: [] }], 'no box on the canvas');

// Shown: what is its own with a neighbour on each side, a gap once where the rest is left out.
const shown = text => nearOwn(wordsChange(text, 'a, b, c, d, e, f, g').pieces).map(piece => (piece ? (piece.own ? `[${piece.text}]` : piece.text) : '…')).join(' ');
assert.equal(shown('a, b, c, d, X, e, f, g'), '… d [X] e …');
assert.equal(shown('X, a, b, c, d, e, f, Y'), '[X] a … f [Y]');
assert.equal(shown('a, b, c, d, e, f, g'), '…');
// Two hundred long frames are said again at every key: quickly.
const long = Array.from({ length: 200 }, (_, at) => frame(Array.from({ length: 60 }, (_, part) => `part ${part * (at % 7)}`).join(', ')));
const began = performance.now();
frameChanges(long, boxes);
assert.ok(performance.now() - began < 400, 'a full sheet in time');
console.log('job_sheet_changes: ok');

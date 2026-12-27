// The job sheet's draft on its canvas (web/modules/job_sheet_draft.js): made from the canvas's words when there is
// none, one per canvas, written into the workflow's history without a change, a draft from before turned into boxes
// and values, mended when damaged, an ended sheet back as frames, whether it changed, dropped when not wanted, and the
// sheet's copies of the canvas without it.
import assert from 'node:assert/strict';
import { DRAFT_KEY, draftFromSheet, draftOf, draftWords, dropDraft, hasOtherFrames, keepDraft, withoutDraft } from '../web/modules/job_sheet_draft.js';

const stored = new Map([['anomalous_job_sheet_draft', '{"frames":[{"text":"shared by every canvas"}]}']]);
globalThis.localStorage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) };

const pos = { key: '6:text', node: '6', name: 'text', text: 'comic, hero', role: 'positive' };
const pos2 = { key: '12:text_g', node: '12', name: 'text_g', text: 'hires', role: 'positive' };
const neg = { key: '7:text', node: '7', name: 'text', text: 'lowres', role: 'negative' };
const canvas = { boxes: [pos, neg, pos2], positives: [pos, pos2], negatives: [neg] };
const tracker = { activeState: { nodes: [], extra: { other: 1 } } };
const graph = { extra: { ds: { scale: 1 } } };

// A canvas without a draft: its first positive and negative boxes, frame #1 their words; on the canvas and in its
// history as it is.
const draft = draftOf(graph, canvas, tracker);
assert.deepEqual(draft.boxes, ['6:text', '7:text']);
assert.deepEqual(draft.frames, [{ values: { '6:text': 'comic, hero', '7:text': 'lowres' } }]);
assert.equal(graph.extra[DRAFT_KEY], draft);
assert.deepEqual(graph.extra.ds, { scale: 1 }, 'the rest of the extra stays');
assert.deepEqual(tracker.activeState.extra[DRAFT_KEY].frames, draft.frames);
assert.equal(tracker.activeState.extra.other, 1);
assert.notEqual(tracker.activeState.extra[DRAFT_KEY], draft, 'the history holds a copy');
assert.equal(stored.has('anomalous_job_sheet_draft'), false, 'the one shared draft is gone');

// Changed and kept: the same object on the canvas, the history follows; read again, the same draft.
draft.frames.push({ values: { '6:text': 'comic, hero, jumps' } });
keepDraft(graph, draft, tracker);
assert.equal(tracker.activeState.extra[DRAFT_KEY].frames.length, 2);
assert.equal(draftOf(graph, canvas, tracker), draft);
assert.equal(draft.frames.length, 2);

// Another canvas has its own.
const other = { extra: {} };
assert.deepEqual(draftOf(other, { boxes: [], positives: [], negatives: [] }, null).frames, [{ values: {} }]);
assert.equal(graph.extra[DRAFT_KEY].frames.length, 2);

// A draft from before (a frame's words and negative, a positive box picked) becomes boxes and values.
const before = { extra: { [DRAFT_KEY]: { frames: [{ text: 'comic, runs', negative: 'blur', count: 2 }, { text: '' }], target: '12:text_g', at: 1, count: 1, pause: 0, same: false } } };
const turned = draftOf(before, canvas, null);
assert.deepEqual(turned.boxes, ['12:text_g', '7:text']);
assert.deepEqual(turned.frames, [{ values: { '12:text_g': 'comic, runs', '7:text': 'blur' }, count: 2 }, { values: { '12:text_g': '' } }]);
assert.equal(turned.target, undefined);

// A damaged draft is mended: frames sound, settings in bounds, boxes once each.
const damaged = { extra: { [DRAFT_KEY]: { boxes: ['6:text', 6, '6:text'], frames: [null, { values: { '6:text': 5, '7:text': 'x' }, count: 999 }], at: 9, count: -1, pause: 'x', same: 1 } } };
const mended = draftOf(damaged, canvas, null);
assert.deepEqual(mended.boxes, ['6:text']);
assert.deepEqual(mended.frames, [{ values: { '7:text': 'x' }, count: 50 }]);
assert.deepEqual([mended.at, mended.count, mended.pause, mended.same], [0, 1, 0, true]);

// An ended sheet's frames back on the canvas: what each row wrote, by box, in the canvas's order; rows from before
// (a prompt and a negative) go to the first positive and negative boxes.
draftFromSheet(graph, canvas, { rows: [
    { label: 'jumps', values: { 12: { text_g: 'hires, jumps' }, 6: { text: 'comic, jumps' } }, count: 2 },
    { prompt: 'comic, lands', negative: 'blur', count: 1 },
    { values: { 6: { text: 'comic, falls' } }, count: 1 },
    { count: 1 },
], pause: 5, same_seeds: true }, tracker);
const again = graph.extra[DRAFT_KEY];
assert.deepEqual(again.boxes, ['6:text', '7:text', '12:text_g']);
assert.deepEqual(again.frames, [{ values: { '12:text_g': 'hires, jumps', '6:text': 'comic, jumps' }, count: 2 },
    { values: { '6:text': 'comic, lands', '7:text': 'blur' } }, { values: { '6:text': 'comic, falls' } }], 'runs of their own only where they differ');
assert.deepEqual([again.count, again.pause, again.same], [1, 5, true]);

// Whether the canvas has frames the ended sheet did not run: its own, taken back or as they were run, are not.
{
    const rows = [{ label: 'comic, runs', values: { 6: { text: 'comic, runs' } }, count: 1 }, { label: 'comic, lands', values: { 6: { text: 'comic, lands' } }, count: 1 }];
    const sheet = { rows, pause: 0, same_seeds: false };
    const on = frames => ({ extra: { [DRAFT_KEY]: { boxes: ['6:text'], frames, count: 1 } } });
    const ran = [{ values: { '6:text': 'comic, runs' } }, { values: { '6:text': 'comic, lands ' } }];
    assert.equal(hasOtherFrames({ extra: {} }, canvas, sheet), false, 'no draft, nothing to lose');
    assert.equal(hasOtherFrames(on(ran), canvas, sheet), false, 'the frames it ran');
    assert.equal(hasOtherFrames(on([...ran, { values: { '6:text': 'comic, waves' } }]), canvas, sheet), true, 'one written since');
    assert.equal(hasOtherFrames(on([ran[0], { values: { '6:text': 'comic, jumps' } }]), canvas, sheet), true, 'words changed since');
    assert.equal(hasOtherFrames(on([{ values: { '6:text': '' } }]), canvas, sheet), false, 'frames without words');
    const back = { extra: {} };
    draftFromSheet(back, canvas, sheet, null);
    assert.equal(hasOtherFrames(back, canvas, sheet), false, 'taken back, they are the same');
}

// Whether a draft changed: the frame shown is no change, words are.
const words = draftWords(again);
again.at = 2;
assert.equal(draftWords(again), words, 'another frame shown is no change');
again.frames[0].values['6:text'] = 'comic, jumps high';
assert.notEqual(draftWords(again), words);

// A sheet not wanted: gone from the canvas and from the workflow's history, the rest of both kept.
dropDraft(graph, tracker);
assert.equal(graph.extra[DRAFT_KEY], undefined);
assert.deepEqual(graph.extra.ds, { scale: 1 });
assert.equal(tracker.activeState.extra[DRAFT_KEY], undefined);
assert.equal(tracker.activeState.extra.other, 1);
dropDraft({ extra: {} }, null); // nothing there: nothing happens
assert.equal(draftOf(graph, canvas, tracker).frames.length, 1, 'opened again, a new one from the canvas');

// The sheet runs a copy of the canvas without the draft; the canvas keeps it.
const workflow = { nodes: [], extra: { ds: 1, [DRAFT_KEY]: { frames: [] } } };
assert.deepEqual(withoutDraft(workflow), { nodes: [], extra: { ds: 1 } });
assert.ok(workflow.extra[DRAFT_KEY]);
assert.equal(withoutDraft({ nodes: [] }).extra, undefined);
console.log('job_sheet_draft: ok');

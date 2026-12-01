// The job sheet's draft on its canvas (web/modules/job_sheet_draft.js): made from the canvas's words when there is
// none, one per canvas, written into the workflow's history without a change, mended when damaged, an ended sheet
// back as frames, and the sheet's own copies of the canvas without it.
import assert from 'node:assert/strict';
import { DRAFT_KEY, draftFromSheet, draftOf, keepDraft, withoutDraft } from '../web/modules/job_sheet_draft.js';

const stored = new Map([['anomalous_job_sheet_draft', '{"frames":[{"text":"shared by every canvas"}]}']]);
globalThis.localStorage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) };

const canvas = { positives: [{ node: '6', name: 'text', text: 'comic, hero' }], negatives: [{ node: '7', name: 'text', text: 'lowres' }] };
const tracker = { activeState: { nodes: [], extra: { other: 1 } } };
const graph = { extra: { ds: { scale: 1 } } };

// A canvas without a draft: frame #1 is its words; the draft is on the canvas and in its history as it is.
const draft = draftOf(graph, canvas, tracker);
assert.deepEqual(draft.frames, [{ text: 'comic, hero', negative: 'lowres' }]);
assert.equal(graph.extra[DRAFT_KEY], draft);
assert.deepEqual(graph.extra.ds, { scale: 1 }, 'the rest of the extra stays');
assert.deepEqual(tracker.activeState.extra[DRAFT_KEY].frames, draft.frames);
assert.equal(tracker.activeState.extra.other, 1);
assert.notEqual(tracker.activeState.extra[DRAFT_KEY], draft, 'the history holds a copy');
assert.equal(stored.has('anomalous_job_sheet_draft'), false, 'the one shared draft is gone');

// Changed and kept: the same object on the canvas, the history follows; read again, the same draft.
draft.frames.push({ text: 'comic, hero, jumps' });
keepDraft(graph, draft, tracker);
assert.equal(tracker.activeState.extra[DRAFT_KEY].frames.length, 2);
assert.deepEqual(draftOf(graph, canvas, tracker).frames, draft.frames);

// Another canvas has its own.
const other = { extra: {} };
assert.deepEqual(draftOf(other, { positives: [], negatives: [] }, null).frames, [{ text: '' }]);
assert.equal(graph.extra[DRAFT_KEY].frames.length, 2);

// A damaged draft is mended: frames sound, settings in bounds.
const damaged = { extra: { [DRAFT_KEY]: { frames: [null, { text: 5, count: 999, negative: '' }], at: 9, count: -1, pause: 'x', same: 1, target: 3 } } };
const mended = draftOf(damaged, canvas, null);
assert.deepEqual(mended.frames, [{ text: '5', count: 50 }]);
assert.deepEqual([mended.at, mended.count, mended.pause, mended.same, mended.target], [0, 1, 0, true, '']);

// An ended sheet's frames back on the canvas: what each row wrote, its negative and runs.
draftFromSheet(graph, { rows: [{ label: 'jumps', values: { 6: { text: 'comic, jumps' } }, count: 2, negative: 'blur' }, { count: 1 }], pause: 5, same_seeds: true }, tracker);
assert.deepEqual(graph.extra[DRAFT_KEY].frames, [{ text: 'comic, jumps', negative: 'blur', count: 2 }]);
assert.deepEqual([graph.extra[DRAFT_KEY].pause, graph.extra[DRAFT_KEY].same], [5, true]);

// The sheet runs a copy of the canvas without the draft; the canvas keeps it.
const workflow = { nodes: [], extra: { ds: 1, [DRAFT_KEY]: { frames: [] } } };
assert.deepEqual(withoutDraft(workflow), { nodes: [], extra: { ds: 1 } });
assert.ok(workflow.extra[DRAFT_KEY]);
assert.equal(withoutDraft({ nodes: [] }).extra, undefined);
console.log('job_sheet_draft: ok');

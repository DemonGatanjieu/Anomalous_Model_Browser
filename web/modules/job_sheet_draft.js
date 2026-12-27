/**
 * The job sheet's draft lives on its canvas, in the root graph's extra (`anomalous_job_sheet`): it goes with the
 * canvas's tab, is saved with its workflow and is gone with it, and another canvas has its own. Writing it is no
 * change of the canvas (no Ctrl+Z step, no unsaved mark): the workflow's history (its change tracker's active
 * state) takes it as it is, as the saves' group key does (ui_snapshot_bar.js). A draft is {boxes (the canvas boxes
 * the sheet changes, keys of job_sheet_targets.js), frames ([{values: {key: words}, count?}]), at, count, pause,
 * same}; a canvas without one starts from its own words (job_sheet_frames.js), and a draft from before (a frame's
 * words and negative, a positive box picked) is turned into this. The sheet's runs go without it, so pictures do not
 * carry every frame. A sheet not wanted is dropped from the canvas and its history; `draftWords` tells whether it
 * changed. The one draft all canvases shared before (in localStorage) is dropped. No DOM.
 */

import { defaultBoxes, firstFrame, sheetRowsOf } from './job_sheet_frames.js';
import { MAX_COUNT, MAX_PAUSE, MAX_ROWS, bounded } from './job_sheet_plan.js';

export const DRAFT_KEY = 'anomalous_job_sheet';
const SHARED_KEY = 'anomalous_job_sheet_draft';

function dropShared() {
    try {
        globalThis.localStorage?.removeItem(SHARED_KEY);
    } catch { /* nothing kept there */ }
}

/** Writes `draft` on `graph` (the same object stays there) and into the workflow's history as it is. */
export function keepDraft(graph, draft, tracker) {
    if (!graph) return;
    (graph.extra ||= {})[DRAFT_KEY] = draft;
    const state = tracker?.activeState;
    if (state) state.extra = { ...state.extra, [DRAFT_KEY]: JSON.parse(JSON.stringify(draft)) };
}

const isText = value => typeof value === 'string';

/** Sound boxes, frames and settings, made in place; a draft from before gets boxes and values from the canvas. */
function mend(draft, canvas) {
    const before = !Array.isArray(draft.boxes);
    const main = canvas.positives.find(box => box.key === draft.target) || canvas.positives[0];
    const negative = canvas.negatives[0];
    draft.frames = (Array.isArray(draft.frames) ? draft.frames : []).filter(frame => frame && typeof frame === 'object').slice(0, MAX_ROWS)
        .map((frame) => {
            const values = {};
            for (const [key, value] of Object.entries(frame.values && typeof frame.values === 'object' ? frame.values : {})) {
                if (isText(value)) values[key] = value;
            }
            if (main && frame.text !== undefined && values[main.key] === undefined) values[main.key] = String(frame.text ?? '');
            if (negative && frame.negative && values[negative.key] === undefined) values[negative.key] = String(frame.negative);
            return frame.count ? { values, count: bounded(frame.count, 1, MAX_COUNT, 1) } : { values };
        });
    draft.boxes = before ? [main, negative].filter(Boolean).map(box => box.key) : [...new Set(draft.boxes.filter(isText))];
    if (!draft.frames.length) draft.frames.push(firstFrame(canvas, draft.boxes));
    draft.at = bounded(draft.at, 0, draft.frames.length - 1, 0);
    draft.count = bounded(draft.count, 1, MAX_COUNT, 1);
    draft.pause = bounded(draft.pause, 0, MAX_PAUSE, 0);
    draft.same = Boolean(draft.same);
    delete draft.target;
    return draft;
}

/** `graph`'s draft (made from the canvas's words, `canvas` from job_sheet_targets.js, when it has none). */
export function draftOf(graph, canvas, tracker) {
    dropShared();
    const kept = graph?.extra?.[DRAFT_KEY];
    if (kept && typeof kept === 'object' && Array.isArray(kept.frames)) {
        keepDraft(graph, mend(kept, canvas), tracker);
        return kept;
    }
    const boxes = defaultBoxes(canvas);
    const draft = { boxes, frames: [firstFrame(canvas, boxes)], at: 0, count: 1, pause: 0, same: false };
    keepDraft(graph, draft, tracker);
    return draft;
}

/** What a row of an ended sheet wrote, by box key: its words in boxes, and (rows from before) its prompt and negative. */
function rowValues(row, canvas) {
    const values = {};
    for (const [node, inputs] of Object.entries(row.values || {})) {
        for (const [name, value] of Object.entries(inputs && typeof inputs === 'object' ? inputs : {})) {
            if (isText(value) && value.trim()) values[`${node}:${name}`] = value;
        }
    }
    if (row.prompt && canvas.positives[0]) values[canvas.positives[0].key] ??= row.prompt;
    if (row.negative && canvas.negatives[0]) values[canvas.negatives[0].key] ??= row.negative;
    return values;
}

/** The runs most rows have: the sheet's own count again. */
function usualCount(rows) {
    const seen = new Map();
    for (const row of rows) seen.set(row.count, (seen.get(row.count) || 0) + 1);
    return [...seen].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [1, 0])[0];
}

/** An ended sheet's frames back on the canvas, to change and run again: what each row wrote, its runs (its own only
 * when they differ from what most rows ran) and the pause. */
export function draftFromSheet(graph, canvas, sheet, tracker) {
    const count = usualCount(sheet.rows);
    const frames = sheet.rows.map(row => ({ values: rowValues(row, canvas), ...(row.count !== count ? { count: row.count } : {}) }))
        .filter(frame => Object.keys(frame.values).length);
    if (!frames.length) return;
    const boxes = [...new Set(frames.flatMap(frame => Object.keys(frame.values)))];
    const order = key => {
        const at = canvas.boxes.findIndex(box => box.key === key);
        return at < 0 ? canvas.boxes.length : at;
    };
    boxes.sort((a, b) => order(a) - order(b));
    keepDraft(graph, mend({ boxes, frames, at: 0, count, pause: sheet.pause, same: sheet.same_seeds }, canvas), tracker);
}

/** Whether `graph` holds frames that `sheet` did not run (written since, or another sheet's): taking its frames back would lose them. */
export function hasOtherFrames(graph, canvas, sheet) {
    const draft = graph?.extra?.[DRAFT_KEY];
    if (!Array.isArray(draft?.frames)) return false;
    const { rows } = sheetRowsOf(draft.frames, { count: draft.count, boxes: canvas.boxes.filter(box => (draft.boxes || []).includes(box.key)) });
    const said = list => JSON.stringify(list.map(row => [rowValues(row, canvas), row.count]));
    return rows.some(row => row.values) && said(rows) !== said(sheet.rows);
}

/** The draft gone from `graph` and from the workflow's history (the sheet not wanted). */
export function dropDraft(graph, tracker) {
    if (graph?.extra) delete graph.extra[DRAFT_KEY];
    const state = tracker?.activeState;
    if (state?.extra?.[DRAFT_KEY]) {
        const extra = { ...state.extra };
        delete extra[DRAFT_KEY];
        state.extra = extra;
    }
}

/** What a draft says, to tell whether it changed: everything but the frame shown. */
export function draftWords(draft) {
    const { at, ...rest } = draft || {};
    return JSON.stringify(rest);
}

/** `workflow` (a serialized graph) without the draft, for the sheet's own copies of the canvas. */
export function withoutDraft(workflow) {
    if (!workflow?.extra?.[DRAFT_KEY]) return workflow;
    const extra = { ...workflow.extra };
    delete extra[DRAFT_KEY];
    return { ...workflow, extra };
}

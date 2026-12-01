/**
 * The job sheet's draft lives on its canvas, in the root graph's extra (`anomalous_job_sheet`): it goes with the
 * canvas's tab, is saved with its workflow and is gone with it, and another canvas has its own. Writing it is no
 * change of the canvas (no Ctrl+Z step, no unsaved mark): the workflow's history (its change tracker's active
 * state) takes it as it is, as the saves' group key does (ui_snapshot_bar.js). A canvas without one starts from its
 * own words (job_sheet_frames.js firstFrame). The sheet's runs go without it, so pictures do not carry every frame.
 * The one draft all canvases shared before (in localStorage) is dropped. No DOM.
 */

import { firstFrame, rowWords } from './job_sheet_frames.js';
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

/** Sound frames and settings, made in place. */
function mend(draft) {
    draft.frames = draft.frames.filter(frame => frame && typeof frame === 'object').slice(0, MAX_ROWS)
        .map(frame => ({ text: String(frame.text ?? ''), ...(frame.negative ? { negative: String(frame.negative) } : {}),
            ...(frame.count ? { count: bounded(frame.count, 1, MAX_COUNT, 1) } : {}) }));
    if (!draft.frames.length) draft.frames.push({ text: '' });
    draft.at = bounded(draft.at, 0, draft.frames.length - 1, 0);
    draft.count = bounded(draft.count, 1, MAX_COUNT, 1);
    draft.pause = bounded(draft.pause, 0, MAX_PAUSE, 0);
    draft.same = Boolean(draft.same);
    draft.target = typeof draft.target === 'string' ? draft.target : '';
    return draft;
}

/** `graph`'s draft (made from the canvas's words, `canvas` from job_sheet_targets.js, when it has none). */
export function draftOf(graph, canvas, tracker) {
    dropShared();
    const kept = graph?.extra?.[DRAFT_KEY];
    if (kept && typeof kept === 'object' && Array.isArray(kept.frames)) {
        const frames = kept.frames;
        mend(kept);
        if (frames !== kept.frames) keepDraft(graph, kept, tracker);
        return kept;
    }
    const draft = { frames: [firstFrame(canvas)], at: 0, target: '', count: 1, pause: 0, same: false };
    keepDraft(graph, draft, tracker);
    return draft;
}

/** An ended sheet's frames back on the canvas, to change and run again: what each row wrote, its runs and pause. */
export function draftFromSheet(graph, sheet, tracker) {
    const frames = sheet.rows.map(row => ({ text: rowWords(row), ...(row.negative ? { negative: row.negative } : {}), count: row.count }))
        .filter(frame => frame.text);
    if (!frames.length) return;
    const draft = graph?.extra?.[DRAFT_KEY] || {};
    Object.assign(draft, { frames, at: 0, pause: sheet.pause, same: Boolean(sheet.same_seeds) });
    keepDraft(graph, mend({ target: '', count: 1, ...draft }), tracker);
}

/** `workflow` (a serialized graph) without the draft, for the sheet's own copies of the canvas. */
export function withoutDraft(workflow) {
    if (!workflow?.extra?.[DRAFT_KEY]) return workflow;
    const extra = { ...workflow.extra };
    delete extra[DRAFT_KEY];
    return { ...workflow, extra };
}

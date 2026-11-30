/**
 * The folded rows of the AI workbench's timeline (ai_task_view.js groupSteps says which): reads
 * that follow each other as one line ("looked things up 5 times: …") opening to a line each, and a
 * chain of the AI's work (reads, canvas changes, decisions) as one row: how many steps, what they
 * did as chips, the last one while the AI is at it, and undo for its canvas changes; when its changes added
 * nodes that are not everyday ones (node_guide.js), a line says so and opens it to their words. A chain opens
 * to its steps as the timeline draws them; which chains are open is kept while the page lives, so
 * the AI's next steps, which draw the row again, do not shut one.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canUndo, undoEntry } from './canvas_undo.js';
import { anomalousConfirm } from './ui_dialog.js';

const opened = new Set(); // the first step of each chain the user opened

/** The activity entries of the canvas changes `steps` made, newest first (`entries`: id -> entry). */
function changesOf(steps, entries) {
    return steps.flatMap(step => (step.results || []).filter(result => result.type === 'canvas'))
        .map(result => entries.get(result.activity)).filter(Boolean).reverse();
}

/** How many of the canvas changes `steps` made can be undone now. */
export function undoableCount(steps, entries) {
    return changesOf(steps, entries).filter(entry => canUndo(app, entry)).length;
}

/** Undoes the canvas changes `steps` made, newest first; stops at a later change of the user's in the way. How many it undid. */
export function undoNow(steps, entries) {
    let undone = 0;
    for (const entry of changesOf(steps, entries)) {
        if (!canUndo(app, entry)) break;
        try { undoEntry(app, entry); } catch (_) { break; }
        undone += 1;
    }
    return undone;
}

/** undoNow once the user agrees (`ask`: the locale key of the question). Whether they did. */
export async function undoChanges(steps, entries, label, ask) {
    const count = undoableCount(steps, entries);
    if (!count || !await anomalousConfirm(t(ask, { count }), label)) return false;
    undoNow(steps, entries);
    return true;
}


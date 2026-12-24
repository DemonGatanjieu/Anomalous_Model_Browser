/**
 * Undo for the canvas changes of several steps of a task at once: how many can be undone now, and undoing them,
 * newest first, for the co-pilot's "Undo" on a stretch of the AI's work and for a halt (ui_ai_halt.js).
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canUndo, undoEntry } from './canvas_undo.js';
import { anomalousConfirm } from './ui_dialog.js';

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


/**
 * What Model Check put in on the canvas, for saving the same fix into saved workflows (ui_model_sync.js).
 * A fix is noted when a file goes into a node (model_check.js applyModelFix: one fix, Put in all, a put-back on
 * opening; ui_doctor.js: a file picked by hand) and stays pending while that node, on the open canvas, still
 * holds it: an undo or a later change drops it. The card the canvas came from: canvas_source.js.
 */

import { app } from '../../../scripts/app.js';
import { inferModelFolderTypes } from './model_policies.js';

let fixes = []; // [{ node, widget, from, to, folders }]

const graph = () => app.canvas?.graph || app.graph;

/** Notes that `to` went into `widget` of `node` in place of `from`. */
export function noteFix(node, widget, from, to) {
    if (!from || !to || from === to) return;
    const earlier = fixes.find(item => item.widget === widget);
    // a second change of the same box keeps the value the workflow first named
    const first = earlier && earlier.to === from ? earlier.from : from;
    fixes = fixes.filter(item => item.widget !== widget);
    const folders = inferModelFolderTypes(node, widget).slice(0, 4);
    if (first !== to) fixes.push({ node, widget, from: first, to, folders }); // no folders known: the backend looks in every one
}

/** The fixes still on the open canvas, one per old value: [{ from, to, folders }]. */
export function pendingFixes() {
    const open = graph();
    const live = fixes.filter(item => open?.getNodeById?.(item.node.id) === item.node && item.widget.value === item.to);
    const byFrom = new Map();
    for (const item of live) if (!byFrom.has(item.from)) byFrom.set(item.from, { from: item.from, to: item.to, folders: item.folders });
    return [...byFrom.values()];
}

/** Forgets the fixes of these old values (synced, or "Not now"). */
export function forgetFixes(froms) {
    const gone = new Set(froms);
    fixes = fixes.filter(item => !gone.has(item.from));
}

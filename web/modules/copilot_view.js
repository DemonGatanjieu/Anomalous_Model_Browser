/**
 * Which view the AI co-pilot opens in, remembered in this browser: 'cover' (over the whole window, ComfyUI's
 * canvas and bars out of sight) or 'dock' (a column at the canvas's right edge). Only the person changes it:
 * the head's Full screen / Back to the edge, or asking to see the canvas (ui_copilot.js). Opening the co-pilot,
 * a new task, another task, a task running or ending never do; nor does a new task go off to the desktop window
 * while the person works full screen (ui_ai_float.js deskFirst).
 */

const KEY = 'anomalous_copilot_view';

/** 'cover' or 'dock' (the default, and what an unreadable store gives). */
export function copilotView(store = globalThis.localStorage) {
    try { return store?.getItem(KEY) === 'cover' ? 'cover' : 'dock'; } catch { return 'dock'; }
}

export function rememberCopilotView(view, store = globalThis.localStorage) {
    try { store?.setItem(KEY, view === 'cover' ? 'cover' : 'dock'); } catch { /* the choice is only a convenience */ }
}

/** The person works with the co-pilot over the whole window. */
export const coversWindow = (store = globalThis.localStorage) => copilotView(store) === 'cover';

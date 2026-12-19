/**
 * Shared subscriber hook for `app.loadGraphData` so multiple modules
 * (usage_notes.js, review_sandbox.js, etc.) can react after a graph loads
 * without wrapping over or clobbering each other on enter/exit.
 */

import { app } from '../../../scripts/app.js';

const afterListeners = new Set();
let installedOn = null;

function ensureInstalled(target = app) {
    if (!target || typeof target.loadGraphData !== 'function') return false;
    if (installedOn === target && target.loadGraphData.__ambGraphHook) return true;
    const prev = target.loadGraphData;
    const wrapped = async function (...args) {
        const result = await prev.apply(this, args);
        for (const listener of [...afterListeners]) {
            if (!afterListeners.has(listener)) continue;
            try {
                listener(result, args);
            } catch (error) {
                console.warn('[AMB] Graph load listener failed.', error);
            }
        }
        return result;
    };
    wrapped.__ambGraphHook = true;
    target.loadGraphData = wrapped;
    installedOn = target;
    return true;
}

/**
 * Subscribe a listener to run after `app.loadGraphData` resolves.
 * Lazily installs one shared wrapper on `app.loadGraphData`.
 * Returns an idempotent unsubscribe function.
 */
export function onGraphLoad(listener) {
    if (typeof listener !== 'function') return () => {};
    if (!ensureInstalled(app)) return () => {};
    afterListeners.add(listener);
    return () => {
        afterListeners.delete(listener);
    };
}

/** Number of active graph-load subscribers. */
export function graphLoadListenerCount() {
    return afterListeners.size;
}

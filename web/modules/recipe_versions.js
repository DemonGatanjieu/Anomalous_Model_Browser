/**
 * A workflow's kept versions read as states, without DOM (the page is ui_recipe_versions.js). A kept version
 * is the card as it was before a change (api/recipe_store.py), so when a state came to be and why is on the
 * version kept just before it.
 */

import { changesBetween, structureBetween } from './preset_changes.js';

/**
 * The states, newest first: [{ version, data, time, cause, before, reason }]. `version`: the kept file, null
 * for the workflow now; `data`: the whole card then, undefined until read (`read`: file → card), null when it
 * cannot be; `cause`: the reason of the change that made it; `before`: the state it was made from, null for
 * the oldest; `reason`: of the change made to it after.
 */
export function versionStates(recipe, history, read = new Map()) {
    const states = [
        { version: null, data: recipe, saved: recipe.updated_timestamp || recipe.timestamp },
        ...(history || []).map(entry => ({ version: entry.version, data: read.get(entry.version), saved: entry.timestamp, kept: entry.archived_at, reason: entry.reason || null })),
    ];
    return states.map((state, at) => {
        const before = states[at + 1] || null;
        return { version: state.version, data: state.data, reason: state.reason || null, before, cause: before?.reason || null, time: before?.kept || state.saved };
    });
}

/**
 * What was changed from `was` to `now` (param_compare.js readParams), as facts to say in words: the values
 * (preset_changes.js, named by `labelOf`), then the nodes. `cause`: why, when known.
 */
export function versionChanges(was, now, labelOf, cause = null) {
    const changes = [...changesBetween(was, now, labelOf), ...structureBetween(was, now)];
    // a model put in place inside a subgraph, whose values are not read here: what the fix itself noted
    if (cause?.kind === 'model_fix' && !changes.some(change => change.kind === 'model')) {
        changes.unshift(...(cause.fixes || []).map(fix => ({ kind: 'model', label: '', from: fix.from, to: fix.to })));
    }
    return changes;
}

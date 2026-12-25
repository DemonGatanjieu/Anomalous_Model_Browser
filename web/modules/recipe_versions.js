/**
 * A workflow's kept versions read as states, without DOM (the page is ui_recipe_versions.js). A kept version
 * is the card as it was before a change (api/recipe_store.py), so when a state came to be and why is on the
 * version kept just before it.
 */

import { modelChange } from './preset_changes.js';
import { structureChanges, valueChanges } from './save_back_changes.js';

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
 * What was changed from `was` to `now` (save_back_changes.js readWhole), as facts to say in words: the values
 * (named by `labelOf`, the model files told apart by `files`), then the nodes. `cause`: why, when known.
 */
export function versionChanges(was, now, labelOf, cause = null, files = undefined) {
    const changes = [...valueChanges(was, now, { labelOf, files }), ...structureChanges(was, now)];
    // a model put in place at a node this computer lacks, whose values cannot be read: what the fix itself noted
    if (cause?.kind === 'model_fix' && !changes.some(change => ['model', 'place'].includes(change.kind))) {
        changes.unshift(...(cause.fixes || []).map(fix => modelChange('', fix.from, fix.to, [], files?.likely)));
    }
    return changes;
}

/**
 * What is worth knowing before a version is put back: whether it is only that a file lay elsewhere
 * (`onlyPlace`), and of its models (`references`, once looked for here) the ones not found that the workflow
 * does not lack now too (`own`, its references): `moved`, the same model being elsewhere now, and `missing`.
 */
export function backNotes(changes, references, own = []) {
    const places = new Set(changes.filter(change => change.kind === 'place').map(change => change.to));
    const kept = new Set(own.map(reference => reference.saved_value));
    const gone = references.filter(reference => reference.currentAvailability === 'missing' && !kept.has(reference.saved_value)).map(reference => reference.saved_value);
    return {
        onlyPlace: changes.length > 0 && changes.every(change => change.kind === 'place'),
        moved: [...new Set(gone.filter(value => places.has(value)))],
        missing: [...new Set(gone.filter(value => !places.has(value)))],
    };
}

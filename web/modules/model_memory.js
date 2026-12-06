/**
 * Model Check's memory: the models a person chose by hand for a workflow's missing ones
 * (a candidate taken, a model picked, a drop-down changed on the canvas), so the next time
 * the same workflow opens Model Check puts the same files back (model_check_open.js). A
 * choice is the person's decision, never proof that two files are the same model: it is
 * kept and shown as "your choice", per workflow, and offered for the same name in another
 * workflow only as a suggestion. Pure data, no host imports; the file is read and written
 * by model_check_open.js through ComfyUI's user data.
 *
 * Shape: { version: 1, workflows: { [key]: { sig, name, at, picks: { [from]: { to, hash, size, at } } } } }
 * `key` is the workflow's own id (kept in the file across saves), `sig` its models as they
 * were opened, which finds the entry again when a workflow carries no id of its own.
 */

export const MEMORY_FILE = 'anomalous_model_browser/model_check_memory.json';
const MAX_WORKFLOWS = 300;
const MAX_PICKS = 200;

export const emptyMemory = () => ({ version: 1, workflows: {} });

const slashes = (value) => String(value || '').replace(/\\/g, '/');
const baseName = (value) => slashes(value).split('/').pop().toLowerCase();

/** A memory read from a file, with anything malformed left out. */
export function cleanMemory(data) {
    const memory = emptyMemory();
    for (const [key, entry] of Object.entries(data?.workflows || {})) {
        if (!key || typeof entry !== 'object' || !entry) continue;
        const picks = {};
        for (const [from, pick] of Object.entries(entry.picks || {})) {
            if (from && typeof pick?.to === 'string' && pick.to) {
                picks[from] = { to: pick.to, hash: String(pick.hash || ''), size: Number(pick.size) || 0, at: Number(pick.at) || 0 };
            }
        }
        if (Object.keys(picks).length) {
            memory.workflows[key] = { sig: String(entry.sig || ''), name: String(entry.name || ''), at: Number(entry.at) || 0, picks };
        }
    }
    return memory;
}

/** The fingerprint of a workflow as opened: its model values by node type, in order. */
export function workflowSignature(refs) {
    const parts = refs.map(ref => `${ref.type}:${slashes(ref.value)}`).sort();
    return parts.length ? parts.join('|') : '';
}

/** The entry for this workflow: by its id, else by the models it opened with. */
export function findWorkflow(memory, key, sig) {
    if (key && Object.hasOwn(memory.workflows, key)) return memory.workflows[key];
    if (!sig) return null;
    const anonymous = `sig:${sig}`;
    if (Object.hasOwn(memory.workflows, anonymous)) return memory.workflows[anonymous];
    // Older versions stored an id-less graph under the temporary id ComfyUI generated.
    return key ? null : Object.values(memory.workflows).find(entry => entry.sig === sig) || null;
}

/** What the person chose for `from` in this workflow, or null. */
export function pickFor(memory, key, sig, from) {
    return findWorkflow(memory, key, sig)?.picks[from] || null;
}

/** The newest choice for a file of the same name in another workflow, as a suggestion: { to, name } or null. */
export function suggestionFor(memory, key, sig, from) {
    const own = findWorkflow(memory, key, sig);
    const name = baseName(from);
    let best = null;
    for (const entry of Object.values(memory.workflows)) {
        if (entry === own) continue;
        for (const [value, pick] of Object.entries(entry.picks)) {
            if (baseName(value) === name && (!best || pick.at > best.at)) best = { to: pick.to, name: entry.name, at: pick.at };
        }
    }
    return best;
}

/** Keeps a choice; returns the memory (changed in place). Old workflows and picks beyond the caps go. */
export function rememberPick(memory, { key, sig, name }, from, { to, hash = '', size = 0 }, now = Date.now()) {
    if (!from || !to || from === to) return memory;
    const id = key || `sig:${sig}`;
    const entry = findWorkflow(memory, key, sig) || { sig, name, at: now, picks: {} };
    // Kept under the workflow's id from now on (found by its models before it had one here).
    for (const [other, value] of Object.entries(memory.workflows)) if (value === entry) delete memory.workflows[other];
    memory.workflows[id] = entry;
    entry.sig = sig || entry.sig;
    entry.name = name || entry.name;
    entry.at = now;
    entry.picks[from] = { to, hash: String(hash || ''), size: Number(size) || 0, at: now };
    prune(memory, entry);
    return memory;
}

/** Forgets the choice for `from` in this workflow; whether there was one. */
export function forgetPick(memory, key, sig, from) {
    const entry = findWorkflow(memory, key, sig);
    if (!entry?.picks[from]) return false;
    delete entry.picks[from];
    if (!Object.keys(entry.picks).length) {
        for (const [id, value] of Object.entries(memory.workflows)) if (value === entry) delete memory.workflows[id];
    }
    return true;
}

function prune(memory, entry) {
    const picks = Object.entries(entry.picks).sort((a, b) => b[1].at - a[1].at);
    for (const [from] of picks.slice(MAX_PICKS)) delete entry.picks[from];
    const ids = Object.entries(memory.workflows).sort((a, b) => b[1].at - a[1].at);
    for (const [id] of ids.slice(MAX_WORKFLOWS)) delete memory.workflows[id];
}

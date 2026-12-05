/**
 * Model Check when a workflow opens: ComfyUI hands every load to extensions
 * (`afterConfigureGraph`) before it looks for missing models itself, so the models found
 * here are put back before ComfyUI marks anything red: the same file under another name or
 * folder (by hash), and the files the person chose by hand for this workflow before
 * (model_memory.js). One bar over the canvas says so, with Undo (ui_doctor_banner.js).
 * Choices are remembered from then on: any later change of a missing model's drop-down to a
 * file that is here, through Model Check's page, the model picker or ComfyUI's own list.
 * Settings → Workflows & Tools turns the put-back off. Owns the memory file's reads and writes.
 */

import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";
import {
    checkWorkflowModels, isProblem, localModelRecord, markRemembered, missingValues, putBackModels, putBackTarget, undoPutBack,
} from './model_check.js';
import {
    MEMORY_FILE, cleanMemory, emptyMemory, forgetPick, pickFor, rememberPick, suggestionFor, workflowSignature,
} from './model_memory.js';
import { showOpenCheck } from './ui_doctor_banner.js';

const PUT_BACK_KEY = 'anomalous_put_back_on_open';
const WAIT_MS = 3000; // longer than this, the workflow opens and the models follow
const opened = new Map();   // workflow id or signature → { key, sig, originals: Map(box → value) }
const declined = new Map(); // workflow → values whose put-back the person undid (this page only)
const stayedMissing = new Map(); // workflow id → values still missing after its last check
let memory = null;
let reading = null;
let writing = Promise.resolve();
let quiet = false;          // Model Check itself is writing: not the person's choice
let held = false;           // the review console's sandbox: no memory, it checks its own tab
let openRun = 0;

/** Whether opening a workflow puts found models back (on unless turned off). */
export function putBackOnOpen() {
    try {
        return localStorage.getItem(PUT_BACK_KEY) !== 'false';
    } catch {
        return true;
    }
}

export function setPutBackOnOpen(on) {
    try {
        localStorage.setItem(PUT_BACK_KEY, on ? 'true' : 'false');
    } catch { /* stays as it was for this page */ }
}

async function readFile() {
    const response = await api.getUserData(MEMORY_FILE);
    if (response.status === 404) return emptyMemory();
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return cleanMemory(await response.json());
}

/**
 * While the review console's sandbox is on, opening its tabs is checked by the sandbox
 * (checkOpenWorkflow after its boxes list its files) and nothing of the person's memory is
 * read or written.
 */
export function holdOpenCheck(on) {
    held = Boolean(on);
}

/** The memory, read once per page (an empty one in the sandbox). */
export function loadMemory() {
    if (held) return Promise.resolve(emptyMemory());
    reading ||= readFile().catch((error) => {
        console.warn('[AMB] Model check: the remembered choices could not be read.', error);
        return emptyMemory();
    }).then((data) => {
        memory ||= data;
    });
    // The newest copy: each change below replaces it.
    return reading.then(() => memory);
}

/** Reads the file again, changes it, writes it: another tab's choices are kept. A file that cannot be read is left alone. */
function update(change) {
    if (held) return writing;
    writing = writing.then(async () => {
        const fresh = await readFile();
        change(fresh);
        await api.storeUserData(MEMORY_FILE, fresh, { overwrite: true, stringify: true, throwOnError: true });
        memory = fresh;
    }).catch(error => console.warn('[AMB] Model check: the choice could not be remembered.', error));
    return writing;
}

const boxKey = (node, widget) => `${node.id}|${widget.name}`;
const workflowName = () => {
    const workflow = app.extensionManager?.workflow?.activeWorkflow;
    return String(workflow?.filename || workflow?.path || '').replace(/\.json$/i, '');
};

/** The open workflow as it was opened: its id, the models it opened with, each box's first value. */
function identityOf(entries) {
    const key = String(app.graph?.id || '');
    const known = key && opened.get(key);
    if (known) return known;
    const originals = new Map(entries.map(entry => [boxKey(entry.node, entry.widget), entry.value]));
    const sig = workflowSignature(entries.map(entry => ({ type: entry.node.type, value: entry.value })));
    const identity = { key, sig, originals };
    opened.set(key || `sig:${sig}`, identity);
    return identity;
}

/** The identity of the open workflow, when Model Check has seen it open. */
export function currentIdentity() {
    const key = String(app.graph?.id || '');
    return (key && opened.get(key)) || null;
}

/** The box's value when the workflow opened (what a remembered choice replaces). */
export function originalValue(entry) {
    return currentIdentity()?.originals.get(boxKey(entry.node, entry.widget)) || entry.value;
}

/** Adds what the person chose before (and suggestions from other workflows) to a check's entries. */
export async function withMemory(entries) {
    const known = await loadMemory();
    const identity = currentIdentity() || identityOf(entries);
    return markRemembered(entries, {
        pickOf: entry => pickFor(known, identity.key, identity.sig, entry.value),
        suggestionOf: entry => suggestionFor(known, identity.key, identity.sig, entry.value),
    });
}

/** The person chose `to` for the box that opened with `from`: remembered for this workflow. */
function remember(identity, from, to) {
    if (held || !from || !to || from === to) return;
    const record = localModelRecord(to) || {};
    const name = workflowName();
    rememberPick(memory || emptyMemory(), { key: identity.key, sig: identity.sig, name }, from, { to, ...record });
    update(fresh => rememberPick(fresh, { key: identity.key, sig: identity.sig, name }, from, { to, ...record }));
}

/** Forgets the choice for the box that opened with `from`. */
export function forgetChoice(from) {
    const identity = currentIdentity();
    if (!identity) return Promise.resolve();
    if (memory) forgetPick(memory, identity.key, identity.sig, from);
    return update(fresh => forgetPick(fresh, identity.key, identity.sig, from));
}

/** Watches a missing model's box: a later change to a file that is here is the person's choice. */
function watchChoice(identity, entry) {
    const { node, widget } = entry;
    if (widget.anomalous_choice_watch === identity) return;
    const first = widget.anomalous_choice_watch ? widget.anomalous_choice_base : widget.callback;
    widget.anomalous_choice_watch = identity;
    widget.anomalous_choice_base = first;
    const from = identity.originals.get(boxKey(node, widget)) || entry.value;
    widget.callback = function (value, ...rest) {
        const result = first?.apply(this, [value, ...rest]);
        const here = Array.isArray(widget.options?.values) && widget.options.values.includes(value);
        if (!quiet && typeof value === 'string' && value !== from && here) remember(identity, from, value);
        return result;
    };
}

/** Puts back found models without them counting as the person's choice; the entries put in. */
export function quietPutBack(entries, options) {
    quiet = true;
    try {
        return putBackModels(entries, options);
    } finally {
        quiet = false;
    }
}

const putBackRecord = (entry) => ({ node: entry.node, widget: entry.widget, from: entry.value, to: putBackTarget(entry),
    why: entry.state === 'fixable' ? 'same' : 'choice' });

/** Takes the put-back of this opening out again; it stays out for this workflow until the page reloads. */
async function undoOpening(identity, done) {
    const key = identity.key || `sig:${identity.sig}`;
    const values = declined.get(key) || new Set();
    for (const item of done) values.add(item.from);
    declined.set(key, values);
    const count = undoPutBack(done);
    return { entries: await checkWorkflowModels(), count };
}

/** Runs for every workflow ComfyUI opens (a file, a picture, a tab, the one restored at startup). */
export function onWorkflowOpened(getOwner) {
    if (held) return undefined;
    // Back to a tab whose missing models were all checked before (nothing more to find): the
    // check runs beside the load instead of holding it up.
    const stayed = stayedMissing.get(String(app.graph?.id || ''));
    const missing = missingValues();
    if (stayed && [...missing].every(value => stayed.has(value))) {
        checkOpenWorkflow(getOwner).catch(error => console.warn('[AMB] Model check: checking the workflow failed.', error));
        return undefined;
    }
    return checkOpenWorkflow(getOwner, { opening: true });
}

/**
 * Checks the open workflow, puts back what was found and shows the bar. `opening`: ComfyUI
 * is still loading it (its history starts after this), else it is a step of its own.
 */
export function checkOpenWorkflow(getOwner, { opening = false } = {}) {
    const run = ++openRun;
    const timing = { late: !opening };
    const finished = finishCheck(getOwner, run, timing);
    if (!opening) return finished;
    // A slow check does not hold the workflow up: it opens, and the models follow as a step of their own.
    const wait = new Promise(resolve => setTimeout(() => {
        timing.late = true;
        resolve();
    }, WAIT_MS));
    return Promise.race([finished, wait]);
}

async function finishCheck(getOwner, run, timing) {
    const entries = await checkWorkflowModels().then(withMemory);
    if (run !== openRun) return;
    const identity = currentIdentity() || identityOf(entries);
    for (const entry of entries) if (isProblem(entry) && entry.state !== 'fixable') watchChoice(identity, entry);
    let done = [];
    if (putBackOnOpen()) {
        const skip = declined.get(identity.key || `sig:${identity.sig}`);
        const wanted = entries.filter(entry => !skip?.has(entry.value));
        // While the workflow opens, ComfyUI's history has not started: the put-back is where it begins.
        done = quietPutBack(wanted, { step: timing.late }).map(putBackRecord);
    }
    const left = done.length ? await checkWorkflowModels().then(withMemory) : entries;
    if (run !== openRun) return;
    for (const entry of left) if (isProblem(entry) && entry.state !== 'fixable') watchChoice(identity, entry);
    if (identity.key) stayedMissing.set(identity.key, new Set(left.filter(isProblem).map(entry => entry.value)));
    showOpenCheck(getOwner, left, { done, undo: () => undoOpening(identity, done) });
}

/** The person's remembered choice for the box that opened with `from` in the open workflow, or null. */
export function rememberedFor(from) {
    const identity = currentIdentity();
    return identity && memory ? pickFor(memory, identity.key, identity.sig, from) : null;
}

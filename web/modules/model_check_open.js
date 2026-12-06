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
    checkWorkflowModels, isProblem, localModelRecord, markRemembered, missingValues, putBackModels, putBackTarget, restoredEntry, undoPutBack,
} from './model_check.js';
import {
    MEMORY_FILE, cleanMemory, emptyMemory, forgetPick, pickFor, rememberPick, suggestionFor, workflowSignature,
} from './model_memory.js';
import { hideDoctorBanner, showOpenCheck } from './ui_doctor_banner.js';

const PUT_BACK_KEY = 'anomalous_put_back_on_open';
const WAIT_MS = 3000; // longer than this, the workflow opens and the models follow
let opened = null; // current graph and its original widget values
let sourceId; // undefined for hosts that do not provide the serialized workflow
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
    openRun++;
    opened = null;
    sourceId = undefined;
}

function initialize() {
    reading ||= readFile().catch((error) => {
        console.warn('[AMB] Model check: the remembered choices could not be read.', error);
        return emptyMemory();
    }).then((data) => {
        memory ||= data;
    });
    return reading;
}

export async function loadMemory() {
    if (held) return emptyMemory();
    await initialize();
    await writing;
    return held ? emptyMemory() : memory;
}

/** Reads the file again, changes it, writes it: another tab's choices are kept. A file that cannot be read is left alone. */
function update(change) {
    if (held) return writing;
    const initialized = initialize();
    const persist = async () => {
        await initialized;
        if (held) return;
        const fresh = await readFile();
        if (held) return;
        change(fresh);
        await api.storeUserData(MEMORY_FILE, fresh, { overwrite: true, stringify: true, throwOnError: true });
        memory = fresh;
    };
    writing = writing.then(() => globalThis.navigator?.locks
        ? navigator.locks.request(MEMORY_FILE, persist) : persist())
        .catch(error => console.warn('[AMB] Model check: the choice could not be remembered.', error));
    return writing;
}

const boxKey = (node, widget) => `${node.id}|${widget.name}`;
const workflowName = () => {
    const workflow = app.extensionManager?.workflow?.activeWorkflow;
    return String(workflow?.filename || workflow?.path || '').replace(/\.json$/i, '');
};

/** The open workflow as it was opened: its id, the models it opened with, each box's first value. */
function identityOf(entries) {
    if (currentIdentity()) return opened;
    const graphId = String(app.graph?.id || '');
    const key = sourceId ?? graphId;
    const originals = new Map(entries.map(entry => [boxKey(entry.node, entry.widget), entry.value]));
    const sig = workflowSignature(entries.map(entry => ({ type: entry.node.type, value: entry.value })));
    opened = { key, sig, originals, graph: app.graph, graphId };
    return opened;
}

/** The identity of the open workflow, when Model Check has seen it open. */
export function currentIdentity() {
    return opened?.graph === app.graph && opened?.graphId === String(app.graph?.id || '') ? opened : null;
}

/** The box's value when the workflow opened (what a remembered choice replaces). */
export function originalValue(entry) {
    return currentIdentity()?.originals.get(boxKey(entry.node, entry.widget)) || entry.value;
}

/** Adds what the person chose before (and suggestions from other workflows) to a check's entries. */
export async function withMemory(entries, current = () => true) {
    const known = await loadMemory();
    if (!current()) return entries;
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
    const at = Date.now();
    update(fresh => rememberPick(fresh, { key: identity.key, sig: identity.sig, name }, from, { to, ...record }, at));
}

/** Forgets the choice for the box that opened with `from`. */
export function forgetChoice(from) {
    const identity = currentIdentity();
    if (!identity) return Promise.resolve();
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
    const verified = entry.state === 'fixable' ? entry.target : null;
    widget.callback = function (value, ...rest) {
        const result = first?.apply(this, [value, ...rest]);
        const here = Array.isArray(widget.options?.values) && widget.options.values.includes(value);
        if (!quiet && currentIdentity() === identity && app.graph.getNodeById(node.id) === node && typeof value === 'string' && value !== from && value !== verified && here) remember(identity, from, value);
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
async function undoOpening(identity, done, current) {
    if (!current()) return null;
    const key = identity.key || `sig:${identity.sig}`;
    const values = declined.get(key) || new Set();
    for (const item of done) {
        if (item.widget.value === item.to && app.graph.getNodeById(item.node.id) === item.node) {
            values.add(declineKey(item.node, item.widget, item.from));
        }
    }
    declined.set(key, values);
    const count = undoPutBack(done);
    const entries = await checked(current);
    if (!current()) return null;
    track(identity, entries);
    return { entries, count };
}

const declineKey = (node, widget, value) => JSON.stringify([node.id, widget.name, value]);

function track(identity, entries) {
    for (const entry of entries.filter(isProblem)) watchChoice(identity, entry);
    stayedMissing.set(identity.key || `sig:${identity.sig}`, new Set(entries.filter(isProblem).map(entry => entry.value)));
}

function checked(current) {
    return checkWorkflowModels({ current }).then(entries => withMemory(entries, current));
}

/** Capture the saved id before ComfyUI assigns a new one to an id-less file. */
export function beforeWorkflowConfigure(data) {
    openRun++;
    opened = null;
    hideDoctorBanner();
    sourceId = String(data?.id || '');
}

/** Captures this opening, including hosts that reuse one graph object across tab loads. */
export function currentOpening() {
    const run = openRun, graph = app.graph, id = graph?.id;
    return () => openRun === run && app.graph === graph && graph?.id === id;
}

/** Runs for every workflow ComfyUI opens (a file, a picture, a tab, the one restored at startup). */
export function onWorkflowOpened(getOwner) {
    if (held) return undefined;
    // Back to a tab whose missing models were all checked before (nothing more to find): the
    // check runs beside the load instead of holding it up.
    const stayed = stayedMissing.get(sourceId ?? String(app.graph?.id || ''));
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
    openRun++;
    const current = currentOpening();
    const timing = { late: !opening };
    const finished = finishCheck(getOwner, current, timing);
    if (!opening) return finished;
    // A slow check does not hold the workflow up: it opens, and the models follow as a step of their own.
    const wait = new Promise(resolve => setTimeout(() => {
        timing.late = true;
        resolve();
    }, WAIT_MS));
    return Promise.race([finished, wait]);
}

async function finishCheck(getOwner, current, timing) {
    const entries = await checked(current);
    if (!current()) return;
    const identity = currentIdentity();
    const skip = declined.get(identity.key || `sig:${identity.sig}`);
    const wanted = entries.filter(e => !skip?.has(declineKey(e.node, e.widget, e.value)));
    const applied = new Set(putBackOnOpen() ? quietPutBack(wanted, { step: timing.late }) : []);
    if (!current()) return;
    const done = [...applied].map(putBackRecord);
    const left = entries.filter(e => app.graph.getNodeById(e.node.id) === e.node).map(entry => {
        if (applied.has(entry) || (entry.value !== entry.widget.value && entry.widget.options?.values?.includes(entry.widget.value))) {
            return restoredEntry(entry);
        }
        return entry;
    });
    for (const entry of applied) watchChoice(identity, entry);
    track(identity, left);
    showOpenCheck(getOwner, left, { done, undo: () => undoOpening(identity, done, current) });
}

/** The person's remembered choice for the box that opened with `from` in the open workflow, or null. */
export function rememberedFor(from) {
    const identity = currentIdentity();
    return identity && memory ? pickFor(memory, identity.key, identity.sig, from) : null;
}

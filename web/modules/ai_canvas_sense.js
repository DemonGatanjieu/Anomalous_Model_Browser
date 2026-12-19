/**
 * What the canvas in front is like right now, so a start can offer what fits it (ai_start_scenes.js):
 * a run on it just failed, it is empty, it shows a picture it made, or none of these. Read only: it
 * looks at the nodes on the page and at what ComfyUI says about its runs, asks no server and changes
 * nothing. A failure belongs to the canvas it happened on (its tab, and the node that failed still
 * there), is over with that canvas's next good run, and is no news after half an hour. What ComfyUI
 * refuses to run at all (a missing model, an input nothing feeds) never becomes a run error: it is read
 * from the page's own list (app.lastNodeErrors).
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';

const FRESH_MS = 30 * 60 * 1000;
const WHY_CHARS = 300;
const LOOK_MS = 1000;
const PICTURE = /\.(png|jpe?g|webp|gif)$/i;

let failed = null; // the last run error on this page: {path, node, type, why, at}
let refused = { errors: null, path: '' }; // the page's last refused run, and the tab in front when it was first seen
const madeBy = new Map(); // tab path -> the node that last made pictures there
let listening = false;

/** The tab open now: {path, name}. */
export function frontTab() {
    const tab = app.extensionManager?.workflow?.activeWorkflow;
    return { path: String(tab?.path || ''), name: String(tab?.filename || tab?.path || '').replace(/\.json$/i, '') };
}

/** A failure in one line, ComfyUI's words: the node and why; the list of what it would have taken left out. */
export function errorWords(type, message, details = '') {
    const why = [message, details].map(part => String(part || '').trim()).filter(Boolean).join(': ').replace(/\s+not in \[[\s\S]*$/, '');
    return `${type ? `${type}: ` : ''}${why}`.replace(/\s+/g, ' ').trim().slice(0, WHY_CHARS);
}

/** The node a run names, on the canvas itself ("12:3" is node 3 inside node 12). */
const topId = id => String(id ?? '').split(':')[0];
const nodeAt = (nodes, id) => nodes.find(node => String(node.id) === topId(id)) || null;

/** Whether failure `error` is this canvas's (`nodes`, tab `path`) and still news at `now`. */
export function errorHere(error, nodes, path, now = Date.now()) {
    if (!error || now - error.at > FRESH_MS) return false;
    const node = nodeAt(nodes, error.node);
    if (!node || (error.path ? error.path !== path : Boolean(path))) return false;
    return String(error.node).includes(':') || !error.type || node.type === error.type;
}

/** What ComfyUI refused to run on this canvas, as words, from the page's list; '' when nothing. */
export function refusedHere(nodeErrors, nodes) {
    for (const [id, item] of Object.entries(nodeErrors || {})) {
        const first = item?.errors?.[0];
        const node = nodeAt(nodes, id);
        if (first && node && (String(id).includes(':') || !item.class_type || node.type === item.class_type)) return errorWords(item.class_type || node.type, first.message, first.details);
    }
    return '';
}

/** The saved pictures `node` shows ({filename, subfolder}), as ComfyUI keeps them on it or in its list. */
export function savedPictures(node, outputs = null) {
    const shown = node?.images?.length ? node.images : outputs?.[node?.id]?.images;
    return (Array.isArray(shown) ? shown : []).filter(item => item?.type === 'output' && PICTURE.test(item.filename || ''))
        .map(item => ({ filename: item.filename, subfolder: item.subfolder || '' }));
}

/** The newest saved picture on the canvas: of the node that made pictures last (`last`), else of the one furthest along. */
export function newestPicture(nodes, outputs = null, last = null) {
    const showing = nodes.map(node => ({ node, pictures: savedPictures(node, outputs) })).filter(item => item.pictures.length);
    if (!showing.length) return null;
    const found = showing.find(item => String(item.node.id) === topId(last))
        || showing.reduce((best, item) => ((item.node.order ?? 0) >= (best.node.order ?? 0) ? item : best));
    return found.pictures.at(-1);
}

/** 'empty', 'failed', 'picture' or 'plain', from how many nodes there are, the failure's words and the picture. */
export function canvasState(count, why, picture) {
    if (!count) return 'empty';
    if (why) return 'failed';
    return picture ? 'picture' : 'plain';
}

const nodesNow = () => (app.rootGraph || app.graph)?._nodes || [];

/** The refused run's words when it is this tab's (the page keeps one list, whichever canvas is in front). */
function refusal(nodes, path) {
    const errors = app.lastNodeErrors || null;
    if (errors !== refused.errors) refused = { errors, path };
    return refused.path === path ? refusedHere(errors, nodes) : '';
}

/** The canvas in front: {state, name, path, why (the failure's words), picture ({filename, subfolder}) or null}. */
export function senseCanvas() {
    const nodes = nodesNow();
    const { path, name } = frontTab();
    const why = nodes.length ? (errorHere(failed, nodes, path) ? failed.why : refusal(nodes, path)) : '';
    const picture = nodes.length ? newestPicture(nodes, app.nodeOutputs, madeBy.get(path)) : null;
    return { state: canvasState(nodes.length, why, picture), name, path, why, picture };
}

/** Once (browser_entry.js, with the failure offer): follows the page's runs, to know what just failed and what was made last. */
export function followRuns() {
    if (listening) return;
    listening = true;
    /** The tab a run's node is on, when that is the one in front; '' when another tab's run says so. */
    const pathOf = (id, type) => {
        const node = nodeAt(nodesNow(), id);
        return node && (!type || String(id).includes(':') || node.type === type) ? frontTab().path : '';
    };
    api.addEventListener('promptQueued', () => { refused = { errors: app.lastNodeErrors || null, path: frontTab().path }; });
    api.addEventListener('execution_error', ({ detail }) => {
        if (!detail) return;
        failed = { path: pathOf(detail.node_id, detail.node_type), node: detail.node_id, type: detail.node_type || '', at: Date.now(),
            why: errorWords(detail.node_type, detail.exception_message) };
    });
    api.addEventListener('execution_success', () => {
        const path = frontTab().path;
        if (failed && (failed.path ? failed.path === path : !path)) failed = null;
    });
    api.addEventListener('executed', ({ detail }) => {
        const id = detail?.display_node ?? detail?.node;
        const path = pathOf(id, '');
        if (path && detail?.output?.images?.some(item => item?.type === 'output')) madeBy.set(path, String(id));
    });
}

/**
 * Looks at the canvas about every second while a start is open and calls `changed(sense)` when it became
 * another (another tab, a failure, a new picture). `busy()`: the pointer is on what would be redrawn, so it
 * waits for the next look. Returns {now(), stop()}.
 */
export function watchCanvas(changed, busy = () => false) {
    const signature = sense => JSON.stringify(sense);
    let seen = senseCanvas();
    const timer = setInterval(() => {
        if (document.hidden || busy()) return;
        const sense = senseCanvas();
        if (signature(sense) === signature(seen)) return;
        seen = sense;
        changed(sense);
    }, LOOK_MS);
    return { now: () => seen, stop: () => clearInterval(timer) };
}

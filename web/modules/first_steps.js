/**
 * The getting-started list (「起步清单」) as the server keeps it (api/first_steps.py): read, changed, and followed by what
 * draws it (ui_first_steps.js). The server ticks a step by what really happened; the page only asks again: after its own
 * change, when a run ended, and while an AI works through the list, at each of its steps. Nothing is asked while no
 * drawing of it is on the page.
 */

import { api } from '../../../scripts/api.js';

const READ_MS = 600; // an AI's steps come in bursts: one read for them
const watchers = new Map(); // what draws it -> { draw, shown }
let latest = null; // look() of api/first_steps.py: {shown, ended, came, task: {id, taken} | null, steps: [{id, done, …}]}
let timer = 0;
let listening = false;

/** The list as last read; null before the first read, or from an older server. */
export const firstStepsNow = () => latest;

/** Whether an AI app called AMB before, as far as the list last read knows: one connected a moment ago has taken no task yet. */
export const aiCame = () => Boolean(latest?.came);

function live() {
    for (const [node, watcher] of watchers) {
        if (node.isConnected) watcher.shown = true;
        else if (watcher.shown) watchers.delete(node);
    }
    return watchers.size > 0;
}

function take(list) {
    latest = list;
    live();
    for (const { draw } of [...watchers.values()]) draw(list);
}

export async function readFirstSteps() {
    const list = await fetch('/anomalous/first_steps').then(response => (response.ok ? response.json() : null)).catch(() => null);
    if (list?.steps) take(list);
    return latest;
}

/** 'opened' | 'cards' | 'task' (with its id) | 'hide' | 'show'; throws what the server said when it could not. */
export async function changeFirstSteps(what, value = '') {
    const response = await fetch('/anomalous/first_steps', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, value }),
    });
    const list = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(list.message || list.error || `HTTP ${response.status}`);
    take(list);
}

function listen() {
    if (listening) return;
    listening = true;
    api.addEventListener('anomalous.ai_task', () => { if (latest?.task) readSoon(); });
    api.addEventListener('execution_success', readSoon);
}

/** Draws `node`'s content with `draw(list)` now, when it is known, and at every change while `node` is on the page. */
export function watchFirstSteps(node, draw) {
    listen();
    watchers.set(node, { draw, shown: false });
    if (latest) draw(latest);
    void readFirstSteps();
}

function readSoon() {
    if (!latest || latest.ended || !live()) return;
    clearTimeout(timer);
    timer = setTimeout(readFirstSteps, READ_MS);
}


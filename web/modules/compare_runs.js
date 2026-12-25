/**
 * The pictures 比一比 shows: which were made already, and running the ones that are not, off the canvas
 * (off_canvas_runs.js), one set after the other so a model is loaded once. What was made is remembered in this browser by
 * the values and the seeds, so the same comparison never runs twice; one that is gone, or whose name a later picture
 * took (ComfyUI gives the number of a deleted one again), is forgotten. The runs
 * under way belong to the ComfyUI page, not to AMB's window: closing it stops nothing. No DOM.
 */

import { outputUrl } from './ai_task_view.js';
import { SEVERAL } from './compare_plan.js';
import { readDetached } from './detached_graph.js';
import { outcomeOf, refusal } from './job_sheet_plan.js';
import { followRun, picturesOf, problemsOf, queueWorkflow, recordOf, seedsIn, takeBack, workflowInPicture } from './off_canvas_runs.js';
import { pageWatchers } from './page_watchers.js';
import { readWhole, valuesMark } from './save_back_changes.js';
import { baseSeed } from './snapshot_plan.js';

const KEY = 'anomalous_compare_pictures';
const KEPT = 300;

let kept = null; // { pictures: Map(cell key → { filename, subfolder, folder, stamp: the file's own mark }), seeds: Map(card#preset → [seed]) }
const marks = new WeakMap(); // workflow → its values' mark
const cells = new Map(); // cell key → { state: 'waiting' | 'drawing' | 'failed', share, why, id }, of the runs of this visit
const looked = new Map(); // cell key → false while its file is looked at, true once it is the one that was made
const watchers = pageWatchers();
let line = null; // the comparison under way: { stopped, keys: of its cells }

export const watchCompare = (node, draw) => watchers.add(node, draw);
const tell = () => { for (const draw of watchers.live()) draw(); };

function store() {
    if (kept) return kept;
    let read = {};
    try {
        read = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch (error) {
        console.warn('[AMB] The pictures compared before could not be read.', error);
    }
    kept = { pictures: new Map(read.pictures || []), seeds: new Map(read.seeds || []) };
    return kept;
}

function keep(map, key, value) {
    map.delete(key);
    map.set(key, value);
    for (const oldest of [...map.keys()].slice(0, Math.max(0, map.size - KEPT))) map.delete(oldest);
    try {
        localStorage.setItem(KEY, JSON.stringify({ pictures: [...kept.pictures], seeds: [...kept.seeds] }));
    } catch (error) {
        console.warn('[AMB] The pictures compared are remembered until this page is reloaded only.', error);
    }
}

/** The picture of `workflow` from `seeds`: its name among the pictures made. */
export function cellKey(workflow, seeds) {
    if (!marks.has(workflow)) marks.set(workflow, valuesMark(readDetached(workflow, readWhole)));
    return `${marks.get(workflow)}|${seeds.join(',')}`;
}

/** What there is of a cell: { image } made, { state, share, why } under way or failed, or {}. */
export const cellOf = (key) => {
    const image = store().pictures.get(key);
    if (!image) return cells.get(key) || {};
    if (looked.get(key)) return { image };
    if (!looked.has(key)) void look(key, image);
    return {};
};

/** The mark of a picture's file, its time and size; '' when there is no such file. */
async function stampOf(image) {
    const response = await fetch(outputUrl(image), { method: 'HEAD', cache: 'no-store' }).catch(() => null);
    return response?.ok ? response.headers.get('ETag') || response.headers.get('Last-Modified') || 'there' : '';
}

/** A picture remembered from another visit: still the file that was made then? */
async function look(key, image) {
    looked.set(key, false);
    const stamp = await stampOf(image);
    if (stamp && stamp === image.stamp) looked.set(key, true);
    else forgetPicture(key);
    tell();
}

async function keepPicture(key, image) {
    const stamp = await stampOf(image);
    if (!stamp) return;
    looked.set(key, true);
    keep(store().pictures, key, { ...image, stamp });
}

export function forgetPicture(key) {
    looked.delete(key);
    if (store().pictures.delete(key)) tell();
}

/** Whether a comparison is under way; with `wanted`: one that makes any of those. */
export const comparing = wanted => Boolean(line) && (!wanted || wanted.some(({ key }) => line.keys.has(key)));

/** Those of `wanted` with no picture yet, each once: two sets may hold the same values. */
export const missingOf = wanted => [...new Map(wanted.filter(({ key }) => !cellOf(key).image).map(cell => [cell.key, cell])).values()];

/**
 * The seeds comparisons of `page` (card#preset) begin with: those it had, else the ones `image`, the newest picture
 * of the set compared with, was made with, which is then its picture; else those in its `workflow`.
 */
export async function firstSeeds(page, workflow, image) {
    const { seeds } = store();
    const boxes = await seedsIn(workflow);
    if (seeds.get(page)?.length === boxes.length) return seeds.get(page);
    let found = null;
    try {
        found = image ? await seedsIn(await workflowInPicture(image)) : null;
    } catch (error) {
        console.warn('[AMB] A picture does not say its seeds: the workflow\'s own are used.', error);
    }
    const same = found?.length === boxes.length;
    const chosen = (same ? found : boxes).map(seed => (seed >= 0 && Number.isSafeInteger(seed + SEVERAL) ? seed : baseSeed())); // -1: a new one at every run
    if (same && chosen.length && chosen.every((seed, at) => seed === found[at])) await keepPicture(cellKey(workflow, chosen), { filename: image.filename, subfolder: image.subfolder || '', folder: 'output' });
    keep(seeds, page, chosen);
    return chosen;
}

/** Other seeds from now on. */
export function newSeeds(page) {
    keep(store().seeds, page, (store().seeds.get(page) || []).map(() => baseSeed()));
}

/**
 * Runs `wanted` ([{ key, name, workflow, seeds }]), what is missing of it, in that order. Each workflow is checked
 * first: with one ComfyUI would refuse nothing runs, and the reasons come back, [{ name, why }].
 */
export async function runMissing(wanted) {
    if (line) return [];
    const missing = missingOf(wanted);
    const mine = line = { stopped: false, keys: new Set(missing.map(cell => cell.key)) };
    for (const { key } of missing) cells.set(key, { state: 'waiting', share: null, why: '', id: '' });
    tell();
    const refused = [];
    try {
        for (const [workflow, name] of new Map(missing.map(cell => [cell.workflow, cell.name]))) {
            const problems = await problemsOf(workflow);
            if (problems.length) refused.push({ name, why: problems.slice(0, 3).join('\n') });
        }
        if (refused.length) mine.stopped = true;
        for (const cell of missing) {
            if (mine.stopped) break;
            await send(mine, cell);
        }
    } catch (error) {
        refused.push({ name: '', why: refusal(error) });
        mine.stopped = true;
    }
    for (const { key } of missing) if (!cells.get(key)?.id) cells.delete(key);
    if (line === mine && !going().length) line = null;
    tell();
    return refused;
}

const going = () => [...cells.values()].filter(cell => cell.state !== 'failed');

async function send(mine, { key, workflow, seeds }) {
    const { id } = await queueWorkflow(workflow, seeds);
    if (mine.stopped) return void takeBack(id);
    const cell = cells.get(key);
    cell.id = id;
    followRun(id, {
        drawing: (share) => {
            Object.assign(cell, { state: 'drawing', share: share ?? cell.share });
            tell();
        },
        ended: () => void ended(mine, key, cell),
    });
    tell();
}

async function ended(mine, key, cell) {
    const record = await recordOf(cell.id);
    const { outcome, why } = outcomeOf(record);
    const [image] = outcome === 'ok' ? picturesOf(record) : [];
    if (image) await keepPicture(key, image);
    if (cells.get(key) === cell) {
        if (image || mine.stopped || outcome === 'interrupted' || outcome === 'gone') cells.delete(key);
        else Object.assign(cell, { state: 'failed', why });
    }
    if (line === mine && !going().length) line = null;
    tell();
}

/** Takes back what is not made yet; the pictures made stay. */
export function stopCompare() {
    if (!line) return;
    line.stopped = true;
    line = null;
    for (const [key, cell] of cells) {
        if (cell.state === 'failed') continue;
        cells.delete(key);
        if (cell.id) void takeBack(cell.id);
    }
    tell();
}

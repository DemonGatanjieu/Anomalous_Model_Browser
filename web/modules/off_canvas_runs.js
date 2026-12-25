/**
 * Running a workflow without touching the open canvas: on a graph of its own (detached_graph.js), checked with ComfyUI
 * first so a broken one says what is wrong, its seeds chosen, then queued; and following such a run by its id: when it
 * starts and how far it is, that it ended, ComfyUI's record of it and the pictures it kept. Home's box draws with it
 * (draw_here.js), as do a workflow's page (page_try.js) and its comparisons (compare_runs.js). No DOM.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { readDetached } from './detached_graph.js';
import { json, jsonOrNull, post } from './http_json.js';
import { translate as t } from './locales.js';
import { applySeeds, compiled, seedWidgets } from './snapshot_plan.js';

const ENDS = ['execution_success', 'execution_error', 'execution_interrupted'];
const PICTURE = /\.(png|jpe?g|webp|gif|avif)$/i;

/** The seeds of `workflow`, one for each box that holds one, in the order seedWidgets finds them. */
export const seedsIn = workflow => readDetached(workflow, graph => seedWidgets(graph).map(widget => widget.value));

/** Writes `seeds` into `graph`: one for each box, or the first in all of them when they are of another workflow. */
function putSeeds(graph, seeds) {
    const boxes = seedWidgets(graph);
    if (!seeds?.length) return applySeeds(graph);
    return boxes.forEach((box, at) => {
        const seed = boxes.length === seeds.length ? seeds[at] : seeds[0];
        const top = Number(box.options?.max) || Infinity;
        box.value = seed > top ? seed % top : seed;
    });
}

/** The workflow output picture `image` was made with; throws when it carries none. */
export async function workflowInPicture(image, signal) {
    const { workflow } = await json('/anomalous/inspect_image_material', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source_image: { type: 'output', ...image } }), signal })
        .catch((error) => { throw error.status === 400 ? new Error(t('compareNoWorkflow')) : error; });
    if (!workflow) throw new Error(t('compareNoWorkflow'));
    return workflow;
}

/** Puts `graph` in ComfyUI's queue; its id. */
export async function queueGraph(graph) {
    const answer = await api.queuePrompt(0, await compiled(app, graph));
    if (!answer?.prompt_id) throw new Error(t('drawRefused'));
    return answer.prompt_id;
}

/** Why ComfyUI would not run `workflow`, one line each; [] when it would. */
export const problemsOf = workflow => readDetached(workflow, async (graph) => {
    const { output } = await compiled(app, graph);
    return (await post('/anomalous/snapshot_check', { prompt: output })).problems || [];
});

/** Queues `workflow` once with `seeds` (seedsIn; none: new ones): { id, seeds }. */
export const queueWorkflow = (workflow, seeds = null) => readDetached(workflow, async (graph) => {
    putSeeds(graph, seeds);
    const used = seedWidgets(graph).map(widget => widget.value);
    return { id: await queueGraph(graph), seeds: used };
});

/** ComfyUI's record of run `id`: it is written a moment after the run says it has ended. */
export async function recordOf(id, looks = 20) {
    for (let look = 0; look < looks; look += 1) {
        const record = (await jsonOrNull(`/history/${encodeURIComponent(id)}`))?.[id];
        if (record) return record;
        if (look < looks - 1) await new Promise(resolve => setTimeout(resolve, 250));
    }
    return null;
}

/** The pictures a run kept, those of its last node first; one it only showed when it kept none. */
export function picturesOf(record) {
    const made = Object.values(record?.outputs || {}).reverse().flatMap(output => output.images || []).filter(image => PICTURE.test(image?.filename || ''));
    const kept = made.filter(image => image.type === 'output');
    return (kept.length ? kept : made).map(({ filename, subfolder = '', type }) => ({ filename, subfolder, folder: type }));
}

/** `done()` once every prompt of `ids` has ended, or left ComfyUI's queue another way (the user cleared it). */
export function whenEnded(ids, done) {
    const left = new Set(ids);
    let over = false;
    const finish = () => {
        if (over) return;
        over = true;
        ENDS.forEach(name => api.removeEventListener(name, ended));
        api.removeEventListener('status', emptied);
        done();
    };
    const ended = (event) => {
        left.delete(event.detail?.prompt_id);
        if (!left.size) finish();
    };
    const emptied = async (event) => {
        if (event.detail?.exec_info?.queue_remaining !== 0) return;
        const queue = await api.fetchApi('/queue').then(response => response.json(), () => null);
        const waiting = new Set([...(queue?.queue_running || []), ...(queue?.queue_pending || [])].map(item => item[1]));
        if (queue && !ids.some(id => waiting.has(id))) finish();
    };
    ENDS.forEach(name => api.addEventListener(name, ended));
    api.addEventListener('status', emptied);
}

/** Follows run `id`: `drawing(share)` as it goes (null until ComfyUI says how far), `ended()` once, however it ends. */
export function followRun(id, { drawing, ended }) {
    let over = false;
    const goes = ({ type, detail }) => {
        if (detail?.prompt_id === id && !over) drawing(type === 'progress' && detail.max ? detail.value / detail.max : null);
    };
    const heard = ['execution_start', 'progress'];
    heard.forEach(name => api.addEventListener(name, goes));
    const finish = () => {
        if (over) return;
        over = true;
        heard.forEach(name => api.removeEventListener(name, goes));
        ended();
    };
    whenEnded([id], finish);
    // One that had nothing left to compute may be over before anything listened.
    void recordOf(id, 1).then(record => record && finish());
}

/** Run `id` out of the queue, or interrupted when it is the one drawing. */
export async function takeBack(id) {
    const say = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
    await say('/queue', { delete: [id] });
    const queue = await jsonOrNull('/queue');
    if (queue?.queue_running?.some(item => item?.[1] === id)) await say('/interrupt', { prompt_id: id });
}

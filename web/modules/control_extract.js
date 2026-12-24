/**
 * Reading a pose or a depth map out of a picture (api/control_extract.py): the way to do it, the run in ComfyUI's queue,
 * and keeping what it gives in the control library. The canvas is never touched: a workflow of the user's own is
 * compiled on a graph off it, and the server runs it under a client id of its own. No DOM.
 */
import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { readDetached } from './detached_graph.js';
import { compiled } from './snapshot_plan.js';
import { parsePose } from './pose_exchange.js';
import { json, post } from './http_json.js';
import { newPoseName, savePose, uploadPosePicture } from './pose_library.js';

const FIRST_POLL = 350, LAST_POLL = 1500;
/** What each reader fetches the first time, in words (the pack's own files on Hugging Face). */
const SIZES = { DWPreprocessor: '350 MB', OpenposePreprocessor: '210 MB', DepthAnythingV2Preprocessor: '1.3 GB' };

/** {pose, depth}: {builtin: {node, pack, usable, on, downloaded, nodes?}, own: {filename, name} | null, gone}. */
export const extractWays = signal => json('/anomalous/extract/ways', { signal, cache: 'no-store' });
/** Use saved workflow `filename` for `kind`, or the built-in way for null; the ways as they are then. */
export const chooseWay = (kind, filename) => post('/anomalous/extract/ways', { kind, filename });

/** How much the built-in way still has to download before its first use, or "" when nothing or unknown. */
export const firstDownload = way => way && !way.own && way.builtin.downloaded === false ? SIZES[way.builtin.node] || '' : '';

function failure(reason, detail = '') {
    return Object.assign(new Error(reason), { reason, detail });
}

/** Saved workflow `filename` as ComfyUI would queue it, compiled off the canvas. */
async function ownPrompt(filename) {
    try {
        const { data } = await json(`/anomalous/recipe_full?filename=${encodeURIComponent(filename)}`);
        return await readDetached(data.workflow, async graph => (await compiled(app, graph)).output);
    } catch (error) {
        console.warn('[AMB] Could not read the extraction workflow:', error);
        throw failure('workflow');
    }
}

function pause(ms, signal) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(done, ms);
        function done() { signal?.removeEventListener('abort', stop); resolve(); }
        function stop() { clearTimeout(timer); reject(signal.reason); }
        signal?.addEventListener('abort', stop, { once: true });
    });
}

/**
 * Read `kind` out of `source` ({type, image}) the way `way` says. `onState(state)` hears {state: 'queued', ahead} and
 * {state: 'running'}. Gives {kind, openpose_json?, image?}; throws an error with `reason`, "cancelled" for one stopped here
 * (`signal`) or in ComfyUI.
 */
export async function runExtract({ kind, source, way, signal, onState = () => {} }) {
    const prompt = way?.own ? await ownPrompt(way.own.filename) : undefined;
    if (signal?.aborted) throw failure('cancelled');
    const { job } = await post('/anomalous/extract', { kind, source, prompt });
    try {
        for (let wait = FIRST_POLL; ; wait = Math.min(LAST_POLL, wait * 1.25)) {
            await pause(wait, signal);
            const now = await json('/anomalous/extract/job?' + new URLSearchParams({ id: job }), { signal, cache: 'no-store' });
            if (now.state === 'done') return now;
            if (now.state === 'cancelled') throw failure('cancelled');
            if (now.state === 'failed') throw failure(now.reason, now.detail);
            onState(now);
        }
    } catch (error) {
        if (!signal?.aborted) throw error;
        void post('/anomalous/extract/cancel', { job }).catch(() => {});
        throw failure('cancelled');
    }
}

/**
 * What a run (or a canvas node) gave, as a new asset of the control library named `title`: an editable pose where it
 * reported its joints, else the picture. `source`: the picture it was read from, whose veil the asset keeps.
 * Gives {saved, dropped}: `dropped`, how many people were too many for one pose.
 */
export async function keepResult({ kind, openpose_json: joints, image }, { title, source }) {
    const words = { title: { zh: title, en: title }, ...(source ? { from: source } : {}) };
    if (kind === 'pose' && joints) {
        let read;
        try {
            read = parsePose(joints);
        } catch (error) {
            if (error.message === 'poseNobody') throw failure('nobody');
            if (!image) throw failure('empty');
        }
        if (read) return { saved: await savePose({ name: newPoseName(), ...read.draft, ...words }), dropped: read.dropped || 0 };
    }
    if (!image) throw failure('empty');
    return { saved: await savePose({ name: newPoseName(kind), kind, ...image, ...words }), dropped: 0 };
}

/** A picture file of the user's, put in ComfyUI's temp folder: {type, image}. */
export async function stagePicture(file) {
    return { type: 'temp', image: await uploadPosePicture(file) };
}

/** Where the page shows a picture of ComfyUI's folders. */
export function pictureUrl({ type, image }) {
    const parts = image.split('/');
    const filename = parts.pop();
    return api.apiURL('/view?' + new URLSearchParams({ filename, subfolder: parts.join('/'), type }));
}

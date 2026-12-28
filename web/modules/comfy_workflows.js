/**
 * The workflows ComfyUI keeps itself (its own list on the left), beside AMB's: listed (api/comfy_workflows.py),
 * opened as the very file, so ComfyUI's own save goes back to it, and a copy of an AMB workflow put there. A
 * copy never takes a file's place: a name in use gets a number, and one that is there already, the same
 * throughout, is not put there twice. Nothing is kept in step between the two. No DOM.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { withoutSaves } from './recipe_parser.js';

const FOLDER = 'workflows/';
const MOST_COPIES = 200;
const store = () => app.extensionManager?.workflow || null;

/** {total, workflows: [{path, name, folder, modified, nodes, media, model, steps, loras, sketch}]}, newest first. */
export async function listComfyWorkflows(signal) {
    const response = await fetch('/anomalous/comfy_workflows', { signal, headers: { 'Comfy-User': api.user || '' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

/** Puts ComfyUI's workflow at `path` on the canvas in its own tab, as ComfyUI's list does. */
export async function openComfyWorkflow(path) {
    const workflows = store();
    const find = () => workflows.getWorkflowByPath(FOLDER + path);
    if (!find()) await workflows.syncWorkflows(); // saved since the page was opened
    const file = find();
    if (!file) throw new Error(`ComfyUI has no workflow ${path}`);
    if (workflows.activeWorkflow?.path === file.path) return;
    await file.load();
    await app.loadGraphData(file.activeState, true, true, file);
}

/** The text of ComfyUI's workflow at `path`. */
export async function readComfyWorkflow(path) {
    const response = await api.getUserData(FOLDER + path);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return response.text();
}

/** `name` as a file's: without what Windows does not take, and not hidden. */
export function comfyFileName(name) {
    // eslint-disable-next-line no-control-regex
    const plain = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, '').slice(0, 100).trim();
    return plain || 'workflow';
}

/**
 * Puts a copy of `workflow` in ComfyUI's list as `name`: {name, there} with the name it got; `there`: the same was in the
 * list already and nothing was written.
 */
export async function copyToComfy(workflow, name) {
    const { id: _, ...own } = withoutSaves(workflow); // ComfyUI gives it a number of its own
    const text = JSON.stringify(own);
    const stem = comfyFileName(name);
    await store()?.syncWorkflows?.();
    const taken = new Set((store()?.workflows || []).map(file => file.path.toLowerCase())); // as Windows compares them
    for (let copy = 1; copy <= MOST_COPIES; copy += 1) {
        const called = copy === 1 ? stem : `${stem} (${copy})`;
        const path = `${FOLDER}${called}.json`;
        if (!taken.has(path.toLowerCase())) {
            const response = await api.fetchApi(`/userdata/${encodeURIComponent(path)}?overwrite=false`, { method: 'POST', body: text });
            if (response.ok) {
                await store()?.syncWorkflows?.();
                return { name: called, there: false };
            }
            if (response.status !== 409) throw new Error(`HTTP ${response.status}`);
        }
        if (await readComfyWorkflow(`${called}.json`).catch(() => '') === text) return { name: called, there: true };
    }
    throw new Error(`${stem}: too many copies`);
}

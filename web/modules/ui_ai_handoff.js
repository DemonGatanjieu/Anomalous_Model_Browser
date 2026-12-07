/**
 * Handing something in Anomalous to an AI: "✦ Hand to AI" on a model's page, on an output
 * image's inspector, on a combo card and on a saved workflow's page. The user says what they want (prefilled), Anomalous
 * starts a task with it (POST /anomalous/ai_tasks, `about` naming the model, image or combo, so
 * the AI gets their ids from begin_task) and opens that task in the co-pilot beside the canvas (ui_copilot.js),
 * which says, until an AI takes it, the sentence to copy for the AI. Where the browser has the desktop window, the
 * new task goes there instead, its sentence copied (ui_ai_float.js deskFirst): the user's next stop is the AI app.
 * Pictures (the inspector's ✦, a gallery card's menu) can instead go to the task open now: the AI
 * gets the pictures themselves and what made them (POST /anomalous/ai_tasks/{id}/pictures). The canvas
 * (ui_ai_canvas_hand.js) starts its tasks here too.
 */

import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm, anomalousPrompt, rehearsalSurfaceScope } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { taskTitle } from './ai_task_title.js';

/** `leave()`: closes the window it was handed from (the image inspector) before going to the AI page. */
async function handToAi(owner, wish, about, leave = null) {
    const title = await anomalousPrompt(t('aiHandPrompt'), wish, t('aiHand'));
    if (title === null || title === undefined || !String(title).trim()) return;
    return startTask(owner, title, about, leave);
}

/**
 * Makes a task called `title` about `about` and returns it (null once `signal` aborted); throws what the
 * server said when it could not. `switches` are set on the new task first: {canvas: 'new' | 'current',
 * privacy: true}; optional `beforeNote(taskId)` runs before leaving `note` as the user's first message.
 * The canvas card's start (ui_ai_float_start.js) keeps the new task where it is; startTask opens it.
 */
export async function createTask(title, about, { switches = {}, note = '', beforeNote = null, signal = null, refs = [], notes = [] } = {}) {
    const response = await fetch('/anomalous/ai_tasks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: String(title).trim(), about }),
    });
    const data = await response.json().catch(() => ({}));
    if (signal?.aborted) return null;
    if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    const made = data.task;
    for (const [key, value] of Object.entries(switches)) {
        if (signal?.aborted) return null;
        const set = await fetch(`/anomalous/ai_tasks/${encodeURIComponent(made.id)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [key]: value }),
        });
        if (!set.ok) throw new Error((await set.json().catch(() => ({}))).error || `HTTP ${set.status}`);
    }
    if (signal?.aborted) return null;
    if (beforeNote) await beforeNote(made.id);
    if (signal?.aborted) return null;
    // The first message, with the pictures brought from the start page; each note brought follows as its own.
    const messages = [...(note || refs.length ? [{ text: note, ...(refs.length ? { refs } : {}) }] : []), ...notes.map(text => ({ text }))];
    for (const message of messages) {
        if (signal?.aborted) return null;
        const left = await fetch(`/anomalous/ai_tasks/${encodeURIComponent(made.id)}/message`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message),
        });
        if (!left.ok) throw new Error((await left.json().catch(() => ({}))).error || `HTTP ${left.status}`);
    }
    return { ...made, recent_client: data.recent_client };
}

/**
 * Starts a task (createTask) and, from the same press, puts its card in the desktop window with its sentence copied
 * (deskFirst); where the browser has no such window or gives none, opens it in the co-pilot beside the canvas
 * (canvas hand-off, model/gallery hand-off, home page starter cards, the co-pilot's start). A failure is said in a
 * dialog. Resolves the task once it shows, else undefined.
 */
export async function startTask(owner, title, about, leave = null, switches = {}, note = '', beforeNote = null, brought = {}) {
    const rehearsal = rehearsalSurfaceScope()?.signal;
    let made = null;
    try {
        made = await createTask(title, about, { switches, note, beforeNote, signal: rehearsal, refs: brought.refs || [], notes: brought.notes || [] });
    } catch (error) {
        if (!rehearsal?.aborted) await anomalousAlert(error.message);
        return;
    }
    if (!made || rehearsal?.aborted) return;
    leave?.();
    // The card and the workbench are loaded on demand: importing at top level closes a cycle (tests/load_order.mjs).
    if (!rehearsal && await (await import('./ui_ai_float.js')).deskFirst(made)) return made;
    const { openAiTask } = await import('./ui_ai_workbench.js');
    if (rehearsal?.aborted) return;
    openAiTask(owner, made.id, made.id);
    showWorkbenchToast(t('aiHandReadyGo'));
    return made;
}

/** A model on its page; `where` is {type, path_idx, subfolder} as the browser lists it. */
export function handModelToAi(owner, model, where) {
    const name = model.metadata?.custom_name || model.metadata?.name || model.filename;
    const folder = String(where.subfolder || '').replace(/^\/+|\/+$/g, '');
    const modelId = `${where.type}:${where.path_idx}:${folder ? `${folder}/` : ''}${model.filename}`;
    return handToAi(owner, t('aiHandModelWish', { name }), [{ type: 'model', model_id: modelId, label: name }]);
}

/** The task an AI is on now (the latest one not ended), or null. */
export async function openTask() {
    try {
        const tasks = (await (await fetch('/anomalous/ai_tasks?limit=20')).json()).tasks || [];
        return tasks.find(task => !task.ended) || null;
    } catch (_) {
        return null;
    }
}

/** Hands output pictures `images` ("subfolder/name.png") to `task`'s AI, with the user's words if they want. */
async function sendPictures(owner, task, images, leave) {
    const text = await anomalousPrompt(t('aiPicturesWords'), '', t('aiPicturesSend', { count: images.length }), { multiline: true, rows: 3, maxLength: 1000 });
    if (text === null || text === undefined) return;
    try {
        const response = await fetch(`/anomalous/ai_tasks/${encodeURIComponent(task.id)}/pictures`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images, text: String(text).trim() }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    } catch (error) {
        await anomalousAlert(error.message);
        return;
    }
    showWorkbenchToast(t('aiPicturesSent', { count: images.length, task: taskTitle(task) }));
    leave?.();
}

/** Output pictures to an AI: to the task open now (its AI gets the pictures themselves), or a new task about the first. */
export async function handPicturesToAi(owner, images, leave = null) {
    const task = await openTask();
    if (task) {
        const toTask = await anomalousConfirm(t('aiPicturesWhere', { task: taskTitle(task), count: images.length }), t('aiHand'),
            { okLabel: t('aiPicturesToTask'), noLabel: t('aiPicturesNewTask'), okClass: 'anomalous-btn-primary' });
        if (toTask === null) return;
        if (toTask) return sendPictures(owner, task, images, leave);
    }
    const name = images[0].split('/').pop();
    return handToAi(owner, t('aiHandImageWish', { name }), [{ type: 'image', image: images[0], label: name }], leave);
}

/** An output image in the inspector (item: {filename, subfolder, sourceImage}); `leave` closes the inspector. */
export function handImageToAi(owner, item, leave) {
    const source = item.sourceImage || { type: 'output', filename: item.filename, subfolder: item.subfolder || '' };
    if (source.type && source.type !== 'output') return anomalousAlert(t('aiHandOutputOnly'));
    return handPicturesToAi(owner, [[source.subfolder, source.filename].filter(Boolean).join('/')], leave);
}

/** A saved workflow (its page on the Workflows page). */
export function handWorkflowToAi(owner, name) {
    return handToAi(owner, t('aiHandWorkflowWish', { name }), [{ type: 'workflow', name, label: name }]);
}

/** A combo (its card on the Combos page). */
export function handComboToAi(owner, note) {
    return handToAi(owner, t('aiHandComboWish', { name: note.name }), [{ type: 'combo', name: note.name, label: note.name }]);
}

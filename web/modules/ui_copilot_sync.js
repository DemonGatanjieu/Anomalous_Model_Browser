/**
 * Task sync, live event handling, start/handoff screens, message box and
 * rail rendering for the AI co-pilot (ui_copilot.js).
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { taskState } from './ai_task_view.js';
import { fetchTasks, keptEntries, missingEntries, postTask, readTask } from './ai_task_cache.js';
import { beatOf, turnOf } from './copilot_events.js';
import { messageBox, updateMessageBox } from './ui_ai_message.js';
import { guardNames } from './ui_ai_model_lock.js';
import { sendAnswer } from './ui_ai_panel.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { supportsDesktopPip } from './ui_ai_float_pip.js';
import { frontTab, senseCanvas } from './ai_canvas_sense.js';
import { clearStartDraft, startDraft } from './ai_start_draft.js';
import { canvasCommands, openStartForm, rememberStart, startTaskOf, thingRefs } from './ai_start_scenes.js';
import { openToolbox } from './ui_ai_toolbox.js';
import { openMarker } from './ui_ai_marker.js';
import { undoChanges } from './ui_ai_chain.js';
import { drawBeat } from './ui_copilot_beat.js';
import { drawHome } from './ui_copilot_home.js';
import { drawHandoff } from './ui_copilot_handoff.js';
import { handedOf } from './ui_ai_app.js';
import { aiCame } from './first_steps.js';
import { drawTaskRail, dropTaskRail } from './ui_copilot_rail.js';
import { anomalousAlert } from './ui_dialog.js';
import { el } from './ui_dom.js';

const READ_MS = 300;
const BEAT_MS = 1000;
const ALL_TASKS = 300; // the AI page lists every task the server keeps (api/ai_tasks.py MAX_TASKS)
const SOME_TASKS = 100;

/** Creates the sync, start-screen, handoff, message-box and rail controller for one co-pilot instance. */
export function createCopilotSync({ state, owner, isOpen, draw, openCopilot, openPage, toDesktop, drawTaskStream }) {
    const connected = () => state.tasks.some(item => item.client) || aiCame(); // an AI app called AMB before

    function drawBeatBar() {
        drawBeat(state.parts.beat, state.task, () => void refresh());
    }

    function stopBeat() {
        clearTimeout(state.beatTimer);
    }

    function scheduleBeat() {
        clearTimeout(state.beatTimer);
        if (!isOpen() || !state.task) return;
        const beat = beatOf(state.task);
        if (!beat.busy && beat.kind !== 'waiting') return;
        state.beatTimer = setTimeout(() => {
            drawBeatBar();
            scheduleBeat();
        }, BEAT_MS);
    }

    async function refresh(soon = false) {
        const id = state.taskId;
        try {
            const listed = fetchTasks(state.inPage ? ALL_TASKS : SOME_TASKS).then((tasks) => { state.tasksRead = true; return tasks; }, () => { state.tasksRead ||= 'failed'; return state.tasks; });
            const [tasks, task] = await Promise.all([listed, id ? readTask(id) : null]);
            state.tasks = tasks;
            if (id !== state.taskId) return;
            state.task = task;
            if (task) {
                state.entries = keptEntries(task, state.entries);
                const more = await missingEntries(task, state.entries).catch(() => null);
                if (more && id === state.taskId) state.entries = more;
            }
        } catch (error) {
            console.warn('[AMB] The co-pilot could not read the task.', error);
        }
        if (id === state.taskId) state.reading = false;
        if (isOpen()) draw();
        if (soon) scheduleBeat();
    }

    function heard(event) {
        const detail = event?.detail || {};
        if (!isOpen() || !detail.id) return;
        if (detail.progress) {
            const step = detail.id === state.taskId && (state.task?.steps || []).find(item => item.id === detail.progress.step);
            if (step) {
                step.progress = detail.progress;
                drawBeatBar();
                if (!state.shelf) drawTaskStream();
            }
            return;
        }
        clearTimeout(state.readTimer);
        state.readTimer = setTimeout(() => void refresh(true), READ_MS);
    }

    function watchEvents() {
        api.addEventListener('anomalous.ai_task', heard);
    }

    /** Under the conversation while no AI has taken the task: the sentence to give it (ui_copilot_handoff.js). */
    function drawTail() {
        const box = state.parts.tail;
        const task = state.task;
        const waiting = task && beatOf(task).kind === 'waiting';
        box.hidden = !waiting;
        if (!waiting) return box.replaceChildren();
        const key = `${task.id} ${connected()} ${handedOf(task.id).app}`;
        if (box.dataset.task === key) return;
        box.dataset.task = key;
        drawHandoff(box, task, { connected: connected(), toDesk: supportsDesktopPip() ? () => void toDesktop() : null });
    }

    function messageFor(task) {
        if (state.messages.has(task.id)) return state.messages.get(task.id);
        const box = messageBox(async (text, refs) => {
            const turn = turnOf(state.task);
            const answersTurn = state.answering && turn?.type === 'ask' && text.trim() && !(refs || []).length;
            if (answersTurn) await sendAnswer(task.id, { step: turn.step.id, block: turn.block.id, text });
            else await postTask(task.id, { text, refs }, 'message');
            await refresh(true);
            state.parts.body.scrollTo({ top: state.parts.body.scrollHeight, behavior: 'smooth' });
        }, {
            task: () => state.task, commands: () => canvasCommands(senseCanvas(), Boolean(state.task?.private)), changed: () => void refresh(),
            openMaterials: kind => openToolbox(state.task, () => void refresh(), { kind, messageBox: box, owner: owner(), messageBoxOf: () => box }),
            mark: (image, sent) => openMarker(image, task.id, () => { sent(); void refresh(); }, { secret: Boolean(state.task?.private) }),
        });
        state.messages.set(task.id, box);
        return box;
    }

    function renderMessage(task, current) {
        const { message, ended, foot } = state.parts;
        const box = messageFor(task);
        if (box.parentElement !== message) message.replaceChildren(box);
        const field = box.querySelector('textarea');
        // The line under the box says when the AI reads it, or that an ended task's AI will not come back.
        const status = taskState(state.tasks.find(item => item.id === task.id) || { steps: (task.steps || []).length, ended: task.ended });
        updateMessageBox(box, Boolean(task.ended), status);
        if (box.note) box.note.hidden = !(task.ended || status === 'waiting'); // while the AI works, the beat says it already
        if (field) field.placeholder = state.answering && current?.block?.type === 'input' ? t('copilotAnswerHere') : t('copilotMessagePlaceholder');
        // An ended task: one quiet line, the room left to read; the box comes on "Leave a message anyway" or with a draft in it.
        const quiet = Boolean(task.ended) && state.writeTo !== task.id && !field?.value.trim();
        message.hidden = quiet;
        ended.hidden = !quiet;
        ended.firstChild.textContent = t('copilotEndedSay');
        ended.lastChild.textContent = t('copilotEndedWrite');
        foot.hidden = false;
    }

    /** Starts a task from the start's words, the way to start picked for them (`start`) and what they bring (ai_start_scenes.js), and opens it here. */
    async function startHere(text, { start = '', notes = [], ...how } = {}) {
        const { startTask } = await import('./ui_ai_handoff.js');
        if (!await startTask(owner(), { ...startTaskOf(start, text, { ...how, tab: frontTab() }), notes })) return;
        rememberStart(start);
        clearStartDraft();
    }

    /** Sends what the box holds to `task`, the one an AI is on now, instead of starting another, and opens it here. */
    async function giveTo(task, text, { refs, notes, things }) {
        try {
            const words = await guardNames(`${text}${things.map(thing => thing.say || '').join('')}`, task);
            if (words === null) return; // back to the box to change the words
            await postTask(task.id, { text: words, refs: [...thingRefs(things), ...refs] }, 'message');
            for (const note of notes) await postTask(task.id, { text: note }, 'message');
        } catch (error) {
            await anomalousAlert(error.message);
            return;
        }
        clearStartDraft();
        void openCopilot(task.id);
    }

    /** The start: drawn once, then told what changed (a task's news never redraws the box being typed in). */
    function drawStart() {
        const known = { tasks: state.tasks, read: state.tasksRead, connected: connected() };
        if (state.home) return state.home.update(known);
        const { lens, given, stream, tail, turn, foot, guide } = state.parts;
        for (const part of [lens, given, stream]) part.replaceChildren();
        stream.hidden = false;
        for (const part of [tail, turn, foot, guide]) part.hidden = true;
        if (state.taskId && state.reading) return; // a task on its way, not the start
        const holder = el('div', 'anomalous-copilot-home-holder');
        stream.append(holder);
        state.home = drawHome(holder, {
            ...known, owner: owner(), draft: startDraft,
            start: (text, options) => startHere(text, options), open: id => openCopilot(id), allTasks: openPage, connect: () => openConnectGuide(),
            form: id => void openStartForm(owner(), id), toTask: giveTo,
        });
    }

    function dropStart() {
        state.home?.dispose();
        state.home = null;
    }

    async function undoSteps(steps) {
        if (await undoChanges(steps, state.entries, t('copilotUndo'), 'copilotUndoConfirm')) void refresh();
    }

    /** On the page, the tasks at its left (drawn only then, with room for them). */
    function drawRail(on, taskList) {
        if (on) drawTaskRail(state.parts.rail, taskList);
        else if (state.parts.rail.firstChild) dropTaskRail(state.parts.rail);
    }

    return {
        connected, drawBeatBar, stopBeat, refresh, watchEvents,
        drawTail, renderMessage, drawStart, dropStart, undoSteps, drawRail,
    };
}

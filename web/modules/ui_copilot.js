/**
 * The AI co-pilot: working with an AI happens beside the canvas, never over it. A column docked at the
 * canvas's right edge (in the canvas's own panel, like the canvas card), the canvas left free to watch
 * and use; in a narrow window it takes the width and "Canvas" folds it into the canvas card
 * (ui_ai_float.js), which is the same thing small. From the top:
 * - the head: the task's name (pressed: the other tasks, a new one, every task), its pictures at one look
 *   ("Results", ui_copilot_shelf.js), the privacy button (on / off, the AI view, the fine settings;
 *   ui_copilot_lens.js), wide (a roomy view over most of the canvas to read a long task, and back to the
 *   edge), the desktop window (the canvas card over every app, ui_ai_float_pip.js), "Canvas" (fold), close;
 * - the beat: one line always saying what the AI is doing now, for how long, and Pause or Stop;
 * - the conversation (ui_copilot_stream.js, from copilot_events.js), nodes the AI adds glowing on the
 *   canvas as they come (ui_copilot_glow.js);
 * - "your turn" (ui_copilot_turn.js) over the message box (ui_ai_message.js), which answers a question to write;
 *   for a task that ended, one quiet line instead, the box behind "Leave a message anyway".
 * With no task open, the start (ui_copilot_home.js). AMB's window keeps every task as a grid
 * (ui_ai_archive.js); opening one there brings it here. The page's "anomalous.ai_task" event keeps it current.
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { fetchTasks, keptEntries, keptTask, missingEntries, postTask, readTask } from './ai_task_cache.js';
import { beatOf, pictureCount, taskEvents, turnOf } from './copilot_events.js';
import { icon } from './ui_ai_icons.js';
import { messageBox, updateMessageBox } from './ui_ai_message.js';
import { notifyLine } from './ui_ai_notify.js';
import { sendAnswer } from './ui_ai_panel.js';
import { openPictures } from './ui_ai_images.js';
import { canHalt, haltTask } from './ui_ai_halt.js';
import { openConnectGuide, sentenceForAi } from './ui_ai_connect.js';
import { floatAiTask, popOutAiCard, setAiFloatCopilotOpen } from './ui_ai_float.js';
import { supportsDesktopPip } from './ui_ai_float_pip.js';
import { frontTab } from './ui_ai_canvas_hand.js';
import { openToolbox } from './ui_ai_toolbox.js';
import { openMarker } from './ui_ai_marker.js';
import { undoChanges } from './ui_ai_chain.js';
import { menuActions } from './ui_ai_task_menu.js';
import { drawStream, givenLine } from './ui_copilot_stream.js';
import { drawBeat } from './ui_copilot_beat.js';
import { drawTurn } from './ui_copilot_turn.js';
import { drawHome } from './ui_copilot_home.js';
import { drawShelf } from './ui_copilot_shelf.js';
import { drawPrivacyButton, lensBar, makeLens, openPrivacyMenu } from './ui_copilot_lens.js';
import { glowNodes, showNodes } from './ui_copilot_glow.js';
import { aiTourOnce } from './ui_ai_tour.js';

const NARROW_PX = 720; // a canvas this narrow: the co-pilot takes its width
const READ_MS = 300;
const BEAT_MS = 1000;
const SWITCH_COUNT = 10;

const state = {
    getBrowser: null, root: null, parts: null, taskId: null, task: null, tasks: [], entries: new Map(),
    lens: false, shelf: false, picked: new Map(), messages: new Map(), seenWork: new Map(), readTimer: 0, beatTimer: 0, answering: false,
};

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function tool(name, label, onClick, className = '', words = false) {
    const node = el('button', `anomalous-copilot-tool ${className}`.trim());
    node.type = 'button';
    node.append(icon(name, 16));
    if (words) node.append(el('span', 'anomalous-copilot-tool-words', label)); // said in words in the wide view
    node.title = label;
    node.setAttribute('aria-label', label);
    node.onclick = onClick;
    return node;
}

const owner = () => state.getBrowser?.() || null;
const isOpen = () => Boolean(state.root?.isConnected && !state.root.hidden);
const covered = () => (state.root && !state.root.classList.contains('is-full') ? state.root.getBoundingClientRect().width : 0);

function build() {
    const root = el('aside', 'anomalous-copilot');
    root.id = 'anomalous-copilot'; // an anomalous- id: Ctrl+Enter typed here is not ComfyUI's run (ui_key_guard.js)
    root.setAttribute('aria-label', t('copilotLabel'));
    // A key pressed in here is the co-pilot's, never the canvas's (with a button focused, Delete would remove the
    // selected node, Ctrl+A select them all, Ctrl+Z undo the canvas). Saving (Ctrl+S) and the F keys still go through.
    root.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            if (!state.parts.menu.hidden) state.parts.menu.hidden = true;
            else if (state.shelf) closeShelf();
        }
        const save = (event.ctrlKey || event.metaKey) && ['s', 'S'].includes(event.key);
        if (!save && !/^F\d{1,2}$/.test(event.key)) event.stopPropagation();
    });
    const head = el('header', 'anomalous-copilot-head');
    const switcher = el('button', 'anomalous-copilot-switch');
    switcher.type = 'button';
    switcher.onclick = () => toggleSwitcher();
    const tools = el('div', 'anomalous-copilot-head-tools');
    const shelf = el('button', 'anomalous-copilot-shelf-button');
    shelf.type = 'button';
    shelf.onclick = () => (state.shelf ? closeShelf() : openShelf());
    const lock = el('button', 'anomalous-copilot-privacy');
    lock.type = 'button';
    lock.onclick = () => state.task && openPrivacyMenu(lock, state.task, { lensOn: state.lens, setLens, changed: () => void refresh() });
    const canvas = el('button', 'anomalous-copilot-canvas-button');
    canvas.type = 'button';
    canvas.append(icon('nodes', 15), el('span', 'anomalous-copilot-canvas-label', t('copilotSeeCanvas')));
    canvas.title = t('copilotSeeCanvas');
    canvas.setAttribute('aria-label', t('copilotSeeCanvas'));
    canvas.onclick = () => fold();
    const wide = tool('expand', t('copilotWiden'), () => setWide(!state.wide), 'is-wide', true);
    const desk = tool('popout', t('copilotDesktop'), () => void toDesktop(), 'is-desktop', true);
    tools.append(shelf, lock, wide, desk, canvas, tool('close', t('close'), () => closeCopilot()));
    head.append(switcher, tools);
    const menu = el('div', 'anomalous-copilot-menu');
    menu.hidden = true;
    const beat = el('div', 'anomalous-copilot-beat');
    const body = el('div', 'anomalous-copilot-body');
    // Read at the foot, the conversation stays at its foot as it grows; read higher up, it stays put.
    body.addEventListener('scroll', () => { state.stick = body.scrollHeight - body.scrollTop - body.clientHeight < 80; }, { passive: true });
    const lens = el('div', 'anomalous-copilot-lens-holder');
    const given = el('div', 'anomalous-copilot-given-holder');
    const stream = el('div', 'anomalous-copilot-stream');
    stream.setAttribute('role', 'log');
    const tail = el('div', 'anomalous-copilot-tail');
    body.append(lens, given, stream, tail);
    const foot = el('div', 'anomalous-copilot-foot');
    const turn = el('div', 'anomalous-copilot-turn');
    turn.hidden = true;
    const message = el('div', 'anomalous-copilot-message');
    const ended = el('div', 'anomalous-copilot-ended');
    const write = el('button', 'anomalous-copilot-chip');
    write.type = 'button';
    write.onclick = () => {
        state.writeTo = state.taskId;
        draw();
        message.querySelector('textarea')?.focus();
    };
    ended.append(el('span', 'anomalous-copilot-ended-say'), write);
    foot.append(turn, ended, message);
    root.append(head, menu, beat, body, foot);
    state.parts = { head, switcher, shelf, lock, wide, desk, menu, beat, body, lens, given, stream, tail, foot, turn, ended, message };
    return root;
}

function mount() {
    if (!state.root) state.root = build();
    const home = document.querySelector('.graph-canvas-panel') || document.body;
    if (state.root.parentElement !== home) home.append(state.root);
    state.root.hidden = false;
    fit();
}

/** Docked at the canvas's right, or across it when the canvas is narrow. */
function fit() {
    const home = state.root?.parentElement;
    if (!home) return;
    const width = home.getBoundingClientRect().width || window.innerWidth;
    state.root.classList.toggle('is-full', width < NARROW_PX);
}

// --- what is shown ---------------------------------------------------------------------------

/** The roomy view over most of the canvas, to read a long task and its pictures; again, back to the edge. */
function setWide(on) {
    state.wide = Boolean(on);
    state.root?.classList.toggle('is-wide', state.wide);
    drawHead();
    if (state.stick) requestAnimationFrame(() => state.parts.body.scrollTo({ top: state.parts.body.scrollHeight }));
}

/** The task's card in a desktop window over every app (Chrome / Edge): the co-pilot folds into it first and comes
 * back when that window closes (unless open on something else by then); with no window given, it stays. */
async function toDesktop() {
    const id = state.taskId;
    if (!state.task) return;
    fold();
    const opened = await popOutAiCard({ onBack: () => { if (!isOpen()) void openCopilot(id); } });
    if (!opened) void openCopilot(id);
}

function setLens(on) {
    state.lens = Boolean(on) && Boolean(state.task);
    draw();
}

function openShelf() {
    if (!state.task) return;
    state.shelf = true;
    draw();
}

function closeShelf() {
    state.shelf = false;
    draw();
}

function picked(stepId, blockId) {
    const key = `${stepId}:${blockId}`;
    if (!state.picked.has(key)) state.picked.set(key, new Set());
    return state.picked.get(key);
}

function pick(step, block, id) {
    const set = picked(step.id, block.id);
    if (block.multiple) {
        if (set.has(id)) set.delete(id);
        else set.add(id);
    } else {
        const was = set.has(id);
        set.clear();
        if (!was) set.add(id);
    }
    draw();
}

const viewPictures = (images, image) => openPictures(owner(), images, image);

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
        task: () => state.task, commands: () => [], changed: () => void refresh(),
        openMaterials: kind => openToolbox(state.task, () => void refresh(), { kind, messageBox: box, owner: owner(), messageBoxOf: () => box }),
        mark: (image, sent) => openMarker(image, task.id, () => { sent(); void refresh(); }, { secret: Boolean(state.task?.private) }),
    });
    state.messages.set(task.id, box);
    return box;
}

/** "2 waiting" on the switcher; in a narrow co-pilot only the number. */
function badge(count) {
    const node = el('span', 'anomalous-copilot-switch-badge', String(count));
    node.append(el('span', 'anomalous-copilot-switch-badge-word', t('copilotOthersWaitWord')));
    return node;
}

function drawHead() {
    const { switcher, shelf, lock } = state.parts;
    const task = state.task;
    // Other tasks waiting on the user show on the switcher itself: going over to them is one press away.
    const others = state.tasks.filter(item => item.asks > 0 && item.id !== state.taskId).length;
    switcher.replaceChildren(el('span', 'anomalous-copilot-switch-name', task ? taskTitle(task) : t('copilotNewTask')),
        ...(others ? [badge(others)] : []), icon('chevronDown', 14));
    switcher.title = others ? t('copilotOthersWaitTitle', { count: others }) : t('copilotSwitchTitle');
    const count = task ? pictureCount(task) : 0;
    shelf.hidden = !task;
    shelf.classList.toggle('is-on', state.shelf);
    shelf.replaceChildren(icon('image', 15), el('span', 'anomalous-copilot-shelf-label', t('copilotResults')), ...(count ? [el('span', 'anomalous-copilot-shelf-count', String(count))] : []));
    shelf.title = t('copilotShelfOpen');
    drawPrivacyButton(lock, task, state.lens);
    const { wide, desk } = state.parts;
    wide.hidden = state.root.classList.contains('is-full'); // a narrow canvas: the co-pilot has its width already
    wide.classList.toggle('is-on', Boolean(state.wide));
    const wideLabel = t(state.wide ? 'copilotDock' : 'copilotWiden');
    wide.replaceChildren(icon(state.wide ? 'sidebar' : 'expand', 16), el('span', 'anomalous-copilot-tool-words', wideLabel));
    wide.title = wideLabel;
    wide.setAttribute('aria-label', wideLabel);
    wide.setAttribute('aria-pressed', String(Boolean(state.wide)));
    desk.hidden = !task || !supportsDesktopPip();
}

/** Under the conversation while no AI has taken the task: the sentence to give it, and how to connect one. */
function drawTail() {
    const box = state.parts.tail;
    const task = state.task;
    const waiting = task && beatOf(task).kind === 'waiting';
    box.hidden = !waiting;
    if (!waiting) return box.replaceChildren();
    if (box.dataset.task === task.id) return;
    box.dataset.task = task.id;
    const connected = state.tasks.some(item => item.client);
    const sentence = connected ? t('aiHandSentence', { task: taskTitle(task) }) : sentenceForAi(taskTitle(task));
    const card = el('div', 'anomalous-copilot-handoff');
    card.append(el('div', 'anomalous-copilot-handoff-title', t('copilotNobodyYet')), el('div', 'anomalous-copilot-handoff-say', t('copilotPasteThis')));
    const line = el('div', 'anomalous-copilot-handoff-line');
    const copy = el('button', 'anomalous-copilot-chip is-strong', t('copilotCopy'));
    copy.type = 'button';
    copy.onclick = async () => {
        try {
            await navigator.clipboard.writeText(sentence);
            copy.textContent = t('copilotCopied');
        } catch (_) {
            copy.textContent = t('copilotCopyFailed');
        }
    };
    line.append(el('span', 'anomalous-copilot-handoff-sentence', sentence), copy);
    card.append(line);
    if (!connected) {
        const connect = el('button', 'anomalous-copilot-link', t('copilotConnectSteps'));
        connect.type = 'button';
        connect.onclick = () => openConnectGuide();
        card.append(connect);
    }
    const notify = notifyLine(); // a desktop notice when the AI wants the user, while they are elsewhere
    if (notify) card.append(notify);
    box.replaceChildren(card);
}

function streamCtx(task) {
    return {
        taskId: task.id, task, entries: state.entries, owner: owner(), lens: state.lens ? makeLens(task) : null, picked, pick,
        undo: async (steps) => { if (await undoChanges(steps, state.entries, t('copilotUndo'), 'copilotUndoConfirm')) void refresh(); },
        openPictures: viewPictures, showNodes: ids => showNodes(ids, covered()), changed: () => void refresh(),
        panelCtx: { taskId: task.id, owner: owner(), openPicture: () => {}, openModel: () => {}, locateNode: id => showNodes([id], covered()),
            stepOf: id => (task.steps || []).find(step => step.id === id) || null, changed: () => void refresh(), sealed: task.sealed || {} },
    };
}

function drawTask() {
    const task = state.task;
    const { body, lens, stream, turn, message } = state.parts;
    if (state.shelf) {
        lens.replaceChildren();
        stream.hidden = true;
        state.parts.tail.hidden = true;
        let shelf = body.querySelector('.anomalous-copilot-shelf-holder');
        if (!shelf) {
            shelf = el('div', 'anomalous-copilot-shelf-holder');
            body.append(shelf);
        }
        drawShelf(shelf, task, { openPictures: viewPictures, back: closeShelf, lens: state.lens ? makeLens(task) : null });
        body.scrollTop = 0;
    } else {
        body.querySelector('.anomalous-copilot-shelf-holder')?.remove();
        stream.hidden = false;
        lens.replaceChildren(...(state.lens ? [lensBar(task, { changed: () => void refresh(), leave: () => setLens(false) })] : []));
        const events = taskEvents(task, state.entries);
        const ctx = streamCtx(task);
        const given = givenLine(task, ctx);
        if (state.parts.given.firstChild?.dataset.sign !== given?.dataset.sign) state.parts.given.replaceChildren(...(given ? [given] : []));
        drawStream(stream, events, ctx);
        glowNew(events);
        drawTail();
        if (state.stick || state.toFoot) {
            body.scrollTop = body.scrollHeight;
            requestAnimationFrame(() => { body.scrollTop = body.scrollHeight; }); // once the foot under it has its height
        }
        state.toFoot = false;
    }
    const current = turnOf(task);
    state.answering = drawTurn(turn, current, {
        taskId: task.id, picked, changed: () => void refresh(true),
        answered: (done) => {
            state.picked.delete(`${done.step.id}:${done.block?.id}`);
            state.toFoot = true; // the answer just given, in view
            void refresh(true);
        },
        scrollTo: key => stream.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    });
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
    const { ended } = state.parts;
    message.hidden = quiet;
    ended.hidden = !quiet;
    ended.firstChild.textContent = t('copilotEndedSay');
    ended.lastChild.textContent = t('copilotEndedWrite');
    state.parts.foot.hidden = false;
    aiTourOnce(state.root); // a newcomer's tour, once
}

/** Nodes of work done since the task was opened here glow on the canvas once (not the old work its details arrive for). */
function glowNew(events) {
    const seen = state.seenWork.get(state.taskId);
    const now = new Map(events.filter(event => event.type === 'work').map(event => [event.key, event.nodes.length]));
    if (seen) {
        const fresh = [...now].filter(([key, count]) => count > (seen.get(key) || 0)).map(([key]) => events.find(event => event.key === key))
            .filter(event => (event.steps.at(-1)?.at || 0) >= state.openedAt - 2);
        const ids = fresh.flatMap(event => event.nodes);
        if (ids.length) glowNodes(ids);
    }
    state.seenWork.set(state.taskId, now);
}

function draw() {
    if (!state.root) return;
    drawHead();
    drawBeat(state.parts.beat, state.task, () => void refresh());
    state.parts.menu.hidden = true;
    if (!state.task) {
        state.parts.lens.replaceChildren();
        state.parts.given.replaceChildren();
        state.parts.stream.replaceChildren();
        state.parts.stream.hidden = false;
        state.parts.tail.hidden = true;
        state.parts.turn.hidden = true;
        state.parts.foot.hidden = true;
        const home = el('div', 'anomalous-copilot-home-holder');
        state.parts.stream.append(home);
        drawHome(home, {
            tasks: state.tasks, connected: state.tasks.some(item => item.client), canvasName: frontTab().name,
            start: (text, options) => startHere(text, options), open: id => openCopilot(id), allTasks: () => openArchive(), connect: () => openConnectGuide(),
        });
        return;
    }
    drawTask();
}

// --- the switcher --------------------------------------------------------------------------------

function toggleSwitcher() {
    const { menu } = state.parts;
    if (!menu.hidden) {
        menu.hidden = true;
        return;
    }
    const rows = [];
    if (state.task) {
        const actions = menuActions(state.task, { tasks: state.tasks, post: postTask, refresh: () => refresh(), removed: () => openCopilot(null), followUp: null });
        const here = el('div', 'anomalous-copilot-menu-here');
        const halt = canHalt(state.task) ? [['aiHalt', () => haltTask(state.task, state.entries, () => void refresh())]] : [];
        for (const [key, run] of [['aiRename', actions.rename], ...halt, ['aiRemove', actions.remove]]) {
            const act = el('button', 'anomalous-copilot-menu-act', t(key));
            act.type = 'button';
            act.onclick = () => {
                menu.hidden = true;
                void run();
            };
            here.append(act);
        }
        rows.push(here);
    }
    const fresh = el('button', 'anomalous-copilot-menu-row is-new');
    fresh.type = 'button';
    fresh.append(icon('plus', 15), el('span', '', t('copilotNewTask')));
    fresh.onclick = () => openCopilot(null);
    rows.push(fresh);
    // Those waiting on the user first, under their own heading, then the newest of the rest.
    const waiting = state.tasks.filter(item => item.asks > 0);
    const rest = state.tasks.filter(item => !(item.asks > 0)).slice(0, Math.max(3, SWITCH_COUNT - waiting.length));
    for (const [group, list] of [['copilotMenuWaiting', waiting], ['copilotMenuRecent', rest]]) {
        if (!list.length) continue;
        rows.push(el('div', 'anomalous-copilot-menu-label', t(group)));
        rows.push(...list.map(switchRow));
    }
    const all = el('button', 'anomalous-copilot-menu-row is-all');
    all.type = 'button';
    all.append(el('span', '', t('copilotAllTasks')), icon('arrowRight', 14));
    all.onclick = () => openArchive();
    rows.push(all);
    menu.replaceChildren(...rows);
    menu.hidden = false;
}

/** One task in the switcher: its dot, name and where it stands. */
function switchRow(summary) {
    {
        const status = taskState(summary);
        const row = el('button', `anomalous-copilot-menu-row is-${summary.asks > 0 ? 'asks' : status}${summary.id === state.taskId ? ' is-current' : ''}`);
        row.type = 'button';
        row.append(el('span', 'anomalous-copilot-home-task-dot'), el('span', 'anomalous-copilot-menu-name', taskTitle(summary)),
            el('span', 'anomalous-copilot-menu-state', summary.asks > 0 ? t('aiCountAsks', { count: summary.asks }) : t(`aiState_${status}`)));
        row.onclick = () => openCopilot(summary.id);
        return row;
    }
}

// --- reading -----------------------------------------------------------------------------------

async function refresh(soon = false) {
    const id = state.taskId;
    try {
        const [tasks, task] = await Promise.all([fetchTasks(100).catch(() => state.tasks), id ? readTask(id) : null]);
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
    if (isOpen()) draw();
    if (soon) scheduleBeat();
}

function scheduleBeat() {
    clearTimeout(state.beatTimer);
    if (!isOpen() || !state.task) return;
    const beat = beatOf(state.task);
    if (!beat.busy && beat.kind !== 'waiting') return;
    state.beatTimer = setTimeout(() => {
        drawBeat(state.parts.beat, state.task, () => void refresh());
        scheduleBeat();
    }, BEAT_MS);
}

function heard(event) {
    const detail = event?.detail || {};
    if (!isOpen() || !detail.id) return;
    if (detail.progress) {
        const step = detail.id === state.taskId && (state.task?.steps || []).find(item => item.id === detail.progress.step);
        if (step) {
            step.progress = detail.progress;
            drawBeat(state.parts.beat, state.task, () => void refresh());
            if (!state.shelf) drawStream(state.parts.stream, taskEvents(state.task, state.entries), streamCtx(state.task));
        }
        return;
    }
    clearTimeout(state.readTimer);
    state.readTimer = setTimeout(() => void refresh(true), READ_MS);
}

// --- opening and closing --------------------------------------------------------------------------

/** Opens the co-pilot on task `id` (null: the start). AMB's window, if open, gives the canvas back. */
export async function openCopilot(id = null) {
    owner()?.close?.();
    mount();
    setAiFloatCopilotOpen(true);
    if (id !== state.taskId) {
        state.lens = false;
        state.shelf = false;
        state.writeTo = null; // an ended task's message box: behind its one line again
        state.seenWork.delete(id);
        state.parts.stream.replaceChildren();
        state.parts.given.replaceChildren();
        delete state.parts.tail.dataset.task;
    }
    state.taskId = id;
    state.openedAt = Date.now() / 1000;
    state.stick = true;
    state.task = id ? keptTask(id) : null;
    draw();
    await refresh(true);
}

/**
 * Starts a task from the start's words, on the canvas open now, and opens it here. `secret`: private from the
 * first word: privacy is on before anything is said, the words go as its first message (parts marked to hide
 * sealed there) and the task's name is a plain "Private task", not the words.
 */
async function startHere(text, { secret = false } = {}) {
    const { startTask } = await import('./ui_ai_handoff.js');
    const tab = frontTab();
    const about = tab.path ? [{ type: 'canvas', tab: tab.path, label: tab.name }] : [];
    if (secret) await startTask(owner(), t('copilotPrivateTaskTitle'), about, null, { privacy: true, canvas: 'current' }, text);
    else await startTask(owner(), text, about, null, { canvas: 'current' });
}

/** Every task, as a grid in AMB's window (ui_ai_archive.js). */
function openArchive() {
    closeCopilot();
    const browser = owner();
    browser?.show?.({ page: 'ai' });
}

/** Folds into the canvas card for the task (the same beat, small); with no task, closes. */
function fold() {
    const task = state.task;
    closeCopilot(false);
    if (task) floatAiTask(task, null);
    setAiFloatCopilotOpen(false);
}

export function closeCopilot(cardBack = true) {
    clearTimeout(state.beatTimer);
    if (state.root) state.root.hidden = true;
    if (cardBack) setAiFloatCopilotOpen(false);
}

/** Once, from browser_entry.js: `getBrowser()` gives AMB's window. */
export function watchCopilot(getBrowser) {
    state.getBrowser = getBrowser;
    api.addEventListener('anomalous.ai_task', heard);
    window.addEventListener('resize', () => { if (isOpen()) fit(); });
    window.addEventListener('anomalous-language-change', () => {
        state.parts?.tail && delete state.parts.tail.dataset.task;
        if (isOpen()) draw();
    });
    document.addEventListener('pointerdown', (event) => {
        const menu = state.parts?.menu;
        if (menu && !menu.hidden && !event.target.closest?.('.anomalous-copilot-menu, .anomalous-copilot-switch')) menu.hidden = true;
    });
}

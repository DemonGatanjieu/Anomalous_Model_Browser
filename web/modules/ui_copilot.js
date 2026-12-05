/**
 * The AI co-pilot: working with an AI happens beside the canvas, never over it. A column docked at the
 * canvas's right edge (in the canvas's own panel, like the canvas card), the canvas left free to watch
 * and use; in a narrow window it takes the width and "Canvas" folds it into the canvas card
 * (ui_ai_float.js), which is the same thing small. From the top:
 * - the head: the task's name (pressed: rename, stop, remove, and docked the other tasks, a new one, every task:
 *   ui_copilot_tasks.js, which in the wide view is a rail at the left instead), its pictures at one look
 *   (the window's buttons in the order every AI window keeps: the desktop window, smaller, bigger, close)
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
import { floatAiTask, popOutAiCard, setAiFloatCopilotOpen, startAiFloat } from './ui_ai_float.js';
import { canvasTask } from './ui_ai_float_start.js';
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
import { drawTaskRail, taskListRows } from './ui_copilot_tasks.js';

const NARROW_PX = 720; // a canvas this narrow: the co-pilot takes its width
const READ_MS = 300;
const BEAT_MS = 1000;

const state = {
    getBrowser: null, root: null, parts: null, taskId: null, task: null, tasks: [], entries: new Map(),
    homeDraft: '', lens: false, shelf: false, picked: new Map(), messages: new Map(), seenWork: new Map(), readTimer: 0, beatTimer: 0, answering: false,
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
    // The window's buttons, in the order the canvas card keeps too: desktop window, smaller, bigger, close.
    const canvas = tool('shrink', t('copilotSeeCanvas'), () => fold(), 'is-fold', true); // smaller: the canvas card
    const wide = tool('expand', t('copilotWiden'), () => setWide(!state.wide), 'is-wide', true); // bigger; wide: smaller
    const desk = tool('popout', t('copilotDesktop'), () => void toDesktop(), 'is-desktop', true);
    const split = el('span', 'anomalous-copilot-head-split'); // the wide view: the task's tools | the window's
    tools.append(shelf, lock, split, desk, canvas, wide, tool('close', t('close'), () => closeCopilot()));
    head.append(switcher, tools);
    const rail = el('nav', 'anomalous-copilot-rail');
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
    root.append(rail, head, menu, beat, body, foot);
    state.parts = { rail, head, switcher, shelf, lock, split, canvas, wide, desk, menu, beat, body, lens, given, stream, tail, foot, turn, ended, message };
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
    const full = width < NARROW_PX;
    if (state.root.classList.contains('is-full') === full) return;
    state.root.classList.toggle('is-full', full);
    if (state.parts && !state.root.hidden) { drawHead(); drawRail(); } // the head's buttons and the rail follow at once
}

// --- what is shown ---------------------------------------------------------------------------

/** The roomy view over most of the canvas, to read a long task and its pictures, the tasks at its left; again, back to the edge. */
function setWide(on) {
    state.wide = Boolean(on);
    state.root?.classList.toggle('is-wide', state.wide);
    state.parts.menu.hidden = true;
    drawHead();
    drawRail();
    if (state.stick) requestAnimationFrame(() => state.parts.body.scrollTo({ top: state.parts.body.scrollHeight }));
}

/** The task's card, or with no task the start made small, in a desktop window over every app (Chrome / Edge): the
 * co-pilot folds into it first and comes back on the card's task when that window closes (unless open on something
 * else by then); with no window given, it stays. */
async function toDesktop() {
    const id = state.task ? state.taskId : null;
    const draft = state.homeDraft;
    fold();
    const opened = await popOutAiCard({ onBack: (now) => { if (!isOpen()) void openCopilot(now); } });
    if (!opened) void openCopilot(id, { draft });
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
        ...(others ? [badge(others)] : []), ...(inWide() && !task ? [] : [icon('chevronDown', 14)])); // wide, no task: nothing to pick here
    switcher.title = others ? t('copilotOthersWaitTitle', { count: others }) : t('copilotSwitchTitle');
    const count = task ? pictureCount(task) : 0;
    shelf.hidden = !task;
    shelf.classList.toggle('is-on', state.shelf);
    shelf.replaceChildren(icon('image', 15), el('span', 'anomalous-copilot-shelf-label', t('copilotResults')), ...(count ? [el('span', 'anomalous-copilot-shelf-count', String(count))] : []));
    shelf.title = t('copilotShelfOpen');
    drawPrivacyButton(lock, task, state.lens);
    const { wide, desk } = state.parts;
    wide.hidden = state.root.classList.contains('is-full'); // a narrow canvas: the co-pilot has its width already
    state.parts.split.hidden = !task; // no task's tools to set apart
    desk.lastChild.textContent = t('copilotDesktop');
    desk.title = t('copilotDesktopTip');
    desk.setAttribute('aria-label', desk.title);
    state.parts.rail.setAttribute('aria-label', t('copilotRailLabel'));
    const wideLabel = t(state.wide ? 'copilotDock' : 'copilotWiden');
    wide.replaceChildren(icon(state.wide ? 'shrink' : 'expand', 16), el('span', 'anomalous-copilot-tool-words', wideLabel));
    wide.title = t(state.wide ? 'copilotDockTip' : 'copilotWidenTip'); // says where it goes: smaller or bigger
    wide.setAttribute('aria-label', wide.title);
    state.parts.canvas.title = t('copilotFoldTip');
    state.parts.canvas.setAttribute('aria-label', state.parts.canvas.title);
    state.parts.canvas.lastChild.textContent = t('copilotSeeCanvas');
    wide.setAttribute('aria-pressed', String(Boolean(state.wide)));
    desk.hidden = !supportsDesktopPip(); // with no task, the start goes there small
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
    drawRail();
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
            draft: state.homeDraft, setDraft: (text) => { state.homeDraft = text; },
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
    if (state.task) { // what can be done to the task open now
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
    if (!inWide()) rows.push(...taskListRows(taskList())); // wide, the rail at the left lists them
    if (!rows.length) return;
    menu.replaceChildren(...rows);
    menu.hidden = false;
}

const inWide = () => Boolean(state.wide && state.root && !state.root.classList.contains('is-full'));
const taskList = () => ({ tasks: state.tasks, currentId: state.taskId, open: id => openCopilot(id), newTask: () => openCopilot(null), all: () => openArchive() });

/** The wide view's tasks at its left (drawn only then). */
function drawRail() {
    if (inWide()) drawTaskRail(state.parts.rail, taskList());
    else state.parts.rail.replaceChildren();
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

/** Opens the co-pilot on task `id` (null: the start, holding `draft` when given). AMB's window, if open, gives the canvas back. */
export async function openCopilot(id = null, { draft = null } = {}) {
    owner()?.close?.();
    if (draft !== null) state.homeDraft = draft;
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
    const { title, about, switches, note } = canvasTask(text, { secret });
    if (await startTask(owner(), title, about, null, switches, note)) state.homeDraft = '';
}

/** Every task, as a grid in AMB's window (ui_ai_archive.js). */
function openArchive() {
    closeCopilot();
    const browser = owner();
    browser?.show?.({ page: 'ai' });
}

/** Folds into the canvas card for the task (the same beat, small); with no task, into the card's start, the words typed kept. */
function fold() {
    const task = state.task;
    closeCopilot(false);
    if (task) floatAiTask(task, null);
    else startAiFloat({ draft: state.homeDraft });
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

/**
 * The AI co-pilot: docked beside the canvas, or full screen over the window (remembered in copilot_view.js).
 * Head: back-to-AMB pill (when full screen or opened from AMB), task switcher (ui_copilot_tasks.js), Results
 * (ui_copilot_shelf.js), Privacy (ui_copilot_lens.js), Desktop window, Canvas fold, Full screen / Dock, Close.
 * Body: beat (ui_copilot_beat.js), a newcomer's way to their first picture (ui_first_picture.js), stream (ui_copilot_stream.js + ui_copilot_glow.js), turn (ui_copilot_turn.js)
 * and message box (ui_ai_message.js); with no task open, the start screen (ui_copilot_home.js).
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { fetchTasks, keptEntries, keptTask, missingEntries, postTask, readTask } from './ai_task_cache.js';
import { beatOf, pictureCount, pictureRounds, taskEvents, turnOf } from './copilot_events.js';
import { icon } from './ui_ai_icons.js';
import { messageBox, updateMessageBox } from './ui_ai_message.js';
import { sendAnswer } from './ui_ai_panel.js';
import { openPictures } from './ui_ai_images.js';
import { canHalt, haltTask } from './ui_ai_halt.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { floatAiTask, popOutAiCard, setAiFloatCopilotOpen, startAiFloat } from './ui_ai_float.js';
import { supportsDesktopPip } from './ui_ai_float_pip.js';
import { frontTab, senseCanvas } from './ai_canvas_sense.js';
import { clearStartDraft, startDraft } from './ai_start_draft.js';
import { canvasCommands, openStartForm, rememberStart, startTaskOf } from './ai_start_scenes.js';
import { openToolbox } from './ui_ai_toolbox.js';
import { openMarker } from './ui_ai_marker.js';
import { undoChanges } from './ui_ai_chain.js';
import { openGates } from './ui_ai_gate.js';
import { menuActions } from './ui_ai_task_menu.js';
import { drawStream, givenLine } from './ui_copilot_stream.js';
import { drawBeat } from './ui_copilot_beat.js';
import { drawTurn } from './ui_copilot_turn.js';
import { drawHome } from './ui_copilot_home.js';
import { drawHandoff } from './ui_copilot_handoff.js';
import { clearDeskNudge, deskBackBar, deskNudge, registerDeskSurface } from './ui_ai_desk_nudge.js';
import { drawShelf } from './ui_copilot_shelf.js';
import { drawPrivacyButton, lensBar, makeLens, openPrivacyMenu } from './ui_copilot_lens.js';
import { glowFresh, showNodes } from './ui_copilot_glow.js';
import { aiTourOnce } from './ui_ai_tour.js';
import { firstPictureCalled } from './ai_first_picture.js';
import { taskGuide } from './ui_first_picture.js';
import { drawTaskRail, taskListRows, waitingBadge } from './ui_copilot_tasks.js';
import { copilotView, rememberCopilotView } from './copilot_view.js';

const NARROW_PX = 720; // a canvas this narrow: the co-pilot takes its width
const READ_MS = 300;
const BEAT_MS = 1000;

const state = {
    getBrowser: null, root: null, parts: null, taskId: null, task: null, tasks: [], entries: new Map(),
    tasksRead: false, reading: false, home: null, returnPage: null, // tasksRead: false until read, 'failed' when they could not be
    cover: false, lens: false, shelf: false, picked: new Map(), messages: new Map(), seenWork: new Map(), readTimer: 0, beatTimer: 0, answering: false,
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
    if (words) node.append(el('span', 'anomalous-copilot-tool-words', label)); // said in words full screen
    node.title = label;
    node.setAttribute('aria-label', label);
    node.onclick = onClick;
    return node;
}

const owner = () => state.getBrowser?.() || null;
const isOpen = () => Boolean(state.root?.isConnected && !state.root.hidden);
const tellMoved = () => window.dispatchEvent?.(new Event('anomalous-copilot-change')); // opened, moved or closed: the review console steps aside
const connected = () => state.tasks.some(item => item.client) || firstPictureCalled(); // an AI app called AMB before
const covered = () => (state.root && !state.root.classList.contains('is-full') ? state.root.getBoundingClientRect().width : 0);
/** Nodes asked to be seen: full screen hides the canvas, so the co-pilot docks first (the person's ask, remembered). */
const seeNodes = (ids) => {
    if (state.cover) setCover(false);
    showNodes(ids, covered());
};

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
    const back = el('button', 'anomalous-copilot-back-amb');
    back.type = 'button';
    back.hidden = true;
    back.onclick = () => openAmb(state.returnPage || 'ai');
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
    const grow = tool('expand', t('copilotWiden'), () => setCover(!state.cover), 'is-grow', true); // bigger; full screen: smaller
    const desk = tool('popout', t('copilotDesktop'), () => void toDesktop(), 'is-desktop', true);
    const close = tool('close', t('copilotCloseToCanvas'), () => closeCopilot(), 'is-close');
    const split = el('span', 'anomalous-copilot-head-split'); // full screen: the task's tools | the window's
    tools.append(shelf, lock, split, desk, canvas, grow, close);
    head.append(back, switcher, tools);
    const rail = el('nav', 'anomalous-copilot-rail');
    const menu = el('div', 'anomalous-copilot-menu');
    menu.hidden = true;
    const beat = el('div', 'anomalous-copilot-beat');
    const guide = el('div', 'anomalous-copilot-guide');
    const body = el('div', 'anomalous-copilot-body');
    // Read at the foot, the conversation stays at its foot as it grows; read higher up, it stays put.
    body.addEventListener('scroll', () => { state.stick = footOf() - body.scrollTop < 80; }, { passive: true });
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
    root.append(rail, head, menu, beat, guide, body, foot);
    state.parts = { rail, head, back, switcher, shelf, lock, split, canvas, grow, desk, close, menu, beat, guide, body, lens, given, stream, tail, foot, turn, ended, message };
    return root;
}

/** Full screen on the page itself (over ComfyUI's bars too), docked in the canvas's panel. */
function mount() {
    if (!state.root) state.root = build();
    state.root.classList.toggle('is-cover', state.cover);
    const home = (!state.cover && document.querySelector('.graph-canvas-panel')) || document.body;
    if (state.root.parentElement !== home) home.append(state.root);
    state.root.hidden = false;
    fit();
    tellMoved();
}

/** Docked at the canvas's right, or across it when the canvas is narrow; full screen, the rail only with room for it. */
function fit() {
    const home = state.root?.parentElement;
    if (!home) return;
    const width = (state.cover ? window.innerWidth : home.getBoundingClientRect().width) || window.innerWidth;
    const full = width < NARROW_PX;
    if (state.root.classList.contains('is-full') === full) return;
    state.root.classList.toggle('is-full', full);
    if (state.parts && !state.root.hidden) { drawHead(); drawRail(); } // the head's buttons and the rail follow at once
}

// --- what is shown ---------------------------------------------------------------------------

/** Full screen, the tasks at its left and the task roomy beside them, or back to the edge; remembered for every opening. */
function setCover(on) {
    state.cover = Boolean(on);
    rememberCopilotView(state.cover ? 'cover' : 'dock');
    const top = state.parts.body.scrollTop; // moving between the page and the canvas's panel keeps the place read
    mount();
    state.parts.body.scrollTop = top;
    state.parts.menu.hidden = true;
    drawHead();
    drawRail();
    if (state.stick) requestAnimationFrame(() => state.parts.body.scrollTo({ top: footOf() }));
}

/** How far down the conversation goes by itself: its end, or the sentence to give the AI from its first word on. */
function footOf() {
    const { body, tail } = state.parts;
    const end = Math.max(0, body.scrollHeight - body.clientHeight);
    return tail.hidden ? end : Math.min(end, Math.max(0, body.scrollTop + tail.getBoundingClientRect().top - body.getBoundingClientRect().top));
}

/** The task's card, or with no task the start made small, in a desktop window over every app (Chrome / Edge): the
 * co-pilot folds into it first and comes back on the card's task when that window closes (unless open on something
 * else by then); with no window given, it stays. */
async function toDesktop() {
    const id = state.task ? state.taskId : null;
    fold();
    const opened = await popOutAiCard({ onBack: (now) => { if (!isOpen()) void openCopilot(now).then(() => backBar(true)); } });
    if (!opened) void openCopilot(id);
}

/** Back from the desktop window: a bar under the head leads there again in one press (ui_ai_desk_nudge.js); gone on closing. */
function backBar(on) {
    state.root?.querySelector(':scope > .anomalous-ai-desk-back')?.remove();
    if (on && isOpen() && supportsDesktopPip()) state.parts.head.after(deskBackBar(() => void toDesktop(), () => {}));
}

const setLens = (on) => { state.lens = Boolean(on) && Boolean(state.task); draw(); };
const openShelf = () => { if (!state.task) return; state.shelf = true; draw(); };
const closeShelf = () => { state.shelf = false; draw(); };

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
        task: () => state.task, commands: () => canvasCommands(senseCanvas(), Boolean(state.task?.private)), changed: () => void refresh(),
        openMaterials: kind => openToolbox(state.task, () => void refresh(), { kind, messageBox: box, owner: owner(), messageBoxOf: () => box }),
        mark: (image, sent) => openMarker(image, task.id, () => { sent(); void refresh(); }, { secret: Boolean(state.task?.private) }),
    });
    state.messages.set(task.id, box);
    return box;
}

function drawHead() {
    const { back, switcher, shelf, lock, close } = state.parts;
    const task = state.task;
    const showBack = state.cover || Boolean(state.returnPage);
    back.hidden = !showBack;
    if (showBack) {
        const pageName = state.returnPage ? owner()?.pageDisplayName?.(state.returnPage) : '';
        const label = pageName ? t('copilotBackToPage', { page: pageName }) : t('copilotBackToAmb');
        back.replaceChildren(icon('chevronLeft', 15), el('span', 'anomalous-copilot-back-amb-words', label));
        back.title = t('copilotBackTip');
        back.setAttribute('aria-label', label);
    }
    close.title = t('copilotCloseToCanvas');
    close.setAttribute('aria-label', t('copilotCloseToCanvas'));
    // Other tasks waiting on the user show on the switcher itself: going over to them is one press away.
    const others = state.tasks.filter(item => item.asks > 0 && item.id !== state.taskId).length;
    switcher.replaceChildren(el('span', 'anomalous-copilot-switch-name', task ? taskTitle(task) : t('copilotNewTask')),
        ...(others ? [waitingBadge(others)] : []), icon('chevronDown', 14));
    switcher.title = others ? t('copilotOthersWaitTitle', { count: others }) : t('copilotSwitchTitle');
    const count = task ? pictureCount(task) : 0;
    shelf.hidden = !task;
    shelf.classList.toggle('is-on', state.shelf);
    shelf.replaceChildren(icon('image', 15), el('span', 'anomalous-copilot-shelf-label', t('copilotResults')), ...(count ? [el('span', 'anomalous-copilot-shelf-count', String(count))] : []));
    shelf.title = t('copilotShelfOpen');
    drawPrivacyButton(lock, task, state.lens);
    const { grow, desk } = state.parts;
    grow.hidden = state.root.classList.contains('is-full') && !state.cover; // a narrow canvas: the co-pilot has its width already
    state.parts.split.hidden = !task; // no task's tools to set apart
    desk.lastChild.textContent = t('copilotDesktop');
    desk.title = t('copilotDesktopTip');
    desk.setAttribute('aria-label', desk.title);
    state.parts.rail.setAttribute('aria-label', t('copilotRailLabel'));
    grow.replaceChildren(icon(state.cover ? 'shrink' : 'expand', 16), el('span', 'anomalous-copilot-tool-words', t(state.cover ? 'copilotDock' : 'copilotWiden')));
    grow.title = t(state.cover ? 'copilotDockTip' : 'copilotWidenTip'); // says where it goes: smaller or bigger
    grow.setAttribute('aria-label', grow.title);
    state.parts.canvas.title = t('copilotFoldTip');
    state.parts.canvas.setAttribute('aria-label', state.parts.canvas.title);
    state.parts.canvas.lastChild.textContent = t('copilotSeeCanvas');
    grow.setAttribute('aria-pressed', String(state.cover));
    desk.hidden = !supportsDesktopPip(); // with no task, the start goes there small
}

/** Under the conversation while no AI has taken the task: the sentence to give it (ui_copilot_handoff.js). */
function drawTail() {
    const box = state.parts.tail;
    const task = state.task;
    const waiting = task && beatOf(task).kind === 'waiting';
    box.hidden = !waiting;
    if (!waiting) return box.replaceChildren();
    const key = `${task.id} ${connected()}`;
    if (box.dataset.task === key) return;
    box.dataset.task = key;
    drawHandoff(box, task, { connected: connected(), toDesk: supportsDesktopPip() ? () => void toDesktop() : null });
}

function streamCtx(task) {
    return {
        taskId: task.id, task, entries: state.entries, owner: owner(), lens: state.lens ? makeLens(task) : null, picked, pick,
        undo: async (steps) => { if (await undoChanges(steps, state.entries, t('copilotUndo'), 'copilotUndoConfirm')) void refresh(); },
        openPictures: viewPictures, showNodes: seeNodes, changed: () => void refresh(),
        panelCtx: { taskId: task.id, owner: owner(), openPicture: () => {}, openModel: () => {}, locateNode: id => seeNodes([id]), pictures: () => pictureRounds(task).flatMap(round => round.images),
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
        state.seenWork.set(task.id, glowFresh(events, state.seenWork.get(task.id), state.openedAt));
        drawTail();
        if (state.stick || state.toFoot) {
            const down = state.toFoot ? footOf : () => Math.max(body.scrollTop, footOf()); // read on past the foot: not pulled back up
            body.scrollTop = down();
            requestAnimationFrame(() => { body.scrollTop = down(); }); // once the foot under it has its height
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
    const guided = taskGuide(state.parts.guide, task, { pictures: pictureCount(task), connected: connected(), changed: draw });
    // Someone without that guide: the tour once, with a picture there and nothing to answer or wait for.
    if (!guided && !current && pictureCount(task) && !beatOf(task).busy) aiTourOnce(state.root);
}

function draw() {
    if (!state.root) return;
    drawHead();
    drawRail();
    drawBeat(state.parts.beat, state.task, () => void refresh());
    state.parts.menu.hidden = true;
    if (!state.task) return void drawStart();
    dropStart();
    drawTask();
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
    state.home = drawHome(holder, { ...known, draft: startDraft,
        start: (text, options) => startHere(text, options), open: id => openCopilot(id), allTasks: () => openAmb('ai'), connect: () => openConnectGuide(),
        voice: () => void openStartForm(owner(), 'voice'), form: (id, seed) => void openStartForm(owner(), id, seed) });
}

function dropStart() {
    state.home?.dispose();
    state.home = null;
}

// --- the switcher --------------------------------------------------------------------------------

function toggleSwitcher() {
    const { menu } = state.parts;
    if (!menu.hidden) {
        menu.hidden = true;
        return;
    }
    const rows = [];
    const row = (className, key, run) => {
        const node = el('button', className, t(key));
        node.type = 'button';
        node.onclick = () => {
            menu.hidden = true;
            return run();
        };
        return node;
    };
    if (state.task) { // what can be done to the task open now
        const actions = menuActions(state.task, { tasks: state.tasks, post: postTask, refresh: () => refresh(), removed: () => openCopilot(null), followUp: null });
        const here = el('div', 'anomalous-copilot-menu-here');
        const halt = canHalt(state.task) ? [['aiHalt', () => haltTask(state.task, state.entries, () => void refresh())]] : [];
        here.append(...[['aiRename', actions.rename], ...halt, ['aiRemove', actions.remove]].map(([key, run]) => row('anomalous-copilot-menu-act', key, run)));
        rows.push(here);
    }
    if (!inCover()) rows.push(...taskListRows(taskList())); // full screen, the rail at the left lists them
    rows.push(row('anomalous-copilot-menu-row', 'aiGates', openGates));
    menu.replaceChildren(...rows);
    menu.hidden = false;
}

const inCover = () => Boolean(state.cover && state.root && !state.root.classList.contains('is-full'));
const taskList = () => ({ tasks: state.tasks, currentId: state.taskId, open: id => openCopilot(id), newTask: () => openCopilot(null), all: () => openAmb('ai') });

/** Full screen, the tasks at its left (drawn only then, with room for them). */
function drawRail() {
    if (inCover()) drawTaskRail(state.parts.rail, taskList());
    else state.parts.rail.replaceChildren();
}

// --- reading -----------------------------------------------------------------------------------

async function refresh(soon = false) {
    const id = state.taskId;
    try {
        const listed = fetchTasks(100).then((tasks) => { state.tasksRead = true; return tasks; }, () => { state.tasksRead ||= 'failed'; return state.tasks; });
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

/** Opens the co-pilot on task `id` (null: the start). AMB's window, if open, gives the canvas back (and the other way round: watchCopilot). */
export async function openCopilot(id = null) {
    const browser = owner();
    if (browser?.modal?.classList?.contains?.('visible')) state.returnPage = browser.currentShellPage?.() || 'ai';
    else if (!isOpen()) state.returnPage = null;
    browser?.close?.();
    state.cover = copilotView() === 'cover'; // as the person left it, whoever opens it
    mount();
    setAiFloatCopilotOpen(true);
    if (id !== state.taskId) {
        state.lens = false;
        state.shelf = false;
        state.writeTo = null; // an ended task's message box: behind its one line again
        state.seenWork.delete(id);
        dropStart();
        state.parts.stream.replaceChildren();
        state.parts.given.replaceChildren();
        delete state.parts.tail.dataset.task;
    }
    state.taskId = id;
    state.openedAt = Date.now() / 1000;
    state.stick = true;
    state.task = id ? keptTask(id) : null;
    state.reading = true;
    draw();
    if (!id) state.home?.focus();
    await refresh(true);
}

/** Starts a task from the start's words, the way to start picked for them (`start`) and what they bring (ai_start_scenes.js), and opens it here. */
async function startHere(text, { start = '', notes = [], ...how } = {}) {
    const { startTask } = await import('./ui_ai_handoff.js');
    const { title, about, switches, note, refs } = startTaskOf(start, text, { ...how, tab: frontTab() });
    if (!await startTask(owner(), title, about, null, switches, note, null, { refs, notes })) return;
    rememberStart(start);
    clearStartDraft();
}

/** Closes the co-pilot and returns to AMB's window on `page` (default: the AI page). */
function openAmb(page = 'ai') {
    closeCopilot();
    owner()?.show?.({ page });
}

/** Folds into the canvas card for the task (the same beat, small); with no task, into the card's start, the words typed kept. */
function fold() {
    const task = state.task;
    closeCopilot(false);
    if (task) floatAiTask(task, null);
    else startAiFloat();
    setAiFloatCopilotOpen(false);
}

export function closeCopilot(cardBack = true) {
    clearTimeout(state.beatTimer);
    clearDeskNudge();
    backBar(false);
    dropStart();
    state.returnPage = null;
    if (state.root) state.root.hidden = true;
    if (cardBack) setAiFloatCopilotOpen(false);
    tellMoved();
}

/** Closed, and what was read of the tasks forgotten: another server answers from now on (review_sandbox.js). */
export function forgetCopilot() {
    closeCopilot();
    Object.assign(state, { taskId: null, task: null, tasks: [], tasksRead: false, entries: new Map() });
}

/** Once, from browser_entry.js: `getBrowser()` gives AMB's window. */
export function watchCopilot(getBrowser) {
    state.getBrowser = getBrowser;
    api.addEventListener('anomalous.ai_task', heard);
    // Back from another app with the co-pilot in sight: the desktop window's button, pointed at once (ui_ai_desk_nudge.js).
    registerDeskSurface({ active: () => isOpen() && !state.parts.desk.hidden && !state.task?.ended,
        show: () => deskNudge(() => void toDesktop(), { button: state.parts.desk, host: state.root }) });
    window.addEventListener('resize', () => { if (isOpen()) fit(); });
    window.addEventListener('anomalous-browser-open', () => { if (isOpen()) closeCopilot(); }); // AMB's window opened: as × does, its card kept
    window.addEventListener('anomalous-language-change', () => {
        state.parts?.tail && delete state.parts.tail.dataset.task;
        dropStart();
        if (isOpen()) draw();
    });
    document.addEventListener('pointerdown', (event) => {
        const menu = state.parts?.menu;
        if (menu && !menu.hidden && !event.target.closest?.('.anomalous-copilot-menu, .anomalous-copilot-switch')) menu.hidden = true;
    });
}

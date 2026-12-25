/**
 * The AI co-pilot, one element in one of two places: AMB's window open, it is that window's AI page (showCopilotPage,
 * ui_ai_workbench.js), every task at its left; the window closed, it is docked beside the canvas. Whoever opens a task
 * (openCopilot) stays where they are.
 * Head: task switcher (ui_copilot_tasks.js), Results (ui_copilot_shelf.js), Privacy (ui_copilot_lens.js), Desktop
 * window, and beside the canvas the canvas card, bigger (the AI page) and close; on the page, beside the canvas.
 * Body: beat (ui_copilot_beat.js), the getting-started list's line on its own task (ui_first_steps.js), stream (ui_copilot_stream.js + ui_copilot_glow.js), turn (ui_copilot_turn.js)
 * and message box (ui_ai_message.js); with no task open, the start screen (ui_copilot_home.js).
 * Polling, live event sync, start/handoff, message box and rail live in ui_copilot_sync.js.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { keptTask, postTask } from './ai_task_cache.js';
import { pictureCount, pictureRounds, saidByTurn, taskEvents, turnOf } from './copilot_events.js';
import { icon } from './ui_ai_icons.js';
import { openPictures } from './ui_ai_images.js';
import { canHalt, haltTask } from './ui_ai_halt.js';
import { floatAiTask, popOutAiCard, setAiFloatCopilotOpen, startAiFloat } from './ui_ai_float.js';
import { supportsDesktopPip } from './ui_ai_float_pip.js';
import { openGates } from './ui_ai_gate.js';
import { menuActions } from './ui_ai_task_menu.js';
import { drawStream, givenLine } from './ui_copilot_stream.js';
import { drawTurn } from './ui_copilot_turn.js';
import { clearDeskNudge, deskBackBar, deskNudge, registerDeskSurface } from './ui_ai_desk_nudge.js';
import { drawShelf } from './ui_copilot_shelf.js';
import { drawPrivacyButton, lensBar, makeLens, openPrivacyMenu } from './ui_copilot_lens.js';
import { glowFresh, showNodes } from './ui_copilot_glow.js';
import { firstStepsLine } from './ui_first_steps.js';
import { taskListRows, waitingBadge } from './ui_copilot_tasks.js';
import { createCopilotSync } from './ui_copilot_sync.js';
import { el } from './ui_dom.js';

const NARROW_PX = 720; // a canvas this narrow: the co-pilot takes its width; a page this narrow: no room for the tasks at its left

const state = {
    getBrowser: null, root: null, parts: null, taskId: null, task: null, tasks: [], entries: new Map(),
    tasksRead: false, reading: false, home: null, // tasksRead: false until read, 'failed' when they could not be
    inPage: false, pageFoot: [], lens: false, shelf: false, picked: new Map(), messages: new Map(), seenWork: new Map(), readTimer: 0, beatTimer: 0, answering: false,
};

function tool(name, label, onClick, className = '', words = false) {
    const node = el('button', `anomalous-copilot-tool ${className}`.trim());
    node.type = 'button';
    node.append(icon(name, 16));
    if (words) node.append(el('span', 'anomalous-copilot-tool-words', label)); // said in words on the page
    node.title = label;
    node.setAttribute('aria-label', label);
    node.onclick = onClick;
    return node;
}

const owner = () => state.getBrowser?.() || null;
const windowOpen = () => Boolean(owner()?.modal?.classList?.contains?.('visible'));
/** In sight: beside the canvas, or on the AI page while AMB's window shows it. */
const isOpen = () => Boolean(state.root?.isConnected && !state.root.hidden && (!state.inPage || (windowOpen() && owner().aiPanel.style.display !== 'none')));
const tellMoved = () => window.dispatchEvent?.(new Event('anomalous-copilot-change')); // opened, moved or closed: the review console steps aside
const covered = () => (state.root && !state.root.classList.contains('is-full') ? state.root.getBoundingClientRect().width : 0);
/** Nodes asked to be seen: the window hides the canvas, so the co-pilot goes beside it first. */
const seeNodes = (ids) => {
    if (state.inPage) dock();
    showNodes(ids, covered());
};

const sync = createCopilotSync({
    state, owner, isOpen, draw, openCopilot, openPage, toDesktop,
    drawTaskStream: () => drawStream(state.parts.stream, taskEvents(state.task, state.entries), streamCtx(state.task)),
});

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
    lock.onclick = () => state.task && openPrivacyMenu(lock, state.task, { lensOn: state.lens, setLens, changed: () => void sync.refresh() });
    // The window's buttons, in the order the canvas card keeps too: desktop window, smaller, bigger, close.
    const canvas = tool('shrink', t('copilotSeeCanvas'), () => fold(), 'is-fold', true); // smaller: the canvas card
    const grow = tool('expand', t('copilotToPageTip'), () => (state.inPage ? dock() : openPage()), 'is-grow', true); // bigger; on the page: beside the canvas
    const desk = tool('popout', t('copilotDesktop'), () => void toDesktop(), 'is-desktop', true);
    const close = tool('close', t('close'), () => closeCopilot(), 'is-close');
    const split = el('span', 'anomalous-copilot-head-split'); // the page: the task's tools | the window's
    tools.append(shelf, lock, split, desk, canvas, grow, close);
    head.append(switcher, tools);
    const rail = el('nav', 'anomalous-copilot-rail');
    const menu = el('div', 'anomalous-copilot-menu');
    menu.hidden = true;
    menu.dataset.anomalousEscape = ''; // open, Esc closes it and not AMB's window (ui_browser_navigation.js)
    const beat = el('div', 'anomalous-copilot-beat');
    const guide = el('div', 'anomalous-copilot-guide');
    const body = el('div', 'anomalous-copilot-body');
    // Read at the foot, the conversation stays at its foot as it grows; read higher up, it stays put.
    let last = 0;
    body.addEventListener('scroll', () => {
        const top = body.scrollTop;
        if (footOf() - top < 80) state.stick = true;
        else if (top < last) state.stick = false; // read back by the user, not a picture that grew the talk meanwhile
        last = top;
    }, { passive: true });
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
    foot.append(turn, message);
    root.append(rail, head, menu, beat, guide, body, foot);
    state.parts = { rail, head, switcher, shelf, lock, split, canvas, grow, desk, close, menu, beat, guide, body, lens, given, stream, tail, foot, turn, message };
    return root;
}

let sizes = null; // watches the place it is in: its width decides what fits
/** Fills `panel` (the AI page), or with none docks in the canvas's panel; the place read is kept on the way. */
function mount(panel = null) {
    if (!state.root) state.root = build();
    const { root, parts } = state;
    const top = parts.body.scrollTop;
    state.inPage = Boolean(panel);
    root.classList.toggle('is-page', state.inPage);
    const home = panel || document.querySelector('.graph-canvas-panel') || document.body;
    root.hidden = false;
    if (panel) panel.replaceChildren(root);
    else if (root.parentElement !== home) home.append(root);
    parts.body.scrollTop = top;
    sizes ||= new ResizeObserver(() => { // the window closed or went to another page: the start looks at the canvas no more
        if (!isOpen()) return sync.dropStart();
        fit();
        stayAtFoot();
    });
    sizes.disconnect();
    sizes.observe(home);
    sizes.observe(parts.body); // lower for a question or a longer message under it
    fit();
    tellMoved();
}

/** Beside the canvas, or across it when the canvas is narrow; on the page, the tasks at its left only with room for them. */
function fit() {
    const home = state.root?.parentElement;
    if (!home) return;
    const full = (home.getBoundingClientRect().width || window.innerWidth) < NARROW_PX;
    if (state.root.classList.contains('is-full') === full) return;
    state.root.classList.toggle('is-full', full);
    if (!state.root.hidden) { drawHead(); drawRail(); } // the head's buttons and the tasks follow at once
}

// --- what is shown ---------------------------------------------------------------------------

/** How far down the conversation goes by itself: its end, or the sentence to give the AI from its first word on. */
function footOf() {
    const { body, tail } = state.parts;
    const end = Math.max(0, body.scrollHeight - body.clientHeight);
    return tail.hidden ? end : Math.min(end, Math.max(0, body.scrollTop + tail.getBoundingClientRect().top - body.getBoundingClientRect().top));
}

/** The task's card, or with no task the start made small, in a desktop window over every app (Chrome / Edge). The page
 * stays as it is; the docked co-pilot folds into the card first and comes back on its task when that window closes
 * (unless open on something else by then); with no window given, it stays. */
async function toDesktop() {
    if (state.inPage) {
        floatAiTask(state.task, null);
        return void popOutAiCard();
    }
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

function drawHead() {
    const { switcher, shelf, lock, split, desk, canvas, grow, close } = state.parts;
    const task = state.task;
    const named = (node, label, words) => {
        node.title = label;
        node.setAttribute('aria-label', label);
        if (words) node.lastChild.textContent = words;
    };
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
    state.parts.rail.setAttribute('aria-label', t('copilotRailLabel'));
    split.hidden = !task; // no task's tools to set apart
    grow.replaceChildren(icon(state.inPage ? 'shrink' : 'expand', 16), el('span', 'anomalous-copilot-tool-words', t('copilotToCanvas'))); // the words show on the page only
    named(grow, t(state.inPage ? 'copilotToCanvasTip' : 'copilotToPageTip'));
    named(desk, t('copilotDesktopTip'), t('copilotDesktop'));
    named(canvas, t('copilotFoldTip'), t('copilotSeeCanvas'));
    named(close, t('close'));
    canvas.hidden = close.hidden = state.inPage; // the page has the window's own
    desk.hidden = !supportsDesktopPip() || (state.inPage && !task); // beside the canvas the start goes there too, small
}

/** Something grew: who reads at the foot stays there (read on past it, not pulled back up). */
function stayAtFoot() {
    const { body } = state.parts;
    if (state.stick && state.task && !state.shelf) body.scrollTop = Math.max(body.scrollTop, footOf());
}

function streamCtx(task) {
    return {
        taskId: task.id, task, entries: state.entries, owner: owner(), lens: state.lens ? makeLens(task) : null, picked, pick,
        undo: steps => sync.undoSteps(steps),
        openPictures: viewPictures, showNodes: seeNodes, changed: () => void sync.refresh(), grew: stayAtFoot,
        panelCtx: {
            taskId: task.id, owner: owner(), openPicture: () => {}, openModel: () => {}, locateNode: id => seeNodes([id]),
            pictures: () => pictureRounds(task).flatMap(round => round.images),
            stepOf: id => (task.steps || []).find(step => step.id === id) || null, changed: () => void sync.refresh(), sealed: task.sealed || {},
        },
    };
}

function drawTask() {
    const task = state.task;
    const { body, lens, stream, turn } = state.parts;
    const current = turnOf(task);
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
        lens.replaceChildren(...(state.lens ? [lensBar(task, { changed: () => void sync.refresh(), leave: () => setLens(false) })] : []));
        const events = taskEvents(task, state.entries).filter(event => !saidByTurn(event, current));
        const ctx = streamCtx(task);
        const given = givenLine(task, ctx);
        if (state.parts.given.firstChild?.dataset.sign !== given?.dataset.sign) state.parts.given.replaceChildren(...(given ? [given] : []));
        drawStream(stream, events, ctx);
        state.seenWork.set(task.id, glowFresh(events, state.seenWork.get(task.id), state.openedAt));
        sync.drawTail();
        if (state.toFoot) {
            state.stick = true;
            body.scrollTop = footOf();
        }
        stayAtFoot();
        requestAnimationFrame(stayAtFoot); // once the foot under it has its height
        state.toFoot = false;
    }
    state.answering = drawTurn(turn, current, {
        taskId: task.id, picked, changed: () => void sync.refresh(true),
        answered: (done) => {
            state.picked.delete(`${done.step.id}:${done.block?.id}`);
            state.toFoot = true; // the answer just given, in view
            void sync.refresh(true);
        },
        scrollTo: key => stream.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    });
    sync.renderMessage(task, current);
    const { guide } = state.parts;
    guide.hidden = false; // the start hides it
    if (guide.dataset.task !== task.id) {
        guide.dataset.task = task.id;
        guide.replaceChildren(firstStepsLine(task.id));
    }
}

function draw() {
    if (!state.root) return;
    drawHead();
    drawRail();
    sync.drawBeatBar();
    state.parts.menu.hidden = true;
    if (!state.task) return void sync.drawStart();
    sync.dropStart();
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
        const actions = menuActions(state.task, { tasks: state.tasks, post: postTask, refresh: () => sync.refresh(), removed: () => openCopilot(null), followUp: null });
        const here = el('div', 'anomalous-copilot-menu-here');
        const halt = canHalt(state.task) ? [['aiHalt', () => haltTask(state.task, state.entries, () => void sync.refresh())]] : [];
        here.append(...[['aiRename', actions.rename], ...halt, ['aiRemove', actions.remove]].map(([key, run]) => row('anomalous-copilot-menu-act', key, run)));
        rows.push(here);
    }
    if (!hasRail()) rows.push(...taskListRows(taskList())); // the page has them at its left
    rows.push(row('anomalous-copilot-menu-row', 'aiGates', openGates));
    menu.replaceChildren(...rows);
    menu.hidden = false;
}

const hasRail = () => state.inPage && !state.root.classList.contains('is-full');
const taskList = () => ({ tasks: state.tasks, currentId: state.taskId, open: id => openCopilot(id), newTask: () => openCopilot(null),
    foot: state.inPage ? state.pageFoot : [['arrowRight', 'copilotAllTasks', openPage]] });
const drawRail = () => sync.drawRail(hasRail(), taskList());

// --- opening and closing --------------------------------------------------------------------------

/** Opens the co-pilot on task `id` (null: the start) where the person is: on the AI page while AMB's window is open, else beside the canvas. */
export async function openCopilot(id = null) {
    turnTo(id);
    if (windowOpen()) return owner().goTo('ai'); // the page shows it: showCopilotPage
    mount();
    setAiFloatCopilotOpen(true);
    await show();
}

/** The co-pilot as the AI page, in `panel`, on the task shown last or the start; `foot`: what stands under its tasks (ui_ai_workbench.js). */
export function showCopilotPage(panel, foot) {
    state.pageFoot = foot;
    mount(panel);
    void show();
}

async function show() {
    draw();
    if (!state.taskId) state.home?.focus();
    await sync.refresh(true);
}

function turnTo(id) {
    if (id !== state.taskId) {
        state.lens = false;
        state.shelf = false;
        state.seenWork.delete(id);
        sync.dropStart();
        if (state.parts) {
            state.parts.stream.replaceChildren();
            state.parts.given.replaceChildren();
            delete state.parts.tail.dataset.task;
        }
    }
    state.taskId = id;
    state.openedAt = Date.now() / 1000;
    state.stick = true;
    state.task = id ? keptTask(id) : null;
    state.reading = true;
}

/** Bigger: AMB's window on the AI page, this task in it. Its opening puts the docked co-pilot away (watchCopilot). */
function openPage() {
    owner().show({ page: 'ai' });
}

/** From the page to beside the canvas: AMB's window closes, the task stays. */
function dock() {
    owner().close();
    void openCopilot(state.taskId);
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
    sync.stopBeat();
    clearDeskNudge();
    backBar(false);
    sync.dropStart();
    if (state.root) state.root.hidden = true;
    if (cardBack) setAiFloatCopilotOpen(false);
    tellMoved();
}

/** Closed, and what was read of the tasks forgotten: another server answers from now on (review_sandbox.js). */
export function forgetCopilot() {
    const page = state.inPage && isOpen() ? state.root.parentElement : null;
    closeCopilot();
    Object.assign(state, { taskId: null, task: null, tasks: [], tasksRead: false, entries: new Map() });
    if (page) showCopilotPage(page, state.pageFoot);
}

/** Once, from browser_entry.js: `getBrowser()` gives AMB's window. */
export function watchCopilot(getBrowser) {
    state.getBrowser = getBrowser;
    sync.watchEvents();
    // Back from another app with the co-pilot in sight: the desktop window's button, pointed at once (ui_ai_desk_nudge.js).
    registerDeskSurface({
        active: () => isOpen() && !state.parts.desk.hidden && !state.task?.ended,
        show: () => deskNudge(() => void toDesktop(), { button: state.parts.desk, host: state.root }),
    });
    window.addEventListener('anomalous-browser-open', () => { if (isOpen()) closeCopilot(); }); // AMB's window opened: as × does, its card kept
    window.addEventListener('anomalous-language-change', () => {
        state.parts?.tail && delete state.parts.tail.dataset.task;
        sync.dropStart();
        if (isOpen()) draw();
    });
    document.addEventListener('pointerdown', (event) => {
        const menu = state.parts?.menu;
        if (menu && !menu.hidden && !event.target.closest?.('.anomalous-copilot-menu, .anomalous-copilot-switch')) menu.hidden = true;
    });
}

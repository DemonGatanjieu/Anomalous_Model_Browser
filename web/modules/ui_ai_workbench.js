/**
 * The AI workbench page: what AI apps did through Anomalous's MCP endpoint (api/ai_tasks.py).
 * The tasks on the left, newest first; on the right one task: its title and counts, a line
 * counting what it made that opens its results (ui_ai_outputs.js), then its steps as a timeline,
 * the AI's work in a row folded into one (ui_ai_chain.js), each step with what it made and where that leads (the picture
 * in the viewer, the model's page, the combo, the canvas change found or undone). A task the
 * AI is still working on grows by itself ("anomalous.ai_task" events) and says so at the foot.
 * The column on the right shows one of two pages, picked by the switch at the top right
 * in the window's title bar (ui_ai_side_views.js): "Panels & results" (ui_ai_side.js: what waits for the user, what
 * the task made, the AI's other panels; a panel's line in the timeline brings it there, its questions are answered
 * there) or "Materials & ways" (what the task hands its AI, the ways it may use). A run's shape opens under its run
 * step; the "map" command goes to the newest one. The head (ui_ai_task_head.js) stays on top while
 * the timeline scrolls. The task list folds from the title bar's button and peeks from it.
 * Under a task's title, the task it goes on from and those going on from it (ui_ai_task_links.js).
 * A step's words are ui_ai_step_body.js's; a decision an AI recorded is one light line there.
 * A task opens at its newest step and stays there as steps come in while the user reads at the
 * foot; read further up, it stays put and a button over the message box leads down (ui_ai_newest.js).
 * Under the timeline the user can write to the AI on that task; the message waits until the AI
 * asks (get_answers) or runs its next step, and says whether it has. The list groups the tasks
 * by day, each with an icon for where it stands.
 * Picking a task draws it at once from what is in hand (a copy read before or read ahead while the
 * pointer rested on it, ai_task_cache.js; the activity entries known) and again, only what
 * changed, once the server has answered.
 * In a narrow window the list and the task take turns. The rules are in ai_task_view.js.
 * Also the home page's "What the AI did lately" and the rail entry's dot for news.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { resolveLocale, translate as t } from './locales.js';
import { canUndo } from './canvas_undo.js';
import { anomalousAlert } from './ui_dialog.js';
import { messageBox, updateMessageBox } from './ui_ai_message.js';
import { atFoot, newestButton } from './ui_ai_newest.js';
import { nowStrip } from './ui_ai_now.js';
import { taskCommands } from './ui_ai_commands.js';
import { hidePanelToast, panelToast } from './ui_ai_panel.js';
import { bringStage, focusPanel, openQuestions, panelSteps, stageBadge, stageNews } from './ui_ai_side.js';
import { aboutStrip, waitingView, welcomePage } from './ui_ai_ready.js';
import { renderStarterComposer } from './ui_ai_starter_sheet.js';
import { listToggle, renderTaskList } from './ui_ai_task_list.js';
import { drawFlowMap } from './ui_ai_flow.js';
import { drawRecentAiTasks } from './ui_ai_recent.js';
import { locateNode, openModel, updateRunProgress } from './ui_ai_results.js';
import { shared } from './ui_ai_shared.js';
import { drawOutputsLine, newOutputs } from './ui_ai_outputs.js';
import { compareBar, setMarker } from './ui_ai_images.js';
import { openMarker } from './ui_ai_marker.js';
import { givenCount } from './ui_ai_given.js';
import { drawStepRow, scrollToStep } from './ui_ai_step_body.js';
import { chainRow, looksRow, undoChanges } from './ui_ai_chain.js';
import { TIMELINE_MIN, connectSide, drawSide, openNewestMap, pickView, sideShown, sideSwitch, sideWidth, viewTabs } from './ui_ai_side_views.js';
import { executionStatus } from './ui_ai_status.js';
import { drawTaskHead } from './ui_ai_task_head.js';
import { openStuck } from './ui_ai_stuck.js';
import { menuActions, openTaskMenu } from './ui_ai_task_menu.js';
import { syncRows, watchScrollIdle } from './sync_rows.js';
import { fetchTasks, keptEntries, keptTask, missingEntries, postTask, readAhead, readTask, stopReadAhead } from './ai_task_cache.js';
import { groupSteps, taskResults, taskState } from './ai_task_view.js';
import { aiTourOnce } from './ui_ai_tour.js';

const NARROW_PX = 720;
const SHORT_PX = 880; // a window this low (not maximised) keeps less room around the task's head
const TIGHT_PX = 640; // a task's column this narrow (the side column open) shows its head's chips as icons
const COLLAPSED_KEY = 'anomalous_ai_tasks_collapsed';
const RECENT_COUNT = 3;
const SCROLL_IDLE_MS = 260;
let composerSeq = 0;

const state = {
    owner: null,
    panel: null,
    page: null,
    tasks: [],
    selected: null,   // task id shown
    pinned: false,    // the user picked it: a new task of the AI does not take its place
    view: null,       // the shown task's parts kept between redraws (renderTask)
    stage: { taskId: null, latestKey: null, atBottom: true, focus: null, tab: 'timeline', view: 'stage', mapStep: null, unseen: false, hidden: false, outputsSeen: null }, // ui_ai_side.js
    numbers: new Map(), // step id -> its number in the timeline (the stage shows it)
    tasksCollapsed: (() => { try { return localStorage.getItem(COLLAPSED_KEY) === '1'; } catch (_) { return false; } })(),
    task: null,       // its full record
    entries: shared.entries, // activity entries of its canvas steps, for undo and locate (ui_ai_results.js)
    narrowView: 'list',
    refreshTimer: null,
    request: 0,       // newer navigation/refresh invalidates older responses
    observer: null,
    bar: null,        // the ticked pictures' compare bar (ui_ai_images.js), made once
    composer: null,   // active in-workbench starter draft { key, id, data }
    composerDispose: null,
    scrollWatch: null,
    deferredPoll: false,
};

const closeComposer = () => {
    state.composerDispose?.();
    state.composerDispose = null;
    state.composer = null;
};

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick, title) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    if (title) node.title = title;
    return node;
}

const visible = () => Boolean(state.panel?.isConnected && state.panel.style.display !== 'none');

function clearHeaderTools() {
    const tools = state.owner?.headerTools;
    if (!tools) return;
    delete tools.dataset.toolsKey;
    if (tools.childElementCount) tools.replaceChildren();
}

// ---------------------------------------------------------------- the list

function renderList(box) {
    renderTaskList(box, {
        tasks: state.tasks, selected: state.selected, onNew: newTask,
        // Picking the newest task follows the AI again; an older one stays put.
        onPick: (summary) => { state.pinned = summary.id !== state.tasks[0]?.id; void select(summary.id); },
        onHover: (summary) => { if (summary.id !== state.selected) readAhead(summary.id); },
        onLeave: stopReadAhead,
        onMenu: async (anchor, summary) => {
            const task = await readTask(summary.id).catch(error => void anomalousAlert(error.message));
            if (task && anchor.isConnected) openTaskMenu(anchor, task, taskActions(task));
        },
    });
}

const taskActions = task => menuActions(task, { tasks: state.tasks, post: postTask, refresh, followUp: () => newTask(task), removed: () => {
    if (state.selected !== task.id) return;
    state.selected = null;
    state.task = null;
    state.narrowView = 'list';
} });

// ---------------------------------------------------------------- one task

const stepRow = (step, number) => drawStepRow(step, number, {
    task: state.task, owner: state.owner, entries: state.entries, numberOf: id => state.numbers.get(id),
    showStep: id => scrollToStep(state.view.timeline, id), showOnStage, refresh: () => void refresh(), redraw: renderTask,
});

async function undoAll(task) {
    if (await undoChanges(task.steps, state.entries, t('aiUndoAll'), 'aiUndoAllConfirm')) renderTask();
}

function renderTask() {
    const box = state.page?.querySelector('.anomalous-ai-task');
    if (!box) return;
    if (state.composer) {
        state.page.classList.remove('has-stage');
        clearHeaderTools();
        const live = box.querySelector(':scope > .anomalous-ai-composer');
        if (live && live.dataset.composerKey === String(state.composer.key)) return;
        state.composerDispose?.();
        state.composerDispose = renderStarterComposer(box, {
            owner: state.owner, cardId: state.composer.id, data: state.composer.data,
            onBack: () => { state.narrowView = 'list'; layout(); },
            onSwitch: id => { state.composer = { ...state.composer, key: ++composerSeq, id }; renderTask(); },
            onCancel: () => { closeComposer(); void refresh(); },
            onDone: closeComposer,
        });
        const mounted = box.querySelector(':scope > .anomalous-ai-composer');
        if (mounted) mounted.dataset.composerKey = String(state.composer.key);
        return;
    }
    state.composerDispose?.();
    state.composerDispose = null;
    const task = state.task;
    if (!task) {
        box.replaceChildren(el('div', 'anomalous-ai-empty-task', state.tasks.length ? t('aiPickTask') : ''));
        clearHeaderTools();
        return;
    }
    const keepBottom = atFoot(box);
    const keepTop = box.scrollTop;
    const summary = state.tasks.find(item => item.id === task.id) || {};
    const status = taskState(summary);
    // The task's parts stay in the page between redraws (the AI's steps come in all the time):
    // only what changed is drawn again, so a scrolled strip or diagram and half-typed text stay.
    let view = state.view;
    const fresh = !view || view.taskId !== task.id || !box.contains(view.timeline);
    if (fresh) {
        state.view?.tightObserver?.disconnect();
        view = state.view = {
            taskId: task.id, header: el('div', 'anomalous-ai-task-head'), flow: el('div', 'anomalous-ai-flow-holder'),
            made: el('div', 'anomalous-ai-made-holder'), summary: el('div', 'anomalous-ai-summary'),
            timeline: el('div', 'anomalous-ai-timeline'),
            message: messageBox(async (text, refs) => {
                await postTask(task.id, { text, refs }, 'message');
                await refresh();
                box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' }); // what one sent, in view
            }, { task: () => state.task, commands: () => taskCommands({ task: () => state.task, undo: () => undoAll(state.task), newTask,
                side: view => (view === 'map' ? openNewestMap(state.task, state.view?.timeline) : pickView(state.stage, view, false, state.task, renderTask, refresh)), changed: refresh }),
            mark: (image, sent) => openMarker(image, task.id, () => { sent(); void refresh(); }, { secret: Boolean(state.task?.private) }),
            openMaterials: kind => pickView(state.stage, 'toolbox', false, state.task, renderTask, () => void refresh(), kind), changed: () => void refresh() }),
            seen: (task.steps || []).length, newest: newestButton(box), now: nowStrip(), dock: el('div', 'anomalous-ai-dock'),
        };
        view.dock.append(view.newest, view.now, view.message); // at the foot of the column, in view while the timeline scrolls
        view.summary.append(view.flow, view.made);
        box.replaceChildren(view.header, view.summary, view.timeline, view.dock);
        let wasTight = null;
        view.tightObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
            const tight = box.clientWidth < TIGHT_PX;
            if (tight === wasTight) return;
            wasTight = tight;
            for (const part of [view.header, view.dock]) part.classList.toggle('is-tight', tight);
        }) : null;
        view.tightObserver?.observe(view.header);
    }
    // A new panel opens the stage; in a narrow window only one that asks something takes its tab, and not from under the user's typing.
    const news = stageNews(task, state.stage);
    const typing = state.page.contains(document.activeElement) && document.activeElement.matches('textarea, input:not([type]), input[type=text]');
    bringStage(state.stage, news, state.page.classList.contains('is-tabbed') || state.page.classList.contains('is-narrow'), typing);
    const asking = panelSteps(task).reduce((sum, step) => sum + openQuestions(step), 0);
    const shown = sideShown(state.stage, task) && !(state.page.classList.contains('is-tabbed') && state.stage.tab !== 'stage');
    const unseen = newOutputs(state.stage, task, shown && state.stage.view === 'stage');
    const badges = { stage: stageBadge(task, state.stage, shown && state.stage.view === 'stage'), asking, toolbox: givenCount(task), outputs: unseen };
    const usesTabs = state.page.classList.contains('uses-tabs');
    const tabsKey = JSON.stringify([resolveLocale(), shown, usesTabs, state.stage.tab, state.stage.view, badges, Boolean(state.stage.lit)]);
    state.tabs = () => viewTabs(state.stage, shown, badges, view => pickView(state.stage, view, false, task, renderTask, () => void refresh()), showTimeline);
    const tools = state.owner?.headerTools;
    const toolsKey = usesTabs ? 'hidden' : tabsKey;
    if (tools && tools.dataset.toolsKey !== toolsKey) {
        tools.dataset.toolsKey = toolsKey;
        tools.replaceChildren(...(usesTabs ? [] : [sideSwitch(state.stage, shown, badges,
            view => pickView(state.stage, view, shown, task, renderTask, () => void refresh()))]));
    }
    const canUndoAll = taskResults(task).canvas.some(result => state.entries.has(result.activity) && canUndo(app, state.entries.get(result.activity)));
    drawTaskHead(view.header, task, { summary, status, entries: state.entries, refresh: () => void refresh(), tabs: state.tabs, tabsKey,
        back: () => { state.narrowView = 'list'; layout(); }, showCanvas: () => state.owner?.close?.(), actions: taskActions(task),
        canUndoAll, undoAll: () => undoAll(task), open: (id) => { state.pinned = true; void select(id); } });

    drawFlowMap(view.flow, task, stepId => scrollToStep(view.timeline, stepId));
    drawOutputsLine(view.made, task, () => showOnStage('results'));

    // Numbered in the order they happened, so the timeline reads 1, 2, 3 from the top.
    const items = groupSteps(task.steps);
    const rows = items.map((item, at) => {
        if (item.type === 'looks') return { key: JSON.stringify(['looks', at, item.steps]), make: () => looksRow(item.steps, at + 1) };
        if (item.type === 'step') return { key: JSON.stringify(['step', at, item.step, undoable(item.step)]), make: () => stepRow(item.step, at + 1) };
        const live = at === items.length - 1 && !task.ended; // the AI may still add to it
        return { key: JSON.stringify(['chain', at, item.steps, item.steps.map(undoable), live]),
            make: () => chainRow(item.steps, at + 1, { entries: state.entries, stepRow, changed: renderTask, live }) };
    });
    state.numbers = new Map(items.flatMap((item, at) => (item.type === 'step' ? [item.step] : item.steps).map(step => [step.id, at + 1])));
    // A task the user started waits for an AI: how to get one on it (what they sent meanwhile is drawn there).
    const preparing = Boolean(task.waiting) && items.every(item => item.type === 'step' && item.step.kind === 'user');
    if (preparing) {
        const connected = state.tasks.some(item => item.client);
        rows.splice(0, rows.length, { key: JSON.stringify(['waiting', task.title, task.steps, task.about, connected]), make: () => waitingView(task, {
            connected, ready: items.map((item, at) => stepRow(item.step, at + 1)), onPickStarter: id => openAiStarter(state.owner, id),
        }) });
    } else {
        if (task.about?.length) {
            rows.unshift({ key: JSON.stringify(['about', task.about]), make: () => aboutStrip(task.about, task.private === true) });
        }
        if (!items.length) rows.push({ key: 'empty', make: () => el('div', 'anomalous-ai-empty-task', t('aiNoSteps')) });
    }
    const timelineChanged = syncRows(view.timeline, rows);
    updateMessageBox(view.message, Boolean(task.ended), preparing ? 'waiting' : status);
    view.now.update(task, { refresh: () => void refresh(), showStep: id => scrollToStep(view.timeline, id), stuck: () => openStuck(state.task, state.entries, () => void refresh()),
        openStage: () => pickView(state.stage, 'stage', false, task, renderTask, () => void refresh()) });
    view.timeline.classList.toggle('is-waiting', preparing);
    // Opened, at its newest step (a page being prepared, at its top); leave unchanged timelines untouched during scroll.
    if (!view.newest.jumping) {
        if (fresh || (timelineChanged && keepBottom)) box.scrollTop = fresh && preparing ? 0 : box.scrollHeight;
        else if (timelineChanged && !keepBottom && Math.abs(box.scrollTop - keepTop) > 1) box.scrollTop = keepTop;
    }
    view.newest.arrived((task.steps || []).slice(view.seen).filter(step => step.kind !== 'user').length);
    view.seen = (task.steps || []).length;
    drawStage(task, news.arrived, tabsKey);
}

/** The side column beside the timeline: the view picked (ui_ai_side_views.js). */
function drawStage(task, arrived = null, tabsKey = '') {
    const box = state.page?.querySelector('.anomalous-ai-stage');
    if (!box) return;
    const hadStage = state.page.classList.contains('has-stage');
    const willHaveStage = sideShown(state.stage, task);
    state.page.classList.toggle('has-stage', willHaveStage);
    drawSide(box, task, state.stage, {
        taskId: task.id,
        owner: state.owner,
        openPicture: (url, video) => state.owner?.showGalleryViewer?.(url, video),
        openModel,
        locateNode: id => locateNode(id, null),
        stepOf: id => task.steps.find(item => item.id === id),
        changed: () => void refresh(),
        numberOf: id => state.numbers.get(id) || '',
        showCanvas: () => state.owner?.close?.(),
        close: () => {
            state.stage.hidden = true;
            state.stage.tab = 'timeline';
            renderTask();
        },
        tabs: state.tabs,
        tabsKey,
    }, arrived);
    const shows = state.page.classList.contains('uses-tabs') && willHaveStage && state.stage.tab === 'stage'; // a narrow window's tab
    if (hadStage !== willHaveStage || state.page.classList.contains('shows-stage') !== shows) layout();
}

/** "Panels & results" brought to panel `panelId`, or to the results with 'results'. */
function showOnStage(panelId) {
    if (!state.task) return;
    focusPanel(state.stage, panelId);
    renderTask();
}

/** New task: the user starts one; the next AI app that calls takes it over. What it is for is said on its page. */
/** A new task waiting for the AI; with `from` (a task), one going on from that one, private as it is. */
async function newTask(from = null) {
    try {
        const response = await fetch('/anomalous/ai_tasks', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: '', ...(typeof from?.id === 'string' ? { from: from.id } : {}) }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
        closeComposer();
        state.selected = data.task.id;
        state.pinned = false;
        state.narrowView = 'task';
        await refresh();
    } catch (error) {
        await anomalousAlert(error.message);
    }
}

function showTimeline() {
    state.stage.tab = 'timeline';
    renderTask();
}

/** The title bar's list button: folds or shows the task list (in a narrow window, goes to it and back). */
function toggleTasks() {
    if (state.page?.classList.contains('is-narrow')) {
        state.narrowView = state.narrowView === 'list' && state.selected ? 'task' : 'list';
        return layout();
    }
    const folded = !state.tasksCollapsed;
    state.tasksCollapsed = folded;
    try { localStorage.setItem(COLLAPSED_KEY, folded ? '1' : '0'); } catch (_) { /* this viewer's convenience */ }
    layout();
}

/** Which canvas changes of a step can be undone now (part of when its row is drawn again). */
function undoable(step) {
    return (step.results || []).filter(result => result.type === 'canvas')
        .map(result => [state.entries.get(result.activity) || null, state.entries.has(result.activity) && canUndo(app, state.entries.get(result.activity))]);
}

function showTask(task, entries) {
    state.task = task;
    shared.entries = state.entries = entries;
    shared.taskId = task?.id || null;
    renderTask();
}

/** Task `id` as the server has it now, drawn; then again once the activity entries it lacked came. */
async function showRead(id, request, otherwise) {
    const current = () => state.selected === id && request === state.request;
    const task = await readTask(id).catch(() => otherwise);
    if (!current()) return;
    showTask(task, task ? keptEntries(task, state.entries) : new Map());
    const entries = task ? await missingEntries(task, state.entries).catch(() => null) : null;
    if (entries && current()) showTask(task, entries);
}

async function select(id) {
    closeComposer();
    const request = ++state.request;
    state.selected = id;
    state.narrowView = 'task';
    renderList(state.page.querySelector('.anomalous-ai-tasks'));
    layout();
    // A task read before shows at once; what changed since follows.
    const known = keptTask(id);
    if (known) showTask(known, keptEntries(known, state.entries));
    await showRead(id, request, known);
}

/** Pictures on the AI page can be marked for the task shown (ui_ai_marker.js). */
setMarker(image => state.task && openMarker(image, state.task.id, () => void refresh(), { secret: Boolean(state.task.private) }));

/** The materials part and the picker get the task's message box from here, once the page is first drawn (an import cycle with ui_ai_toolbox.js). */
let connected = false;
function connectSideOnce() {
    if (connected) return;
    connected = true;
    connectSide({ task: () => state.task, message: () => state.view?.message, owner: () => state.owner });
}

// ---------------------------------------------------------------- the page

function layout() {
    const page = state.page;
    if (!page) return;
    const width = page.clientWidth;
    const narrow = width > 0 && width < NARROW_PX;
    const folded = state.tasksCollapsed && !narrow;
    page.classList.toggle('is-narrow', narrow);
    page.classList.toggle('is-short', page.clientHeight > 0 && page.clientHeight < SHORT_PX);
    const hasRight = Boolean(state.selected || state.composer);
    page.classList.toggle('shows-task', narrow && state.narrowView === 'task' && hasRight);
    page.classList.toggle('peeks', narrow && state.narrowView !== 'task' && hasRight); // the list over the task
    page.classList.toggle('tasks-collapsed', folded);
    // Three columns when there is room; else the timeline and the stage take turns behind tabs.
    const room = width - (narrow || folded ? 0 : 260);
    const noRoom = narrow || room < sideWidth() + TIMELINE_MIN;
    const tabbed = page.classList.contains('has-stage') && noRoom;
    const changed = page.classList.contains('uses-tabs') !== noRoom;
    page.classList.toggle('uses-tabs', noRoom);
    page.classList.toggle('is-tabbed', tabbed);
    page.classList.toggle('shows-stage', tabbed && state.stage.tab === 'stage');
    if (changed && state.task && !state.composer) renderTask();
}

async function refresh() {
    if (!state.page) return;
    const request = ++state.request;
    const tasks = await fetchTasks().catch(() => null);
    if (!tasks || !state.page || request !== state.request) return;
    state.tasks = tasks;
    if (!tasks.length && !state.composer) {
        if (!state.page.classList.contains('is-empty') || state.page.dataset.emptyLang !== resolveLocale()) {
            state.page.dataset.emptyLang = resolveLocale();
            state.page.replaceChildren(welcomePage(newTask, id => openAiStarter(state.owner, id)), state.bar);
            state.page.classList.add('is-empty');
        }
        clearHeaderTools();
        return;
    }
    if (state.page.classList.contains('is-empty') || !state.page.querySelector('.anomalous-ai-tasks')) {
        state.page.classList.remove('is-empty');
        delete state.page.dataset.emptyLang;
        const scrim = button('anomalous-ai-scrim', '', () => { state.narrowView = 'task'; layout(); });
        scrim.title = t('aiBackToTask');
        state.page.replaceChildren(el('aside', 'anomalous-ai-tasks'), el('section', 'anomalous-ai-task'), el('section', 'anomalous-ai-stage'), scrim, state.bar);
    }
    if (state.composer) {
        renderList(state.page.querySelector('.anomalous-ai-tasks'));
        const live = state.page.querySelector('.anomalous-ai-task > .anomalous-ai-composer');
        if (!live || live.dataset.composerKey !== String(state.composer.key)) {
            renderTask();
            layout();
        }
        return;
    }
    // The newest task while the AI works on it, unless the user picked another one.
    const follow = !state.pinned && !tasks[0].ended && tasks[0].id !== state.selected
        && (tasks[0].live || tasks[0].started > (state.task?.started || 0));
    if (follow || !tasks.some(task => task.id === state.selected)) {
        state.selected = tasks[0].id;
        state.pinned = false;
        state.task = null;
    }
    renderList(state.page.querySelector('.anomalous-ai-tasks'));
    await showRead(state.selected, request, state.task?.id === state.selected ? state.task : null); // a failed read keeps what shows
    layout();
}

// Poll only while this view is visible and scroll has settled: reconnects and missed events must not freeze status or jank scroll.
let pollTimer = null;
function pollVisible(delay = 5000) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
        if (document.hidden || !state.page?.isConnected || !visible()
            || !state.owner?.modal?.classList.contains('visible') || state.owner.currentShellPage?.() !== 'ai') return;
        if (state.scrollWatch?.isScrolling()) {
            state.deferredPoll = true;
            return;
        }
        try { await refresh(); } finally { pollVisible(); }
    }, delay);
}

/** The whole page into `panel`. */
export function renderAiWorkbench(owner, panel) {
    connectSideOnce();
    if (state.language !== resolveLocale()) { // shown again in another language: the parts kept between redraws go
        state.language = resolveLocale();
        state.view = null;
        if (state.composer) state.composer = { ...state.composer, key: ++composerSeq };
        state.page?.querySelectorAll('[data-key], [data-panel-key], [data-head-key], [data-flow-key], [data-list-key], [data-status-key], [data-empty-key]').forEach((node) => {
            delete node.dataset.key;
            delete node.dataset.panelKey;
            delete node.dataset.headKey;
            delete node.dataset.flowKey;
            delete node.dataset.listKey;
            delete node.dataset.statusKey;
            delete node.dataset.emptyKey;
        });
    }
    state.owner = owner;
    shared.owner = owner;
    state.panel = panel;
    state.bar ||= compareBar();
    if (!state.page || state.page.parentNode !== panel) {
        state.observer?.disconnect();
        state.scrollWatch?.reset();
        state.deferredPoll = false;
        state.page = el('div', 'anomalous-ai');
        state.scrollWatch = watchScrollIdle(state.page, () => {
            if (!state.deferredPoll) return;
            state.deferredPoll = false;
            pollVisible(0);
        }, SCROLL_IDLE_MS);
        panel.replaceChildren(state.page);
        if (typeof ResizeObserver === 'function') {
            state.observer = new ResizeObserver(layout);
            state.observer.observe(state.page);
        }
    }
    owner.headerLeadTools?.replaceChildren(listToggle(state.page, toggleTasks));
    owner.railNews?.('ai', false);
    hidePanelToast();
    if (state.composer && state.page.querySelector('.anomalous-ai-task')) {
        renderTask();
        layout();
    }
    void refresh().then(() => aiTourOnce(state.page)); // a newcomer's tour, once (ui_ai_tour.js)
    pollVisible();
}

/** Once: the server's "anomalous.ai_task" event refreshes the page, the home list and the rail's dot. */
export function watchAiTasks(owner) {
    state.owner = owner;
    shared.owner = owner;
    owner.openAiTask = id => openAiTask(owner, id); // for the canvas card (ui_ai_float.js), which does not import this page
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollVisible(); });
    api.addEventListener('anomalous.ai_task', (event) => {
        const detail = event?.detail || {};
        const onPage = () => owner.modal?.classList.contains('visible') && owner.currentShellPage?.() === 'ai' && visible();
        // A run's progress only moves its bar (every couple of seconds while it runs): no refetch.
        if (detail.progress) {
            const step = state.task?.id === detail.id && state.task.steps.find(item => item.id === detail.progress.step);
            if (step) step.progress = detail.progress;
            if (onPage() && step) {
                updateRunProgress(state.page, detail.progress);
                state.view?.header.querySelector('.anomalous-ai-execution')?.replaceWith(executionStatus(state.task, refresh));
                state.view?.now.update(state.task); // the strip over the message box says the same
            }
            return;
        }
        const elsewhere = owner.modal?.classList.contains('visible') && !onPage(); // shut: the canvas card says it (ui_ai_float.js)
        if (detail.panel && elsewhere) panelToast(owner, String(detail.panel), Boolean(detail.asks));
        else if (detail.gate && elsewhere) panelToast(owner, t(`aiGateQ_${detail.gate}`), true);
        clearTimeout(state.refreshTimer);
        state.refreshTimer = setTimeout(() => {
            if (!onPage()) {
                owner.railNews?.('ai', true);
                if (owner.currentShellPage?.() === 'home') owner.onActivityRecorded?.();
            } else if (state.scrollWatch?.isScrolling()) {
                state.deferredPoll = true;
            } else {
                void refresh();
            }
        }, 300);
    });
}

/** Opens task `id` on the AI page (from the activity log, the home page, the canvas card). */
export function openAiTask(owner, id, newest = null) {
    closeComposer();
    state.selected = id;
    state.pinned = id !== newest;
    state.narrowView = 'task';
    owner.show({ page: 'ai' }); // AMB's window may be shut (the canvas card): it opens straight on this task
}

/** Opens the spacious in-workbench starter workspace for `starterId` directly on the AI page. */
export function openAiStarter(owner, starterId, data = null) {
    closeComposer();
    state.composer = { key: ++composerSeq, id: starterId, data: data || fetch('/anomalous/ai_starters').then(r => (r.ok ? r.json() : null)).catch(() => null) };
    state.narrowView = 'task';
    owner.goTo('ai');
}

/** The home page's short list (ui_ai_recent.js); a row opens its task here. */
export function renderRecentAiTasks(owner, container) {
    drawRecentAiTasks(owner, container, {
        fetchTasks: () => fetchTasks(RECENT_COUNT),
        open: (summary, newest) => openAiTask(owner, summary.id, newest),
    });
}

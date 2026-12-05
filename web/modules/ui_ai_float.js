/**
 * The AI's card over the canvas (画布悬浮挂牌): while AMB's window is shut and an AI works on a task, a
 * small card at the top of the canvas, in its panel like the saves bar and the job sheet's card, so the
 * user watches the nodes change. Its head: the task's dot and name, "message the AI", Pause
 * (ui_ai_halt.js), fold into a line, the full workbench, and × (the card goes, the AI goes on). Under
 * it the tag (ui_ai_float_parts.js): what goes on, the first open question, the line to the AI.
 * Where the browser can, one button puts it in a desktop window on top of every app, and back
 * (ui_ai_float_pip.js); there it is drawn the same and the window's own frame moves it. The review
 * console (ui_review_console.js) rehearses it on made-up tasks (setAiFloatPreview): what is pressed then
 * goes to the console, never to the server, and nothing is kept in the browser.
 * With no task to show yet, or after its head's "New task", the card is the start made small
 * (ui_ai_float_start.js): a task begins right there, on the canvas or in the desktop window over the AI
 * app, and the card follows it from its first word (startAiFloat; the co-pilot's start folds into it).
 * A task just made goes to the desktop window from the press that made it, its line for the AI copied
 * (deskFirst, ui_ai_handoff.js startTask): the first step needs no trip between windows. The card's
 * pictures (the results row, a pick among pictures, a viewer) stay on it (ui_ai_float_pics.js); back on
 * the canvas from the desktop window, a bar under the head leads there again in one press.
 * Dragged by its head (kept in this browser), put back at the top by a double-click on it. When it
 * shows and which task it follows: ai_float_state.js. It never opens AMB's window by itself:
 * `getBrowser()` only when the user asks for the workbench, whose opening hides the card
 * (setAiFloatBrowserOpen, browser.js); its closing brings the card back for a task at work. The page's
 * "anomalous.ai_task" event drives it: steps are read again (one read for a burst), a run's progress
 * only moves its bar.
 */

import { api } from '../../../scripts/api.js';
import { resolveLocale, translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { fetchTasks, readTask } from './ai_task_cache.js';
import { canHalt, pauseTask } from './ui_ai_halt.js';
import { hasDraft, hidePanelToast } from './ui_ai_panel.js';
import { askView, brief, copyHandLine, floatTool, headBrief, lineKey, lineView, sayView } from './ui_ai_float_parts.js';
import { startView } from './ui_ai_float_start.js';
import { badgeIcon, deskButtons, startHead, taskHead } from './ui_ai_float_head.js';
import { newestPictures, openViewer, shotsKey, shotsView } from './ui_ai_float_pics.js';
import { dragFloat, placeFloat } from './ui_ai_float_drag.js';
import { clearDeskNudge, deskBackBar, deskNudge, registerDeskSurface } from './ui_ai_desk_nudge.js';
import { closeDesktopPip, focusOpenerWindow, isDesktopPipOpen, openDesktopPip, supportsDesktopPip } from './ui_ai_float_pip.js';
import {
    attentionKeys, dismissFloat, floatState, floatTone, floatWakeIn, hasNewAttention, isTaskActive,
    liftDismissal, parseFloatPosition, pickFloatAsk, pickTracked, shouldAutoShowOnBoot, shouldShowFloat,
} from './ai_float_state.js';

const POS_KEY = 'anomalous_ai_float_pos';
const FOLD_KEY = 'anomalous_ai_float_folded';
const READ_MS = 250; // steps come in bursts: one read for them

const state = {
    browser: () => null,
    task: null,        // the task followed, as last read
    pinned: null,      // the task the user put on the canvas from the workbench
    dismissed: null,   // the user's × (ai_float_state.js dismissFloat)
    watching: null,    // the task the card showed while it went on: its end shows once
    keys: { id: null, list: [] }, // what waited on the user at the last draw: something new unfolds the card
    browserOpen: false,
    copilotOpen: false, // the co-pilot beside the canvas shows the task (ui_copilot.js): the card is its folded self
    heard: false,      // an AI task event came since the page loaded: AMB's closing looks again
    folded: false,
    starting: false,   // the card is the start (ui_ai_float_start.js): a new task begins on it
    startDraft: '',    // the words typed into the start so far
    copied: new Set(), // tasks whose line for the AI was copied as they began: the card says so
    backFromDesk: false, // the desktop window came back to the canvas: a bar leads there again
    pos: null,         // where the user dragged it in the canvas, or null: the top middle
    sayOpen: false,
    says: new Map(),   // task id -> the line to the AI half typed
    pending: new Set(),
    readTimer: 0,
    wakeTimer: 0,
    drawOnClose: false,
    stopDrag: null,
    resize: null,
    preview: null,     // the review console's rehearsal: { task, onAction, onDismiss }
    real: null,        // what the rehearsal set aside, put back when it ends
};
let card = null;
let beforeWorkbenchFloat = null;
const previewId = id => String(id || '').startsWith('preview_');
const previewTask = task => Boolean(task?._preview || previewId(task?.id));

function stored(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

function store(key, value) {
    if (state.preview || previewTask(state.task)) return; // a rehearsal keeps nothing
    try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
    } catch { /* this viewer's convenience */ }
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

// ---------------------------------------------------------------- the card in the canvas

function mount() {
    if (!card) {
        card = el('div', 'anomalous-ai-float');
        card.id = 'anomalous-ai-float'; // an anomalous- id: Ctrl+Enter typed here is not ComfyUI's run (ui_key_guard.js)
        card.setAttribute('role', 'region');
        card.addEventListener('keydown', (event) => {
            if (event.target.matches?.('input, textarea')) event.stopPropagation(); // typing here is not the canvas's shortcuts
        });
        card.addEventListener('pointerdown', startDrag);
        card.addEventListener('dblclick', (event) => { // held by the drag, the card itself is its target: what is under the pointer says
            if (isDesktopPipOpen()) return;
            const spot = document.elementFromPoint(event.clientX, event.clientY);
            if (!spot?.closest('.anomalous-ai-float-head') || spot.closest('button, input')) return;
            state.pos = null;
            store(POS_KEY, null);
            place();
        });
    }
    card.setAttribute('aria-label', t('aiFloatLabel'));
    if (isDesktopPipOpen()) return; // in its desktop window, where the window's frame places it
    const home = document.querySelector('.graph-canvas-panel') || document.body;
    if (card.parentElement !== home) home.append(card);
    if (!state.resize && typeof ResizeObserver === 'function') {
        state.resize = new ResizeObserver(() => place()); // the canvas resized, or the card grew: still inside
        state.resize.observe(home);
        state.resize.observe(card);
    }
}

function hide() {
    clearTimeout(state.wakeTimer);
    state.stopDrag?.();
    state.resize?.disconnect();
    state.resize = null;
    if (isDesktopPipOpen()) closeDesktopPip({ suppressReturn: true }); // no empty desktop window left behind
    if (card?.querySelector('.anomalous-ai-desk-nudge')) clearDeskNudge();
    state.backFromDesk = false; // what shows the task now has its own way to the desktop window
    card?.remove();
}

/** The dragged place, kept inside the canvas; none: the top middle (the CSS). */
function place() {
    if (card?.isConnected && !isDesktopPipOpen()) placeFloat(card, state.pos);
}

function startDrag(event) {
    if (isDesktopPipOpen() || event.button !== 0 || !event.target.closest('.anomalous-ai-float-head') || event.target.closest('button, input')) return;
    state.stopDrag = dragFloat(card, event, {
        move: (pos) => { state.pos = pos; place(); },
        end: (moved) => {
            state.stopDrag = null;
            if (!moved || !card) return;
            state.pos = { left: parseFloat(card.style.left) || 0, top: parseFloat(card.style.top) || 0 }; // where it stands, inside
            store(POS_KEY, JSON.stringify(state.pos));
        },
    });
}

// ---------------------------------------------------------------- drawing it

/** The task the card shows: the rehearsal's while one runs, else the one followed. */
const shownTask = () => state.preview?.task || state.task;

/** In a rehearsal, what a press on the card does goes to the console (never to the server); null outside one. */
const rehearsal = () => (state.preview ? action => state.preview?.onAction?.(action) : null);

/** The window's desktop button, as both heads draw it. */
const deskOn = () => ({ desktop: isDesktopPipOpen(), toDesk: () => void popOut(), toCanvas: () => closeDesktopPip() });

function headView(task, view) {
    const act = rehearsal();
    const pause = !canHalt(task) ? null : act ? () => act({ type: 'pause' }) : () => void pauseTask(task, () => readAgain(task.id));
    return taskHead(task, view, { ...deskOn(), folded: state.folded, sayOpen: state.sayOpen, rehearsing: Boolean(state.preview), pause,
        say: () => toggleSay(), start: () => toStart(), fold: () => setFolded(!state.folded), open: () => openWorkbench(task), close: dismiss });
}

/** Back on the canvas from the desktop window: a bar under the head, "Back to the desktop window" (ui_ai_desk_nudge.js). */
function backBar() {
    const bar = card.querySelector(':scope > .anomalous-ai-desk-back');
    const want = state.backFromDesk && !state.folded && !isDesktopPipOpen() && supportsDesktopPip();
    if (want && bar?.dataset.lang === resolveLocale()) return;
    bar?.remove();
    if (want) card.querySelector(':scope > .anomalous-ai-float-head').after(deskBackBar(() => void popOut(), () => { state.backFromDesk = false; draw(); }));
}

/** Draws the start into the card: the head and the start's body take the place of the task's. */
function renderStart() {
    mount();
    card.classList.remove('is-folded', 'is-live');
    card.classList.add('is-start');
    const desktop = isDesktopPipOpen();
    if (desktop) card.ownerDocument.title = t('copilotNewTask');
    const back = state.task && !previewTask(state.task) ? state.task : null;
    const key = JSON.stringify([resolveLocale(), 'start', desktop, back?.id, back && taskTitle(back)]);
    let head = card.querySelector(':scope > .anomalous-ai-float-head');
    if (head?.dataset.key !== key) {
        // The window's buttons as the task's head keeps them: desktop window, bigger (the co-pilot's start), close.
        const fresh = startHead([...deskButtons(deskOn()), floatTool('expand', t('aiFloatOpen'), () => void openStartBeside(), { title: t('aiFloatOpenTip') }),
            floatTool('close', t('aiFloatClose'), dismiss)]);
        fresh.dataset.key = key;
        if (head) head.replaceWith(fresh);
        else card.prepend(fresh);
        card.querySelector(':scope > .anomalous-ai-float-start')?.remove(); // the language or the way back changed
    }
    card.querySelector(':scope > .anomalous-ai-float-tag')?.setAttribute('hidden', '');
    if (!card.querySelector(':scope > .anomalous-ai-float-start')) {
        card.querySelector(':scope > .anomalous-ai-float-head').after(startView({
            draft: state.startDraft, setDraft: (text) => { state.startDraft = text; }, started,
            back: back && { title: taskTitle(back), go: () => { state.starting = false; draw(); } },
        }));
    }
    backBar();
    place();
}

/** The task just made on the start: the card follows it in the desktop window (taken there now from the canvas), its line copied. */
async function started(task) {
    Object.assign(state, { starting: false, startDraft: '', task, pinned: task.id, watching: task.id, dismissed: null, sayOpen: false });
    if (isDesktopPipOpen()) await noteCopied(task, card.ownerDocument);
    else if (await deskFirst(task)) return;
    draw();
    readAgain(task.id);
}

/** Copies `task`'s line for the AI through `doc`'s window (the one with the focus) and remembers that it did. */
async function noteCopied(task, doc) {
    if ((await copyHandLine(task, doc)).ok) state.copied.add(task.id);
}

/** The head's "New task": the card becomes the start, where it is. */
function toStart() {
    state.starting = true;
    state.sayOpen = false;
    draw();
    card?.querySelector('.anomalous-ai-float-start-input')?.focus();
}

/** The start's "bigger": the co-pilot's start beside the canvas, with the words typed so far, in ComfyUI's own window. */
async function openStartBeside() {
    const draft = state.startDraft;
    toComfyWindow();
    state.starting = false;
    hide();
    const { openCopilot } = await import('./ui_copilot.js'); // it imports this card: loaded when used
    void openCopilot(null, { draft });
}

/** The head's message button is lit while the line is open or holds words. */
function markSaying(task) {
    card?.querySelector('.anomalous-ai-float-btn.is-say')?.classList.toggle('is-on', state.sayOpen || state.says.has(task.id));
}

/** Puts `make()` into `holder` when `key` changed; returns what is there. */
function settle(holder, key, make) {
    if (holder.dataset.key !== key) {
        holder.dataset.key = key;
        holder.replaceChildren(...[make()].filter(Boolean));
    }
    return holder.firstElementChild;
}

function render(task, view) {
    const tone = floatTone(task);
    const iconName = badgeIcon(view);
    const desktop = isDesktopPipOpen();
    mount();
    card.classList.remove('is-start');
    card.querySelector(':scope > .anomalous-ai-float-start')?.remove();
    card.classList.toggle('is-folded', state.folded);
    card.classList.toggle('is-live', tone === 'running' || tone === 'tool');
    let accent = card.querySelector(':scope > .anomalous-ai-float-accent');
    if (!accent) {
        accent = el('div', 'anomalous-ai-float-accent');
        accent.setAttribute('aria-hidden', 'true');
        card.prepend(accent);
    }
    let head = card.querySelector(':scope > .anomalous-ai-float-head');
    const headKey = JSON.stringify([resolveLocale(), task.id, taskTitle(task), state.folded, Boolean(task.ended), canHalt(task), state.sayOpen, desktop, iconName]);
    if (desktop) card.ownerDocument.title = taskTitle(task); // the desktop window's name follows the task and the language
    if (!head || head.dataset.key !== headKey) {
        const fresh = headView(task, view);
        fresh.dataset.key = headKey;
        if (head) head.replaceWith(fresh);
        else accent.after(fresh);
        head = fresh;
    }
    head.querySelector('.anomalous-ai-float-badge').className = `anomalous-ai-float-badge is-${tone}`;
    const briefEl = head.querySelector('.anomalous-ai-float-brief');
    briefEl.className = `anomalous-ai-float-brief is-${tone}`;
    briefEl.textContent = state.folded ? brief(view) : headBrief(view);
    markSaying(task);
    let tag = card.querySelector(':scope > .anomalous-ai-float-tag');
    if (!tag) {
        tag = el('div', 'anomalous-ai-float-tag');
        tag.append(...['now', 'shots-holder', 'asks', 'sayer'].map(name => el('div', `anomalous-ai-float-${name}`)));
        card.append(tag);
    }
    tag.hidden = state.folded;
    if (!state.folded) {
        const [now, shots, asks, sayer] = tag.children;
        const act = rehearsal();
        const copied = state.copied.has(task.id);
        const look = (images, image, options) => openViewer(card, images, image, options);
        const all = newestPictures(task);
        const ctx = { open: () => openWorkbench(task), refresh: act ? draw : () => readAgain(task.id), closeSay: () => toggleSay(false),
            says: state.says, saying: () => markSaying(task), previewAction: act, toDesk: !desktop && supportsDesktopPip() ? () => void popOut() : null,
            copied, view: look, viewAll: all.length ? () => look(all, all[0]) : null };
        settle(now, lineKey(task, view) + desktop + copied, () => lineView(task, view, ctx))?.update?.(view.step);
        const ask = pickFloatAsk(task, (step, block) => hasDraft(task.id, step.id, block.id));
        const picking = ask?.inline === 'picks'; // the pick holds the pictures then
        settle(shots, picking ? '' : shotsKey(task), () => !picking && shotsView(task, ctx));
        settle(asks, ask ? JSON.stringify([resolveLocale(), task.id, ask.step.id, ask.block, ask.inline, ask.more]) : '', () => ask && askView(task, ask, ctx)); // the block: its words too
        const saying = state.sayOpen && !task.ended;
        settle(sayer, saying ? JSON.stringify([resolveLocale(), task.id]) : '', () => saying && sayView(task, ctx));
    }
    backBar();
    place();
}

// ---------------------------------------------------------------- when it shows

function draw() {
    clearTimeout(state.wakeTimer);
    if (state.starting && !state.preview) return void (state.browserOpen || state.copilotOpen ? hide() : renderStart());
    const task = shownTask();
    state.dismissed = liftDismissal(state.dismissed, task);
    const show = shouldShowFloat({ task, browserOpen: state.browserOpen || state.copilotOpen, pinnedTaskId: state.pinned, dismissed: state.dismissed, watching: state.watching });
    if (!show) return void hide();
    if (!task.ended && !task.chat_only) state.watching = task.id; // one in an AI app's chat goes with its gate
    if (state.folded && hasNewAttention(state.keys.id === task.id ? state.keys.list : [], task)) setFolded(false, false); // something new to decide: in reach
    state.keys = { id: task.id, list: attentionKeys(task) };
    if (task.ended) state.sayOpen = false;
    hidePanelToast(); // a toast left from AMB's window on another page: the card says it now
    render(task, floatState(task));
    const wake = floatWakeIn(task);
    if (wake) state.wakeTimer = setTimeout(draw, wake * 1000);
}

function readAgain(id) {
    readTask(id).then((task) => {
        if (!task || (previewTask(task) && state.pinned !== id)) return;
        state.task = pickTracked(state.task, task, { pinnedTaskId: state.pinned });
        draw();
    }).catch(() => { /* the next event reads it again */ });
}

function setFolded(folded, redraw = true) {
    state.folded = folded;
    store(FOLD_KEY, folded ? '1' : '0');
    if (redraw) draw();
}

function toggleSay(open = !state.sayOpen) {
    state.sayOpen = open;
    draw();
    if (open) card?.querySelector('.anomalous-ai-float-say .anomalous-ai-float-field')?.focus();
}

/** ×: the card goes until the task asks something new; the AI goes on. */
function dismiss() {
    state.starting = false;
    state.dismissed = dismissFloat(shownTask());
    state.pinned = null;
    state.watching = null;
    state.sayOpen = false;
    hide();
    state.preview?.onDismiss?.();
}

/** The card in a desktop window over every app (from the click: the browser asks for one), unfolded so the tag
 * shows. Resolves whether it went there; `onBack()` after it came back to the canvas when that window closed. */
async function popOut({ onBack } = {}) {
    if (state.folded) setFolded(false);
    if (!card?.isConnected) draw(); // just floated from the co-pilot: on the canvas first
    if (!card?.isConnected) return false;
    state.stopDrag?.();
    state.resize?.disconnect(); // the window's frame sizes it now
    state.resize = null;
    const title = state.starting ? t('copilotNewTask') : taskTitle(shownTask());
    // Back on the canvas, `onBack` hears which task the card shows by then (null: still the start).
    const back = () => {
        state.backFromDesk = true;
        draw();
        onBack?.(state.starting ? null : state.task?.id || null);
    };
    const opened = await openDesktopPip(card, { title, onReturn: back });
    if (opened) state.backFromDesk = false;
    draw(); // in its window, or still on the canvas when the browser gave none
    if (opened && state.starting) card.querySelector('.anomalous-ai-float-start-input')?.focus();
    return opened;
}

/** From the desktop window back to ComfyUI's own window: that window closes and ComfyUI's comes forward. */
function toComfyWindow() {
    if (!isDesktopPipOpen()) return;
    closeDesktopPip({ suppressReturn: true });
    focusOpenerWindow();
}

/** The full workbench on this task (AMB's window opens on the AI page; the card steps back), in ComfyUI's own window. */
function openWorkbench(task) {
    toComfyWindow();
    if (state.preview) { // a rehearsal's task is not on the server: the AI page alone
        state.browser?.()?.show?.({ page: 'ai' });
        state.preview?.onAction?.({ type: 'open_workbench' });
        return;
    }
    state.browser?.()?.openAiTask?.(task.id);
}

function heard(event) {
    const detail = event?.detail || {};
    if (!detail.id) return;
    state.heard = true;
    if (state.preview) return; // a rehearsal holds the card: the real task is read again when it ends
    if (detail.progress) {
        const step = state.task?.id === detail.id && (state.task.steps || []).find(item => item.id === detail.progress.step);
        if (!step) return;
        step.progress = detail.progress;
        if (card?.isConnected) draw();
        return;
    }
    if (state.browserOpen || state.copilotOpen) return; // the window or the co-pilot shows it; their closing looks again
    state.pending.add(detail.id);
    clearTimeout(state.readTimer);
    state.readTimer = setTimeout(() => {
        const ids = [...state.pending];
        state.pending.clear();
        ids.forEach(id => readAgain(id));
    }, READ_MS);
}

/** AMB's window closed: the task put on the canvas, the one followed, or the newest at work. */
async function lookAgain() {
    if (state.preview) return;
    const [newest] = await fetchTasks(1).catch(() => []);
    const ids = new Set([state.pinned, state.task?.id, !previewTask(newest) && shouldAutoShowOnBoot(newest) ? newest.id : null].filter(Boolean));
    for (const id of ids) {
        const task = await readTask(id).catch(() => null);
        if (state.browserOpen || state.copilotOpen || state.preview) return;
        if (task && (!previewTask(task) || state.pinned === id)) state.task = pickTracked(state.task, task, { pinnedTaskId: state.pinned });
    }
    draw();
}

/** The page loaded: the card only for a newest task at work or asking now; never one that ended. */
async function boot() {
    const [newest] = await fetchTasks(1).catch(() => []);
    if (!shouldAutoShowOnBoot(newest)) return;
    const task = await readTask(newest.id).catch(() => null);
    // ComfyUI draws its canvas's panel after the plugins start: the card waits for it (15 s at most).
    for (let tries = 0; tries < 60 && !document.querySelector('.graph-canvas-panel'); tries++) await new Promise(done => setTimeout(done, 250));
    if (!task || previewTask(task) || state.task || state.preview || !isTaskActive(task)) return;
    state.task = task;
    draw();
}

/** Once, from browser_entry.js: `getBrowser()` gives AMB's window, asked for only when the user wants the workbench. */
export function watchAiFloat(getBrowser) {
    state.browser = getBrowser;
    state.folded = stored(FOLD_KEY) === '1';
    state.pos = parseFloatPosition(stored(POS_KEY));
    api.addEventListener('anomalous.ai_task', heard);
    window.addEventListener('anomalous-language-change', () => { if (card?.isConnected) draw(); });
    // Back from another app with the card on the canvas: a line on it leads to the desktop window (ui_ai_desk_nudge.js).
    registerDeskSurface({ active: () => Boolean(card?.isConnected && !isDesktopPipOpen() && !state.preview && (state.starting || !shownTask()?.ended)),
        show: () => card.querySelector(':scope > .anomalous-ai-float-head').after(deskNudge(() => void popOut(), { button: card.querySelector('.anomalous-ai-float-btn.is-popout') })) });
    void boot();
}

/** The workbench's "float over canvas" on `task`: the card follows it, unfolded, and `closeBrowser()` gives it the canvas. */
export function floatAiTask(task, closeBrowser) {
    if (!task) return;
    if (previewTask(task) && !beforeWorkbenchFloat) {
        const { task, pinned, dismissed, watching, keys, folded, pos, sayOpen } = state;
        beforeWorkbenchFloat = { task, pinned, dismissed, watching, keys, folded, pos, sayOpen };
    }
    state.task = task;
    state.pinned = task.id;
    state.dismissed = null;
    state.watching = task.id; // put here now, by the user: shown even when it ended (the co-pilot folded small)
    setFolded(false, false);
    state.drawOnClose = true;
    closeBrowser?.();
}

/** The co-pilot's Desktop window: the card (floated just before) in a window over every app, from the user's press.
 * Resolves whether it went there; `onBack()` once it comes back by the window's own close or Return to canvas. */
export const popOutAiCard = options => popOut(options);

/**
 * The first step of a task just made (ui_ai_handoff.js startTask, the card's start): its line for the AI copied and
 * its card in the desktop window, from the press that made it, so the user goes straight to the AI app. Resolves
 * whether it is there; false where the browser has no such window or gave none (the co-pilot shows the task then).
 */
export async function deskFirst(task) {
    if (!supportsDesktopPip() || state.preview) return false;
    await noteCopied(task, document); // from ComfyUI's own window, before the desktop window takes the focus
    Object.assign(state, { starting: false, task, pinned: task.id, watching: task.id, dismissed: null, sayOpen: false, drawOnClose: false });
    if (state.copilotOpen) (await import('./ui_copilot.js')).closeCopilot(); // it imports this card: loaded when used
    if (state.browserOpen) state.browser?.()?.close?.();
    if (state.folded) setFolded(false, false);
    draw();
    const opened = isDesktopPipOpen() || await popOut();
    if (opened) readAgain(task.id);
    return opened;
}

/**
 * The card as the start (ui_ai_float_start.js), holding `draft`: the co-pilot's start folded small (its
 * "smaller" and Desktop window). Shown once the co-pilot has stepped back (setAiFloatCopilotOpen(false)).
 */
export function startAiFloat({ draft = '' } = {}) {
    Object.assign(state, { starting: true, startDraft: draft, sayOpen: false, drawOnClose: true });
    draw();
}

/** Drops a task floated during workbench rehearsal and puts the former canvas card back. */
export function dropPreviewFloatTask() {
    const showing = previewTask(state.task);
    if (showing) state.task = null;
    for (const key of ['pinned', 'watching']) if (previewId(state[key])) state[key] = null;
    if (previewId(state.dismissed?.id)) state.dismissed = null;
    if (previewId(state.keys.id)) state.keys = { id: null, list: [] };
    for (const id of state.says.keys()) if (previewId(id)) state.says.delete(id);
    if (beforeWorkbenchFloat) Object.assign(state, beforeWorkbenchFloat, { drawOnClose: false });
    beforeWorkbenchFloat = null;
    if (showing && !state.preview) {
        hide();
        if (!state.browserOpen) void lookAgain();
    }
}

/** AMB's window opened (the card steps back) or closed (it comes back for a task at work); browser.js. */
export function setAiFloatBrowserOpen(open) {
    state.browserOpen = Boolean(open);
    if (state.browserOpen) {
        state.starting = false; // a task starts there now
        state.watching = null; // the window shows the task now: an end seen there is not said again
        hide();
        return;
    }
    if (state.preview) return void draw(); // the rehearsal comes back
    if (state.drawOnClose) {
        state.drawOnClose = false;
        draw();
    }
    if (state.task || state.pinned || state.heard) void lookAgain();
}

/** The co-pilot opened beside the canvas (the card steps back) or folded or closed (it comes back for a task at work); ui_copilot.js. */
export function setAiFloatCopilotOpen(open) {
    state.copilotOpen = Boolean(open);
    if (state.copilotOpen) {
        state.starting = false;
        state.watching = null;
        hide();
        return;
    }
    if (state.browserOpen || state.preview) return;
    if (state.drawOnClose) {
        state.drawOnClose = false;
        draw();
    }
    if (state.task || state.pinned || state.heard) void lookAgain();
}

/**
 * The review console's rehearsal (ui_review_console.js): the card shows `task` (review_scenarios.js) as it
 * would a real one, but a press on it goes to `onAction(action)` and its × to `onDismiss()`, never to the
 * server, and nothing it does is kept in the browser. `resetDismissal`: a new rehearsal starts afresh (no
 * ×, nothing put on the canvas, followed unless it is in an AI app's own chat); false while one goes on.
 * Returns { shown, desktop }: whether the card shows, and whether in the desktop window.
 */
export function setAiFloatPreview(task, { onAction = null, onDismiss = null, resetDismissal = true } = {}) {
    if (!state.real) {
        const { dismissed, pinned, watching, keys, folded, pos } = state;
        state.real = { dismissed, pinned, watching, keys, folded, pos };
    }
    state.preview = { task, onAction, onDismiss };
    if (resetDismissal) Object.assign(state, { dismissed: null, pinned: null, watching: task.chat_only ? null : task.id });
    draw();
    return { shown: Boolean(card?.isConnected), desktop: isDesktopPipOpen() };
}

/** The rehearsal ends: its card goes, with the desktop window, and the real task's card comes back as it was. */
export function clearAiFloatPreview() {
    if (!state.preview) return;
    state.preview = null;
    hide();
    for (const id of [...state.says.keys()]) if (id.startsWith('preview_')) state.says.delete(id);
    Object.assign(state, state.real, { sayOpen: false });
    state.real = null;
    if (state.task || state.pinned || state.heard) void lookAgain();
}

export const isAiFloatPreviewing = () => Boolean(state.preview);

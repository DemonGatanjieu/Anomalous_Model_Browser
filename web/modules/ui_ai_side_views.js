/**
 * The AI workbench's right column shows one of two pages, picked by the switch at the top right of the window (its
 * title bar, on the AI page only): "Panels & results" (ui_ai_side.js: what waits for the user, what the task made,
 * the AI's other panels) and "Materials & ways" (what the task hands its AI, ui_ai_given.js, its "Add materials"
 * and the message box's "+" opening the picker's window, ui_ai_toolbox.js; under it the ready-made ways the AI may
 * use, ui_ai_blocks.js). A run's shape is not a page: it opens under its run step in the timeline (ui_ai_run_map.js).
 * A dot on a page's button says something waits there (a question, a new or changed panel, new results); the
 * materials count is quiet. Picking the page that is shown closes the column. Each page keeps its own pane, so going
 * back finds it as it was. The column is a card of its own beside the timeline; its left edge drags it wider or
 * narrower (kept on this browser, the timeline keeps room; the whole gap beside the card catches the pointer, and
 * the arrow keys move it when focused), a double click there puts the usual width back.
 *
 * `side` is the workbench's state of the column (ui_ai_side.js): `view`, `hidden`, `tab`, `focus`.
 */

import { translate as t } from './locales.js';
import { outputCount, taskOutputs } from './ai_task_view.js';
import { icon } from './ui_ai_icons.js';
import { openToolbox, syncToolboxTask } from './ui_ai_toolbox.js';
import { givenCount, renderGivenView } from './ui_ai_given.js';
import { panelSteps, renderStage, sideHead } from './ui_ai_side.js';
import { readBlocksAhead, renderBlocksView } from './ui_ai_blocks.js';
import { scrollToStep } from './ui_ai_step_body.js';

const WIDTH_KEY = 'anomalous.aiSideWidth';
const WIDTH = { min: 340, start: 440 };
const KEY_STEP = 32; // px an arrow key moves the column's edge
export const TIMELINE_MIN = 380; // what the timeline keeps beside the column

/** The column's width: as the user dragged it, or the usual one. */
export function sideWidth() {
    try {
        const kept = Number(localStorage.getItem(WIDTH_KEY));
        return kept >= WIDTH.min ? kept : WIDTH.start;
    } catch (_) {
        return WIDTH.start;
    }
}

export const VIEWS = { stage: ['tray', 'aiSideBoard'], toolbox: ['box', 'aiSideGiven'] };

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/** The runs of `task` whose shape was read, oldest first. */
const mappedRuns = task => (task?.steps || []).filter(step => step.map?.boxes?.length);

/** The "map" command: the newest run's shape, opened under its step in `timeline` (a narrow window shows the timeline first). */
export function openNewestMap(task, timeline) {
    const run = mappedRuns(task).at(-1);
    if (!run || !timeline) return;
    document.querySelector('.anomalous-ai.shows-stage .anomalous-ai-tabs > .anomalous-ai-side-btn')?.click();
    scrollToStep(timeline, run.id);
    const row = [...timeline.querySelectorAll('[data-step-ids]')].findLast(item => item.dataset.stepIds.split(' ').includes(run.id));
    const more = row?.querySelector('.anomalous-ai-run-map-more');
    if (more) more.open = true;
}

/**
 * The switch: a button per page, lit for the one shown (`shown`: the column is on screen); `badges`: stage
 * {count, unread}, asking question count, toolbox material count, outputs unseen count. A dot says something waits
 * (a question, a changed panel, new results); the materials count is quiet. `onPick(view)`.
 */
export function sideSwitch(side, shown, badges, onPick) {
    const bar = el('div', 'anomalous-ai-side-switch');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', t('aiSideSwitch'));
    for (const [view, [name, label]] of Object.entries(VIEWS)) {
        const on = shown && side.view === view;
        const stage = view === 'stage';
        const unread = stage && badges.stage.unread;
        const fresh = stage ? badges.outputs : 0;
        const count = stage ? 0 : badges.toolbox;
        const node = el('button', `anomalous-ai-side-btn${on ? ' is-on' : ''}${stage && badges.asking ? ' is-asking' : ''}${unread ? ' is-unread' : ''}${fresh ? ' is-new' : ''}`);
        node.type = 'button';
        const description = [t(label), stage && badges.asking ? t('aiCountAsks', { count: badges.asking }) : '', unread ? t('aiStageUnread') : '',
            fresh ? t('aiSideNew', { count: fresh }) : ''].filter(Boolean).join(' · ');
        node.title = on ? `${description} · ${t('aiSideHide')}` : description;
        node.setAttribute('aria-label', description);
        node.setAttribute('aria-pressed', String(on));
        node.append(icon(name, 15), el('span', 'anomalous-ai-side-btn-label', t(label)));
        if (count) node.append(el('span', 'anomalous-ai-side-btn-count', count));
        node.onclick = () => onPick(view);
        bar.append(node);
    }
    return bar;
}

/**
 * With no room for the column beside the timeline: the timeline and both pages as tabs, with their
 * words, in place of the title bar's switch. A panel that came meanwhile lights its page's tab.
 */
export function viewTabs(side, shown, badges, onPick, onTimeline) {
    const bar = el('div', 'anomalous-ai-tabs');
    const timeline = el('button', `anomalous-ai-side-btn${shown ? '' : ' is-on'}`);
    timeline.type = 'button';
    timeline.setAttribute('aria-pressed', String(!shown));
    timeline.append(el('span', 'anomalous-ai-side-btn-label', t('aiTimeline')));
    timeline.onclick = onTimeline;
    const views = sideSwitch(side, shown, { ...badges, asking: badges.asking || (side.lit && side.tab !== 'stage') }, (view) => {
        if (view === 'stage') side.lit = false;
        onPick(view);
    });
    bar.append(timeline, ...views.children);
    return bar;
}

let connectedPage = null; // connectSide's `page`: where the materials part and the picker get the task's message box from

/** The picker's window for `task`, on `kind` (else the one shown last); a model's own page opens from it, its Back comes back. */
function openPicker(task, changed, kind = null) {
    void openToolbox(task, changed, { kind, messageBox: connectedPage.message(), owner: connectedPage.owner(), messageBoxOf: () => connectedPage.message() });
}

/**
 * The switch was pressed on `view`: shows it, or closes the column when it is what is shown.
 * From the message box's "+" (`openKind`) the picker's window opens on that kind instead.
 */
export function pickView(side, view, shown, task, redraw, changed, openKind = null) {
    if (openKind) {
        openPicker(task, changed, openKind);
        return;
    }
    if (shown && side.view === view && side.tab === 'stage') {
        side.hidden = true;
        side.tab = 'timeline';
    } else {
        Object.assign(side, { view, hidden: false, tab: 'stage', asked: view === 'stage' });
    }
    redraw();
}

/** Whether the column is on screen: not closed, and its page has something (Panels & results: a panel or a result,
 * or the user asked for it and sees it is empty). */
export function sideShown(side, task) {
    return !side.hidden && (side.view !== 'stage' || panelSteps(task).length > 0 || outputCount(taskOutputs(task)) > 0 || Boolean(side.asked));
}

/** The grip on the column's left edge: drag to resize (the timeline keeps its room), double click for the usual width. */
function grip(box) {
    const node = el('div', 'anomalous-ai-side-grip');
    node.setAttribute('role', 'separator');
    node.setAttribute('aria-orientation', 'vertical');
    node.tabIndex = 0;
    node.title = t('aiSideResize');
    const page = box.closest('.anomalous-ai');
    const set = (width, keep) => {
        const list = page.querySelector('.anomalous-ai-tasks');
        const used = list && getComputedStyle(list).position !== 'absolute' ? list.offsetWidth : 0;
        const room = Math.max(WIDTH.min, page.clientWidth - used - TIMELINE_MIN);
        const fit = Math.round(Math.max(WIDTH.min, Math.min(width, room)));
        page.style.setProperty('--ai-side-w', `${fit}px`);
        try {
            if (keep) localStorage.setItem(WIDTH_KEY, String(fit));
        } catch (_) { /* only not kept */ }
    };
    page?.style.setProperty('--ai-side-w', `${sideWidth()}px`);
    node.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        node.setPointerCapture(event.pointerId);
        node.classList.add('is-dragging');
        document.body.classList.add('anomalous-ai-resizing');
        const right = box.getBoundingClientRect().right;
        const move = moved => set(right - moved.clientX, false);
        const stop = (ended) => {
            node.removeEventListener('pointermove', move);
            node.classList.remove('is-dragging');
            document.body.classList.remove('anomalous-ai-resizing');
            set(right - ended.clientX, true);
        };
        node.addEventListener('pointermove', move);
        node.addEventListener('pointerup', stop, { once: true });
        node.addEventListener('pointercancel', stop, { once: true });
    });
    node.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation(); // not the browser's own arrow keys
        const now = parseFloat(page.style.getPropertyValue('--ai-side-w')) || sideWidth();
        set(now + (event.key === 'ArrowLeft' ? KEY_STEP : -KEY_STEP), true);
    });
    node.addEventListener('dblclick', () => {
        try { localStorage.removeItem(WIDTH_KEY); } catch (_) { /* nothing kept */ }
        set(WIDTH.start, false);
    });
    return node;
}

/** The column's panes into `box` (once): the narrow window's tabs, the grip, then one pane per page. */
function sidePanes(box) {
    if (!box.querySelector(':scope > .anomalous-ai-side-pane')) {
        box.replaceChildren(el('div', 'anomalous-ai-tabs'), grip(box), ...Object.keys(VIEWS).map(view => {
            const pane = el('div', `anomalous-ai-side-pane is-${view}`);
            pane.dataset.view = view;
            return pane;
        }));
    }
    return Object.fromEntries([...box.querySelectorAll(':scope > .anomalous-ai-side-pane')].map(pane => [pane.dataset.view, pane]));
}

/**
 * "Materials & ways" into `pane` for `task`: the head (the count of what the AI is given, ×), then one scrolling body
 * with what the task hands its AI and, under it, the ways. `opened`: the page just came up, so the ways are read again.
 */
function renderGivenPage(pane, task, ctx, opened) {
    if (!pane.parts || pane.dataset.taskId !== task.id) {
        pane.dataset.taskId = task.id;
        const body = el('div', 'anomalous-ai-stage-body anomalous-ai-given-page');
        pane.parts = { head: el('div'), given: el('div', 'anomalous-ai-board-part anomalous-ai-given'), ways: el('div', 'anomalous-ai-board-part is-ways') };
        body.append(pane.parts.given, pane.parts.ways);
        pane.replaceChildren(pane.parts.head, body);
    }
    const count = givenCount(task);
    const headKey = JSON.stringify([t('aiSideGiven'), count]);
    if (pane.parts.head.dataset.key !== headKey) {
        const head = sideHead(t('aiSideGiven'), ctx.close, el('span', 'anomalous-ai-given-total', count || ''));
        head.dataset.key = headKey;
        pane.parts.head.replaceWith(head);
        pane.parts.head = head;
    }
    renderGivenView(pane.parts.given, task, { close: ctx.close, owner: ctx.owner, changed: ctx.changed,
        message: () => connectedPage?.message(), openPicker: () => openPicker(task, ctx.changed) });
    // The ways: read again when the page comes up, drawn the first time and when what they show of the task changed.
    const shows = JSON.stringify([task.id, task.private === true, Boolean(task.ended), task.toolbox?.ways || []]);
    const draw = !pane.parts.ways.childElementCount || pane.parts.ways.dataset.shows !== shows;
    if (opened || draw) {
        pane.parts.ways.dataset.shows = shows;
        renderBlocksView(pane.parts.ways, ctx, { fresh: opened, draw, task });
    }
}

/**
 * The column into `box` for `task`: the page picked, the tabs of a window with no room for it (`ctx.tabs()`).
 * "Panels & results" is drawn whatever is shown (it keeps what the badges and the timeline's lines say); the
 * materials page while it is the one shown. `ctx`: the page's (ui_ai_side.js renderStage) with `close()`, `owner`
 * and `changed()`. The picker's window open on it gets the task as the page has it now.
 */
export function drawSide(box, task, side, ctx, arrived = null) {
    const panes = sidePanes(box);
    syncToolboxTask(task);
    const opened = panes.toolbox.hidden && side.view === 'toolbox'; // the ways are read again when the page comes up
    for (const [view, pane] of Object.entries(panes)) pane.hidden = view !== side.view;
    const tabsEl = box.querySelector(':scope > .anomalous-ai-tabs');
    if (tabsEl && (!ctx.tabsKey || tabsEl.dataset.tabsKey !== ctx.tabsKey)) {
        const nextTabs = ctx.tabs();
        nextTabs.dataset.tabsKey = ctx.tabsKey || '';
        tabsEl.replaceWith(nextTabs);
    }
    renderStage(panes.stage, task, side, ctx, arrived);
    if (side.view === 'toolbox') renderGivenPage(panes.toolbox, task, ctx, opened);
    else readBlocksAhead();
}

/** Once: `page` is {task(), message() (the task's message box, whose `refs` the picker puts things on and the materials part says), owner()}. */
export function connectSide(page) {
    connectedPage = page;
}

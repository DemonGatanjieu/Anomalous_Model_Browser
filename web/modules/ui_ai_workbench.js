/**
 * The AI page in AMB's window: every task you and an AI did, as a grid of cards (each its newest
 * picture, its name and where it stands, the tasks waiting on you first), and the way to start a new
 * one. Working with the AI happens beside the canvas, in the co-pilot (ui_copilot.js): opening a task
 * here, or starting one, closes the window and opens the co-pilot on it. The few starts that need more than its
 * box are filled in here (ui_ai_start_form.js), and what they start opens beside the canvas too.
 * Also: the server's "anomalous.ai_task" event keeps this page, the home page's list and the rail's dot
 * current, and the home page's "What the AI did lately".
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { timeLabel } from './activity_log.js';
import { taskTitle } from './ai_task_title.js';
import { picturePreview, taskCounts, taskState } from './ai_task_view.js';
import { fetchTasks } from './ai_task_cache.js';
import { icon } from './ui_ai_icons.js';
import { hidePanelToast, panelToast } from './ui_ai_panel.js';
import { emptyState } from './ui_ai_art.js';
import { renderStartForm } from './ui_ai_start_form.js';
import { drawRecentAiTasks } from './ui_ai_recent.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { renderBlocksView } from './ui_ai_blocks.js';
import { openCopilot } from './ui_copilot.js';
import { button, el } from './ui_dom.js';

const RECENT_COUNT = 3;
const PAGE_COUNT = 120;

// `form`: the start being filled in ({id}), `formDispose` puts it away once drawn.
const state = { owner: null, panel: null, page: null, tasks: [], read: false, form: null, formDispose: null, refreshTimer: 0, ways: false };

const STATE_ICONS = { waiting: 'sparkle', idle: 'clock', live: 'thinking', asks: 'question', error: 'alert', done: 'check', halted: 'stop', paused: 'pause' };

/** The icon of a task's state, in its colour. */
function stateIcon(status, size) {
    const mark = el('span', `anomalous-ai-state-icon is-${status}`);
    mark.append(icon(STATE_ICONS[status] || 'check', size));
    return mark;
}

const visible = () => Boolean(state.panel?.isConnected && state.panel.style.display !== 'none' && state.owner?.modal?.classList.contains('visible'));

function closeForm() {
    state.formDispose?.();
    state.formDispose = null;
    state.form = null;
}

/** Waiting on the user first (questions, approvals), then the newest. */
function ordered(tasks) {
    const waiting = tasks.filter(task => task.asks > 0);
    return [...waiting, ...tasks.filter(task => !waiting.includes(task))];
}

function card(summary) {
    const status = taskState(summary);
    const node = button(`anomalous-ai-archive-card is-${summary.asks > 0 ? 'asks' : status}`, undefined, () => openAiTask(state.owner, summary.id));
    const cover = el('span', 'anomalous-ai-archive-cover');
    if (summary.cover) {
        const image = el('img');
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.src = picturePreview(summary.cover);
        image.onerror = () => cover.replaceChildren(stateIcon(status, 28));
        cover.append(image);
    } else {
        cover.append(stateIcon(status, 28));
    }
    if (summary.images > 1) cover.append(el('span', 'anomalous-ai-archive-count', String(summary.images)));
    const words = el('span', 'anomalous-ai-archive-words');
    const state_ = summary.asks > 0 ? t('aiCountAsks', { count: summary.asks }) : t(`aiState_${status}`);
    words.append(el('span', 'anomalous-ai-archive-name', taskTitle(summary)),
        el('span', 'anomalous-ai-archive-state', [state_, timeLabel(summary.updated)].join(' · ')));
    node.title = [taskTitle(summary), summary.client, ...taskCounts(summary).map(item => t(item.key, item.values))].filter(Boolean).join(' · ');
    node.append(cover, words);
    return node;
}

/** A button of the page's head: an icon and a word. */
function headButton(className, iconName, label, run) {
    const node = button(`anomalous-btn ${className}`, undefined, run);
    node.append(icon(iconName, 15), el('span', '', label));
    return node;
}

function drawGrid() {
    const page = el('div', 'anomalous-ai-archive');
    const fresh = state.read === true && !state.tasks.length; // not read yet is not "none yet"
    const head = el('div', 'anomalous-ai-archive-head');
    const titles = el('div', 'anomalous-ai-archive-titles');
    titles.append(el('h2', 'anomalous-ai-archive-title', t('copilotArchiveTitle')), ...(fresh ? [] : [el('p', 'anomalous-ai-archive-lead', t('copilotArchiveLead'))]));
    const actions = el('div', 'anomalous-ai-archive-actions');
    actions.append(headButton('anomalous-ai-archive-connect', 'blocks', t('copilotWays'), () => { state.ways = true; draw(); }),
        headButton('anomalous-ai-archive-connect', 'plug', t('aiConnect'), () => openConnectGuide()),
        headButton('anomalous-btn-primary anomalous-ai-archive-new', 'sparkle', t('copilotArchiveNew'), () => openAiTask(state.owner, null)));
    head.append(titles, actions);
    page.append(head);
    if (fresh) {
        page.append(emptyState('notes', t('copilotArchiveLeadFresh')));
    } else if (state.tasks.length) {
        const grid = el('div', 'anomalous-ai-archive-grid');
        grid.append(...ordered(state.tasks).map(card));
        page.append(grid);
    } else if (state.read === 'failed') {
        page.append(el('div', 'anomalous-ai-archive-empty', t('copilotArchiveUnread')));
    }
    return page;
}

/** The ready-made ways the AI may use, in plain words, with their switches (ui_ai_blocks.js), and the way back. */
function drawWays() {
    const page = el('div', 'anomalous-ai-archive is-ways');
    const back = button('anomalous-copilot-back', undefined, () => { state.ways = false; draw(); });
    back.append(icon('chevronLeft', 15), el('span', '', t('copilotArchiveBack')));
    page.setAttribute('role', 'region');
    page.setAttribute('aria-label', t('copilotWays'));
    renderBlocksView(page, { owner: state.owner, back });
    return page;
}

function draw() {
    if (!state.panel) return;
    if (state.form) {
        if (state.formDispose && state.page?.isConnected) return; // as it is being filled in
        state.page = el('div', 'anomalous-ai-archive');
        state.panel.replaceChildren(state.page);
        state.formDispose = renderStartForm(state.page, { owner: state.owner, id: state.form.id, back: () => openAiTask(state.owner, null), done: closeForm });
        return;
    }
    state.page = state.ways ? drawWays() : drawGrid();
    state.panel.replaceChildren(state.page);
}

async function refresh() {
    try {
        state.tasks = await fetchTasks(PAGE_COUNT);
        state.read = true;
    } catch (error) {
        state.read ||= 'failed';
        console.warn('[AMB] The AI tasks could not be read.', error);
    }
    if (visible() && !state.form) draw();
}

/** Draws the AI page into `panel` (ui_shell_nav.js). */
export function renderAiWorkbench(owner, panel) {
    if (state.panel !== panel) state.ways = false;
    state.owner = owner;
    state.panel = panel;
    owner.headerLeadTools?.replaceChildren();
    owner.railNews?.('ai', false);
    hidePanelToast();
    draw();
    void refresh();
}

/** Once: the server's "anomalous.ai_task" event keeps this page, the home list and the rail's dot current. */
export function watchAiTasks(owner) {
    state.owner = owner;
    owner.openAiTask = id => openAiTask(owner, id); // for the canvas card (ui_ai_float.js), which does not import this page
    api.addEventListener('anomalous.ai_task', (event) => {
        const detail = event?.detail || {};
        if (detail.progress) return;
        const windowOpen = owner.modal?.classList.contains('visible');
        const here = windowOpen && owner.currentShellPage?.() === 'ai' && visible();
        if (windowOpen && !here && detail.panel) panelToast(owner, String(detail.panel), Boolean(detail.asks));
        else if (windowOpen && !here && detail.gate) panelToast(owner, t(`aiGateQ_${detail.gate}`), true);
        clearTimeout(state.refreshTimer);
        state.refreshTimer = setTimeout(() => {
            if (here) void refresh();
            else {
                owner.railNews?.('ai', true);
                if (owner.currentShellPage?.() === 'home') owner.onActivityRecorded?.();
            }
        }, 300);
    });
}

/** Opens task `id` (null: a new one) in the co-pilot beside the canvas; AMB's window gives the canvas back. */
export function openAiTask(owner, id) {
    closeForm();
    void openCopilot(id);
}

/** A start's form (ui_ai_start_form.js) on the AI page. */
export function openAiForm(owner, id) {
    closeForm();
    state.form = { id };
    owner.goTo('ai');
}

/** The home page's short list (ui_ai_recent.js); a row opens its task beside the canvas. */
export function renderRecentAiTasks(owner, container) {
    drawRecentAiTasks(owner, container, {
        fetchTasks: () => fetchTasks(RECENT_COUNT),
        open: summary => openAiTask(owner, summary.id),
    });
}

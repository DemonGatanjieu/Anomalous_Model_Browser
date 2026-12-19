/**
 * The AI page in AMB's window: every task you and an AI did, as a grid of cards (each its newest
 * picture, its name and where it stands, the tasks waiting on you first), and the way to start a new
 * one. Working with the AI happens beside the canvas, in the co-pilot (ui_copilot.js): opening a task
 * here, or starting one, closes the window and opens the co-pilot on it. A starter card of the home
 * page (ui_ai_starters.js) still lays out its starter here first (ui_ai_starter_sheet.js), as a desk to
 * prepare at; what it starts opens beside the canvas too. With no task yet the page is those cards; after
 * that they are one press away, in the little menu beside "Start a new task beside the canvas".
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
import { readStarters, starterGrid } from './ui_ai_starter_cards.js';
import { EVERY_START } from './ai_start_scenes.js';
import { renderStarterComposer } from './ui_ai_starter_sheet.js';
import { drawRecentAiTasks } from './ui_ai_recent.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { renderBlocksView } from './ui_ai_blocks.js';
import { openCopilot } from './ui_copilot.js';
import { openPopupMenu } from './ui_popup_menu.js';

const RECENT_COUNT = 3;
const PAGE_COUNT = 120;
let composerSeq = 0;

const state = { owner: null, panel: null, page: null, tasks: [], read: false, composer: null, composerDispose: null, refreshTimer: 0, ways: false };
const NO_TASK = { id: '', ended: true, private: false, toolbox: {} }; // the ways as a whole: nothing to pick for one task

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

const STATE_ICONS = { waiting: 'sparkle', idle: 'clock', live: 'thinking', asks: 'question', error: 'alert', done: 'check', halted: 'stop', paused: 'pause' };

/** The icon of a task's state, in its colour. */
function stateIcon(status, size) {
    const mark = el('span', `anomalous-ai-state-icon is-${status}`);
    mark.append(icon(STATE_ICONS[status] || 'check', size));
    return mark;
}

const visible = () => Boolean(state.panel?.isConnected && state.panel.style.display !== 'none' && state.owner?.modal?.classList.contains('visible'));

function closeComposer() {
    state.composerDispose?.();
    state.composerDispose = null;
    state.composer = null;
}

/** Waiting on the user first (questions, approvals), then the newest. */
function ordered(tasks) {
    const waiting = tasks.filter(task => task.asks > 0);
    return [...waiting, ...tasks.filter(task => !waiting.includes(task))];
}

function card(summary) {
    const status = taskState(summary);
    const node = el('button', `anomalous-ai-archive-card is-${summary.asks > 0 ? 'asks' : status}`);
    node.type = 'button';
    node.onclick = () => openAiTask(state.owner, summary.id);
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

/** "Start a new task beside the canvas" and, beside it, the little menu of the ways to start, each laid out here. */
function newTask(withMenu) {
    const pair = el('div', 'anomalous-ai-archive-start');
    const start = el('button', 'anomalous-btn anomalous-btn-primary anomalous-ai-archive-new');
    start.type = 'button';
    start.append(icon('sparkle', 15), el('span', '', t('copilotArchiveNew')));
    start.onclick = () => openAiTask(state.owner, null);
    pair.append(start);
    if (!withMenu) return pair;
    const more = el('button', 'anomalous-btn anomalous-btn-primary anomalous-ai-archive-more');
    more.type = 'button';
    more.title = t('copilotArchiveScenes');
    more.setAttribute('aria-label', t('copilotArchiveScenes'));
    more.setAttribute('aria-haspopup', 'menu');
    more.append(icon('chevronDown', 14));
    more.onclick = () => openPopupMenu(more, [{ heading: t('aiSlashScenes') },
        ...EVERY_START.map(id => ({ label: t(`aiStart_${id}_title`), note: t(`aiStart_${id}_body`), run: () => openAiStarter(state.owner, id) }))]);
    pair.append(more);
    return pair;
}

function drawGrid() {
    const page = el('div', 'anomalous-ai-archive');
    const fresh = state.read === true && !state.tasks.length; // not read yet is not "none yet"
    const head = el('div', 'anomalous-ai-archive-head');
    const titles = el('div', 'anomalous-ai-archive-titles');
    titles.append(el('h2', 'anomalous-ai-archive-title', t('copilotArchiveTitle')), el('p', 'anomalous-ai-archive-lead', t(fresh ? 'copilotArchiveLeadFresh' : 'copilotArchiveLead')));
    const connect = el('button', 'anomalous-btn anomalous-ai-archive-connect');
    connect.type = 'button';
    connect.append(icon('plug', 15), el('span', '', t('aiConnect')));
    connect.onclick = () => openConnectGuide();
    const ways = el('button', 'anomalous-btn anomalous-ai-archive-connect');
    ways.type = 'button';
    ways.append(icon('blocks', 15), el('span', '', t('copilotWays')));
    ways.onclick = () => { state.ways = true; draw(); };
    const actions = el('div', 'anomalous-ai-archive-actions');
    actions.append(ways, connect, newTask(state.tasks.length > 0));
    head.append(titles, actions);
    page.append(head);
    if (fresh) {
        const reading = readStarters();
        const cards = el('div', 'anomalous-ai-archive-cards');
        cards.append(starterGrid(reading, id => openAiStarter(state.owner, id, reading)));
        page.append(cards);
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
    const back = el('button', 'anomalous-copilot-back');
    back.type = 'button';
    back.append(icon('chevronLeft', 15), el('span', '', t('copilotArchiveBack')));
    back.onclick = () => { state.ways = false; draw(); };
    const head = el('div', 'anomalous-ai-archive-head');
    const titles = el('div', 'anomalous-ai-archive-titles');
    titles.append(el('h2', 'anomalous-ai-archive-title', t('copilotWays')), el('p', 'anomalous-ai-archive-lead', t('copilotWaysLead')));
    head.append(titles);
    const holder = el('div', 'anomalous-ai-archive-ways');
    page.append(back, head, holder);
    renderBlocksView(holder, { owner: state.owner, changed: () => {} }, { fresh: true, draw: true, task: NO_TASK });
    return page;
}

function draw() {
    if (!state.panel) return;
    if (state.composer) {
        if (state.page?.isConnected && state.page.dataset.composer === String(state.composer.key)) return;
        state.composerDispose?.();
        const host = el('div', 'anomalous-ai-archive-desk');
        host.dataset.composer = String(state.composer.key);
        state.page = host;
        state.panel.replaceChildren(host);
        state.composerDispose = renderStarterComposer(host, {
            owner: state.owner, cardId: state.composer.id, data: state.composer.data, seed: state.composer.seed,
            onBack: () => { closeComposer(); draw(); },
            onSwitch: id => { state.composer = { ...state.composer, key: ++composerSeq, id }; draw(); },
            onCancel: () => { closeComposer(); draw(); },
            onDone: closeComposer,
        });
        return;
    }
    state.composerDispose?.();
    state.composerDispose = null;
    if (!state.ways && state.freshShown && state.page?.isConnected && state.read === true && !state.tasks.length) return; // the cards, as they are
    state.freshShown = !state.ways && state.read === true && !state.tasks.length;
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
    if (visible() && !state.composer) draw();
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
export function openAiTask(owner, id, _newest = null) {
    closeComposer();
    void openCopilot(id);
}

/** A starter card: its starter laid out on the AI page, where it is prepared; `seed`: {text, picture} written beside the canvas so far. */
export function openAiStarter(owner, starterId, data = null, seed = null) {
    closeComposer();
    state.composer = { key: ++composerSeq, id: starterId, data: data || readStarters(), seed };
    owner.goTo('ai');
}

/** The home page's short list (ui_ai_recent.js); a row opens its task beside the canvas. */
export function renderRecentAiTasks(owner, container) {
    drawRecentAiTasks(owner, container, {
        fetchTasks: () => fetchTasks(RECENT_COUNT),
        open: summary => openAiTask(owner, summary.id),
    });
}

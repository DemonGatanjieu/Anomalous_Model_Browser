/**
 * The AI page in AMB's window: the co-pilot itself (ui_copilot.js showCopilotPage), every task at its left and the one
 * open, or the box a new one starts from, beside them; under the tasks the page's own tools: the AI's ways and notes
 * (ui_ai_blocks.js) and connecting an AI. The few starts that need more than the box are filled in here
 * (ui_ai_start_form.js); what they start opens here too.
 * Also: the server's "anomalous.ai_task" event keeps the home page's list and the rail's dot current, and the home
 * page's "What the AI did lately".
 */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { fetchTasks } from './ai_task_cache.js';
import { icon } from './ui_ai_icons.js';
import { hidePanelToast, panelToast } from './ui_ai_panel.js';
import { renderStartForm } from './ui_ai_start_form.js';
import { drawRecentAiTasks } from './ui_ai_recent.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { renderBlocksView } from './ui_ai_blocks.js';
import { openCopilot, showCopilotPage } from './ui_copilot.js';
import { button, el } from './ui_dom.js';

const RECENT_COUNT = 3;
const PAGE_FOOT = [['blocks', 'copilotWays', () => { state.ways = true; draw(); }], ['plug', 'aiConnect', () => openConnectGuide()]];

// `form`: the start being filled in ({id}), `formDispose` puts it away once drawn; `ways`: the AI's ways and notes show.
const state = { owner: null, panel: null, page: null, form: null, formDispose: null, refreshTimer: 0, ways: false };

function closeForm() {
    state.formDispose?.();
    state.formDispose = null;
    state.form = null;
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
    if (!state.form && !state.ways) return showCopilotPage(state.panel, PAGE_FOOT);
    if (state.formDispose && state.page?.isConnected) return; // as it is being filled in
    state.page = state.form ? el('div', 'anomalous-ai-archive') : drawWays();
    state.panel.replaceChildren(state.page);
    if (state.form) state.formDispose = renderStartForm(state.page, { owner: state.owner, id: state.form.id, back: () => openAiTask(state.owner, null), done: closeForm });
}

/** Draws the AI page into `panel` (ui_shell_nav.js). */
export function renderAiWorkbench(owner, panel) {
    Object.assign(state, { owner, panel });
    owner.headerLeadTools?.replaceChildren();
    owner.railNews?.('ai', false);
    hidePanelToast();
    draw();
}

/** Once: the server's "anomalous.ai_task" event keeps the home list and the rail's dot current. */
export function watchAiTasks(owner) {
    state.owner = owner;
    owner.openAiTask = id => openAiTask(owner, id); // for the canvas card (ui_ai_float.js), which does not import this page
    api.addEventListener('anomalous.ai_task', (event) => {
        const detail = event?.detail || {};
        if (detail.progress) return;
        const windowOpen = owner.modal?.classList.contains('visible');
        if (windowOpen && owner.currentShellPage?.() === 'ai') return; // it shows here
        if (windowOpen && detail.panel) panelToast(owner, String(detail.panel), Boolean(detail.asks));
        else if (windowOpen && detail.gate) panelToast(owner, t(`aiGateQ_${detail.gate}`), true);
        clearTimeout(state.refreshTimer);
        state.refreshTimer = setTimeout(() => {
            owner.railNews?.('ai', true);
            if (owner.currentShellPage?.() === 'home') owner.onActivityRecorded?.();
        }, 300);
    });
}

/** Opens task `id` (null: a new one): on this page while AMB's window is open, else beside the canvas. */
export function openAiTask(owner, id) {
    closeForm();
    state.ways = false;
    return openCopilot(id);
}

/** A start's form (ui_ai_start_form.js) on the AI page. */
export function openAiForm(owner, id) {
    closeForm();
    state.form = { id };
    owner.goTo('ai');
}

/** The home page's short list (ui_ai_recent.js); a row opens its task. */
export function renderRecentAiTasks(owner, container) {
    return drawRecentAiTasks(owner, container, {
        fetchTasks: () => fetchTasks(RECENT_COUNT),
        open: summary => openAiTask(owner, summary.id),
    });
}

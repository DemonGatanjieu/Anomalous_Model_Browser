/**
 * The AI workbench's "Panels & results" (面板与成果): one page on the right for everything the AI put in front of
 * the user and made, read top down by what wants the user first. On top, what waits for them (panels with a
 * question still open: pictures to pick, a question, an area to repaint), each with its step number; then what the
 * task made (ui_ai_outputs.js: pictures by run, the workflow, combos, prompts, models, sounds); then the AI's other
 * panels, newest first. Every part shows only when it has something; with nothing at all, one quiet line says what
 * will land here. A panel moves up or down as it starts or stops waiting; one that did not change is not drawn again,
 * so its scroll and half-typed answers stay while the AI works. A new panel the user is not looking at puts a "New
 * panel" pill in the head that leads to it. A panel's line in the timeline (ui_ai_step_body.js, "Open") and the line
 * counting what the task made bring the page to that panel or to the results. The page stays shut until the user
 * opens it (its tab, a panel's line): a question is answered over the message box (ui_ai_now.js), so it does not
 * take the screen a second time; who wants each new panel in view turns on the switch at the page's foot (kept on
 * this browser), and then a new panel opens it, even after the user closed it.
 * In a window too narrow for three columns, the timeline and the right column take turns behind tabs: a new panel
 * or one that asks lights its tab. It is one of the right column's two pages (ui_ai_side_views.js).
 *
 * `stage` is the workbench's `{ taskId, latestKey, latestPanel, atTop, focus, tab, view, unseen, hidden, lit,
 * outputsSeen, panelKey, panelUnread }` (`focus`: a panel id or 'results'; `unseen`: a new panel's id while it is
 * out of view; `outputsSeen`: ui_ai_outputs.js newOutputs).
 */

import { resolveLocale, translate as t } from './locales.js';
import { panelGist, panelSteps, QUESTIONS } from './ai_task_view.js';
import { renderPanel } from './ui_ai_panel.js';
import { icon, iconButton } from './ui_ai_icons.js';
import { emptyState } from './ui_ai_art.js';
import { drawOutputs } from './ui_ai_outputs.js';

const TOP_PX = 60;
const AUTO_KEY = 'anomalous_ai_stage_auto';
const inView = new Set(); // the panels in view on the page now: their lines in the timeline say so

/** Whether a new panel opens the column (the user's choice on this browser; off unless they turned it on). */
function autoOpen() {
    try { return localStorage.getItem(AUTO_KEY) === '1'; } catch (_) { return false; }
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, label, onClick, title) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    if (title) node.title = title;
    return node;
}

export { panelSteps, QUESTIONS }; // kept in ai_task_view.js, which the canvas card (ai_float_state.js) shares

/** How many of a panel's questions still wait for the user. */
export function openQuestions(step) {
    if (!step?.panel || step.panel.closed) return 0;
    return (step.panel.blocks || []).filter(block => QUESTIONS.includes(block?.type) && !(step.answers || {})[block.id]).length;
}

/**
 * What changed among the panels since the last look, updating `stage`: `{ arrived, asking, fresh }` -
 * `arrived` the latest panel when it is new or updated, `asking` its open questions, `fresh`
 * whether it is a new panel (the AI changing one, a progress bar, does not count).
 */
export function stageNews(task, stage) {
    const steps = panelSteps(task);
    const latest = steps.at(-1);
    const latestKey = JSON.stringify(latest?.panel || null);
    if (stage.taskId !== task?.id) {
        Object.assign(stage, { taskId: task?.id, latestKey, latestPanel: latest?.id, atTop: true, focus: null, unseen: null,
            hidden: !autoOpen(), view: 'stage', lit: false, outputsSeen: null, panelKey: null, panelUnread: false });
        return { arrived: null, asking: 0, fresh: false };
    }
    const arrived = latestKey !== stage.latestKey ? latest : null;
    const fresh = Boolean(arrived) && arrived.id !== stage.latestPanel;
    Object.assign(stage, { latestKey, latestPanel: latest?.id });
    return { arrived, asking: arrived ? openQuestions(arrived) : 0, fresh };
}

/** Whether the panels changed since the page was last shown, including edits to older panels. */
export function stageBadge(task, stage, shown) {
    const steps = panelSteps(task);
    const key = JSON.stringify(steps.map(step => [step.id, step.panel]));
    if (stage.panelKey != null && stage.panelKey !== key) stage.panelUnread = true;
    stage.panelKey = key;
    if (shown || !steps.length) stage.panelUnread = false;
    return { count: steps.length, unread: Boolean(stage.panelUnread) };
}

/**
 * Brings the page forward for `news` (stageNews) when the user lets new panels open the column: it
 * opens on the new panel. A narrow window (`tabbed`) and one where the user types (`typing`) light
 * the tab instead of taking it, as a panel that asks does: its question is over the message box.
 */
export function bringStage(stage, news, tabbed, typing = false) {
    const open = news.fresh && autoOpen();
    if (open) Object.assign(stage, { view: 'stage', hidden: false, focus: news.arrived?.panel?.id || null });
    if (open && !tabbed && !typing) stage.tab = 'stage';
    else if (open || news.asking) stage.lit = stage.tab !== 'stage';
}

/** The switch at the page's foot: whether a new panel opens the column. */
function autoSwitch() {
    const on = autoOpen();
    const node = button(`anomalous-ai-stage-auto${on ? ' is-on' : ''}`, '', () => {
        const now = !node.classList.contains('is-on');
        try { localStorage.setItem(AUTO_KEY, now ? '1' : '0'); } catch (_) { /* only this time */ }
        node.classList.toggle('is-on', now);
        node.setAttribute('aria-checked', String(now));
    }, t('aiStageAutoTip'));
    node.setAttribute('role', 'switch');
    node.setAttribute('aria-checked', String(on));
    node.append(el('span', 'anomalous-ai-stage-auto-track'), el('span', 'anomalous-ai-stage-auto-label', t('aiStageAuto')));
    return node;
}

/** The head of a right column page: its title, `more` beside it, × to close the column. */
export function sideHead(title, close, ...more) {
    const box = el('div', 'anomalous-ai-stage-head');
    box.append(el('span', 'anomalous-ai-stage-title', title), ...more, el('span', 'anomalous-ai-gap'),
        button('anomalous-ai-stage-close', '×', close, t('aiSideHide')));
    box.lastChild.setAttribute('aria-label', t('aiSideHide'));
    return box;
}

/** The page goes to panel `panelId` (from its line in the timeline), or to the results with 'results'. */
export function focusPanel(stage, panelId) {
    Object.assign(stage, { hidden: false, focus: panelId, view: 'stage', tab: 'stage' });
}

/**
 * The timeline's line for a panel step: what it holds (an icon, its title, a line of what is in
 * it), whether it waits for you, and the button to it, which says "on the right now" while the
 * panel is in view on the page. The whole line opens it too.
 */
export function panelLine(step, onOpen) {
    const asks = openQuestions(step);
    const gist = panelGist(step.panel);
    const line = el('div', `anomalous-ai-panel-line${asks ? ' is-asking' : ''}${inView.has(step.panel.id) ? ' is-shown' : ''}`);
    line.dataset.panelId = step.panel.id;
    line.title = t('aiStageOpen');
    line.onclick = onOpen;
    const words = el('span', 'anomalous-ai-panel-line-words');
    words.append(el('span', 'anomalous-ai-panel-line-title', (step.panel.title_key && t(step.panel.title_key)) || step.panel.title || t('aiStage')));
    if (gist.parts.length) words.append(el('span', 'anomalous-ai-panel-line-gist', gist.parts.map(part => t(part.key, part.values)).join(' · ')));
    line.append(icon(gist.icon, 18, 'anomalous-ai-panel-line-icon'), words);
    if (asks) line.append(el('span', 'anomalous-ai-panel-line-asks', t('aiState_asks')));
    const here = el('span', 'anomalous-ai-panel-line-here');
    here.append(el('span', 'anomalous-ai-panel-line-dot'), el('span', '', t('aiStageHere')));
    line.append(iconButton('anomalous-ai-side-open', 'sidebar', t('aiStageGo'), (event) => {
        event.stopPropagation(); // the line's own click would open it a second time
        onOpen();
    }, { size: 14 }), here);
    return line;
}

/** The lines in the timeline of `page` say which panels are in view on the page. */
function markInView(page) {
    page?.querySelectorAll('.anomalous-ai-panel-line[data-panel-id]').forEach(line => line.classList.toggle('is-shown', inView.has(line.dataset.panelId)));
}

function scrollToItem(body, item, smooth = true) {
    if (!item) return;
    const top = item.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8;
    body.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
}

function flash(item) {
    item?.classList.remove('is-flash');
    void item?.offsetWidth; // restart the flash
    item?.classList.add('is-flash');
}

/** A part of the page: a quiet heading, then its list. */
function part(name) {
    const box = el('section', `anomalous-ai-board-part is-${name}`);
    box.append(el('div', 'anomalous-ai-board-head'), el('div', 'anomalous-ai-board-list'));
    return box;
}

/** `list` holds `items` in this order (moved only when it does not, so a panel being typed in stays put). */
function place(list, items) {
    if (items.length === list.children.length && items.every((item, at) => list.children[at] === item)) return;
    list.replaceChildren(...items);
}

/** The page's skeleton into `box`, once per task: head, then the waiting panels, the results, the other panels, the foot. */
function skeleton(box, task, stage) {
    const head = el('div', 'anomalous-ai-stage-head');
    const body = el('div', 'anomalous-ai-stage-body anomalous-ai-board');
    const parts = { wait: part('wait'), made: el('section', 'anomalous-ai-board-part is-made'), panels: part('panels') };
    const empty = el('div', 'anomalous-ai-board-empty');
    const foot = el('div', 'anomalous-ai-board-foot');
    body.append(parts.wait, parts.made, parts.panels, empty, foot);
    box.dataset.taskId = task.id;
    box.replaceChildren(head, body);
    box.items = new Map(); // panel id → its drawn item
    box.parts = parts;
    body.addEventListener('scroll', () => {
        stage.atTop = body.scrollTop < TOP_PX;
    });
    box.inView?.disconnect();
    inView.clear();
    box.inView = typeof IntersectionObserver === 'function' ? new IntersectionObserver((seen) => {
        for (const entry of seen) inView[entry.isIntersecting ? 'add' : 'delete'](entry.target.dataset.panelId);
        markInView(box.closest('.anomalous-ai'));
        if (stage.unseen && inView.has(stage.unseen)) {
            stage.unseen = null;
            head.querySelector('.anomalous-ai-stage-new')?.remove();
        }
    }, { root: body, threshold: 0.3 }) : null;
    return { head, body };
}

/** The items of `steps` (panel steps), each drawn again only when it changed. */
function items(box, steps, ctx, task) {
    const pickedOn = task.base_hold?.picked_on; // a picked base that may still change (ui_ai_stage.js picks)
    return steps.map((step) => {
        const key = JSON.stringify([step.panel, step.answers, step.prompt_advice, pickedOn === step.id]);
        const there = box.items.get(step.panel.id);
        if (there?.dataset.panelKey === key) return there;
        const item = el('section', 'anomalous-ai-stage-item');
        item.dataset.panelKey = key;
        item.dataset.panelId = step.panel.id;
        item.append(el('div', 'anomalous-ai-stage-item-step', t('aiStageStep', { number: ctx.numberOf(step.id) })), renderPanel(step, { ...ctx, sealed: task.sealed, pickedOn }));
        if (there) {
            box.inView?.unobserve(there);
            there.replaceWith(item);
        }
        box.items.set(step.panel.id, item);
        box.inView?.observe(item);
        return item;
    });
}

/**
 * The page into `box` for `task`. `ctx`: what ui_ai_panel.js and ui_ai_outputs.js need, `numberOf(stepId)` (the
 * step's number in the timeline) and `close()`. `arrived`: a panel new or changed since the last draw (stageNews).
 */
export function renderStage(box, task, stage, ctx, arrived = null) {
    const steps = panelSteps(task);
    let head = box.querySelector(':scope > .anomalous-ai-stage-head');
    let body = box.querySelector(':scope > .anomalous-ai-stage-body');
    if (!body || box.dataset.taskId !== task.id) ({ head, body } = skeleton(box, task, stage));
    const { wait, made, panels } = box.parts;
    const waiting = steps.filter(step => openQuestions(step) > 0);
    const others = steps.filter(step => !openQuestions(step)).reverse();
    const asks = waiting.reduce((sum, step) => sum + openQuestions(step), 0);

    // The panels: those with a question open on top, the rest under the results, newest first.
    const drawn = new Set(steps.map(step => step.panel.id));
    for (const [id, item] of box.items) {
        if (drawn.has(id)) continue;
        box.inView?.unobserve(item);
        inView.delete(id);
        item.remove();
        box.items.delete(id);
    }
    place(wait.lastChild, items(box, waiting, ctx, task));
    place(panels.lastChild, items(box, others, ctx, task));
    const has = drawOutputs(made, task, ctx);
    const words = resolveLocale();
    if (wait.dataset.key !== JSON.stringify([words, waiting.length])) {
        wait.dataset.key = JSON.stringify([words, waiting.length]);
        wait.firstChild.textContent = t('aiBoardWaiting');
    }
    if (panels.dataset.key !== JSON.stringify([words, others.length])) {
        panels.dataset.key = JSON.stringify([words, others.length]);
        panels.firstChild.textContent = t('aiBoardPanels', { count: others.length });
    }
    wait.hidden = !waiting.length;
    panels.hidden = !others.length;
    const empty = body.querySelector(':scope > .anomalous-ai-board-empty');
    if (empty.dataset.key !== words || empty.hidden !== Boolean(steps.length || has)) {
        empty.dataset.key = words;
        empty.replaceChildren(emptyState('board', t('aiBoardNone')));
        empty.hidden = Boolean(steps.length || has);
    }
    const foot = body.querySelector(':scope > .anomalous-ai-board-foot');
    if (foot.dataset.key !== words) {
        foot.dataset.key = words;
        foot.replaceChildren(autoSwitch());
    }

    // A new panel out of view: a pill in the head leads to it (one the user looks at, or opened by it, is shown at once).
    const fresh = arrived && box.items.get(arrived.panel.id);
    if (fresh && !stage.focus) {
        if (stage.atTop && openQuestions(arrived)) requestAnimationFrame(() => body.scrollTo({ top: 0, behavior: 'smooth' }));
        else if (!inView.has(arrived.panel.id)) stage.unseen = arrived.panel.id;
    }
    const headKey = JSON.stringify([words, asks, stage.unseen]);
    if (head.dataset.headKey !== headKey) {
        head.dataset.headKey = headKey;
        const parts = [el('span', 'anomalous-ai-stage-title', t('aiSideBoard'))];
        if (asks) parts.push(el('span', 'anomalous-ai-state is-asks', t('aiCountAsks', { count: asks })));
        parts.push(el('span', 'anomalous-ai-gap'));
        if (stage.unseen) {
            parts.push(button('anomalous-ai-stage-new', t('aiBoardNew'), () => {
                const item = box.items.get(stage.unseen);
                stage.unseen = null;
                head.dataset.headKey = '';
                head.querySelector('.anomalous-ai-stage-new')?.remove();
                scrollToItem(body, item);
                flash(item);
            }));
        }
        const close = button('anomalous-ai-stage-close', '×', ctx.close, t('aiSideHide'));
        close.setAttribute('aria-label', t('aiSideHide'));
        parts.push(close);
        head.replaceChildren(...parts);
    }

    if (stage.focus) {
        const item = stage.focus === 'results' ? made : box.items.get(stage.focus);
        stage.focus = null;
        requestAnimationFrame(() => {
            scrollToItem(body, item);
            if (item !== made) flash(item);
        });
    }
}

/**
 * The co-pilot's list of tasks (ui_copilot.js), drawn two ways from the same rows and order: the switcher's menu under
 * the task's name when docked, and in the wide view a rail always at its left, scrolling on its own. "New task" first,
 * then those waiting on the user under their heading, then the newest of the rest; the task open now is marked, and
 * "All tasks" (AMB's grid of every task) last.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { icon } from './ui_ai_icons.js';

const MENU_COUNT = 10; // the menu: a short list
const RAIL_COUNT = 40; // the rail scrolls

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(className, onClick, ...children) {
    const node = el('button', className);
    node.type = 'button';
    node.append(...children);
    node.onclick = onClick;
    return node;
}

/** [heading key, tasks]: those waiting on the user, then the newest of the rest, `count` rows or so in all. */
export function taskGroups(tasks, count = MENU_COUNT) {
    const waiting = tasks.filter(item => item.asks > 0);
    const rest = tasks.filter(item => !(item.asks > 0)).slice(0, Math.max(3, count - waiting.length));
    return [['copilotMenuWaiting', waiting], ['copilotMenuRecent', rest]].filter(([, list]) => list.length);
}

/** One task: its dot, name and where it stands; `currentId` marked. */
function taskRow(summary, currentId, open) {
    const status = taskState(summary);
    const row = button(`anomalous-copilot-menu-row is-${summary.asks > 0 ? 'asks' : status}${summary.id === currentId ? ' is-current' : ''}`,
        () => open(summary.id), el('span', 'anomalous-copilot-home-task-dot'), el('span', 'anomalous-copilot-menu-name', taskTitle(summary)),
        el('span', 'anomalous-copilot-menu-state', summary.asks > 0 ? t('aiCountAsks', { count: summary.asks }) : t(`aiState_${status}`)));
    row.title = taskTitle(summary);
    if (summary.id === currentId) row.setAttribute('aria-current', 'true');
    return row;
}

/** "2 waiting" on the switcher; in a narrow co-pilot only the number. */
export function waitingBadge(count) {
    const node = el('span', 'anomalous-copilot-switch-badge', String(count));
    node.append(el('span', 'anomalous-copilot-switch-badge-word', t('copilotOthersWaitWord')));
    return node;
}

/** The rows of the list: New task, the groups, All tasks. `{ tasks, currentId, open(id), newTask(), all() }`. */
export function taskListRows({ tasks, currentId, open, newTask, all }, count = MENU_COUNT) {
    const rows = [button(`anomalous-copilot-menu-row is-new${currentId ? '' : ' is-current'}`, newTask, icon('plus', 15), el('span', '', t('copilotNewTask')))];
    for (const [group, list] of taskGroups(tasks, count)) {
        rows.push(el('div', 'anomalous-copilot-menu-label', t(group)), ...list.map(summary => taskRow(summary, currentId, open)));
    }
    rows.push(button('anomalous-copilot-menu-row is-all', all, el('span', '', t('copilotAllTasks')), icon('arrowRight', 14)));
    return rows;
}

/** The wide view's rail: New task on top, the list scrolling under it, All tasks at its foot. */
export function drawTaskRail(rail, ctx) {
    const rows = taskListRows(ctx, RAIL_COUNT);
    const list = el('div', 'anomalous-copilot-rail-list');
    list.append(...rows.slice(1, -1));
    const before = rail.querySelector('.anomalous-copilot-rail-list');
    const top = before?.scrollTop || 0; // redrawn as tasks change: kept where it was
    rail.replaceChildren(rows[0], list, rows.at(-1));
    if (before) list.scrollTop = top;
    else list.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' }); // just opened: the task open now in sight
}

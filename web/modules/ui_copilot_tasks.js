/**
 * The switcher's menu of tasks under the co-pilot's task name (ui_copilot.js), beside the canvas or on an AI page too
 * narrow for the column (ui_copilot_rail.js): "New task" first, then those waiting on the user under their heading, then
 * the newest of the rest; the task open now is marked. Last, the way to every task (beside the canvas) or the page's own
 * tools (`foot`).
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { icon } from './ui_ai_icons.js';
import { button, el } from './ui_dom.js';

const MENU_COUNT = 10;

function row(className, onClick, ...children) {
    const node = button(`anomalous-copilot-menu-row ${className}`, undefined, onClick);
    node.append(...children);
    return node;
}

/** [heading key, tasks]: those waiting on the user, then the newest of the rest, ten rows or so in all. */
function taskGroups(tasks) {
    const waiting = tasks.filter(item => item.asks > 0);
    const rest = tasks.filter(item => !(item.asks > 0)).slice(0, Math.max(3, MENU_COUNT - waiting.length));
    return [['copilotMenuWaiting', waiting], ['copilotMenuRecent', rest]].filter(([, list]) => list.length);
}

/** One task: its dot, name and where it stands; `currentId` marked. */
function taskRow(summary, currentId, open) {
    const status = taskState(summary);
    const node = row(`is-${summary.asks > 0 ? 'asks' : status}${summary.id === currentId ? ' is-current' : ''}`, () => open(summary.id),
        el('span', 'anomalous-copilot-home-task-dot'), el('span', 'anomalous-copilot-menu-name', taskTitle(summary)),
        el('span', 'anomalous-copilot-menu-state', summary.asks > 0 ? t('aiCountAsks', { count: summary.asks }) : t(`aiState_${status}`)));
    node.title = taskTitle(summary);
    if (summary.id === currentId) node.setAttribute('aria-current', 'true');
    return node;
}

/** "2 waiting" on the switcher; in a narrow co-pilot only the number. */
export function waitingBadge(count) {
    const node = el('span', 'anomalous-copilot-switch-badge', String(count));
    node.append(el('span', 'anomalous-copilot-switch-badge-word', t('copilotOthersWaitWord')));
    return node;
}

export const newTaskRow = ({ currentId, newTask }) => row(`is-new${currentId ? '' : ' is-current'}`, newTask, icon('plus', 15), el('span', '', t('copilotNewTask')));

export const footRows = foot => foot.map(([name, key, run]) => row('is-foot', run, icon(name, 15), el('span', '', t(key))));

/** The menu's rows. `{ tasks, currentId, open(id), newTask(), foot: [[icon, words' key, run]] }`. */
export const taskListRows = ctx => [
    newTaskRow(ctx),
    ...taskGroups(ctx.tasks).flatMap(([group, list]) => [el('div', 'anomalous-copilot-menu-label', t(group)), ...list.map(summary => taskRow(summary, ctx.currentId, ctx.open))]),
    ...footRows(ctx.foot),
];

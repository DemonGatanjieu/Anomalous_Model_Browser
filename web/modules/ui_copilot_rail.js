/**
 * The AI page's column of tasks, at the co-pilot's left (ui_copilot.js): "New task", a box to find one by name once
 * there are many, the tasks (those waiting on the user first, then by day), and under them the page's own tools. The
 * column stays as it is while tasks change: the words being looked for, the place read and the pictures of rows that
 * did not change are kept. Beside the canvas the same tasks are the switcher's short menu (ui_copilot_tasks.js).
 */

import { dayLabel, timeLabel } from './activity_log.js';
import { isListedAtWork } from './ai_float_state.js';
import { taskTitle } from './ai_task_title.js';
import { picturePreview, taskState } from './ai_task_view.js';
import { resolveLocale, translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { footRows, newTaskRow } from './ui_copilot_tasks.js';
import { button, el } from './ui_dom.js';

const STEP = 60; // rows drawn at once; more on a press
const FIND_FROM = 9; // fewer are all in sight
const DAY = 86400000;
const STATE_ICONS = { waiting: 'sparkle', idle: 'clock', live: 'thinking', asks: 'question', error: 'alert', done: 'check', halted: 'stop', paused: 'pause' };

const kept = { query: '', count: STEP, rows: new Map() }; // task id -> { sign, node }

/** [heading key, tasks] in the order shown, empty ones left out: waiting on the user, today, yesterday, the last seven days, older. */
export function dayGroups(tasks, now = new Date()) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const groups = [['copilotMenuWaiting', []], ['activityToday', []], ['activityYesterday', []], ['copilotRailWeek', []], ['copilotRailOlder', []]];
    for (const task of tasks) {
        const at = task.updated * 1000;
        groups[task.asks > 0 ? 0 : at >= today ? 1 : at >= today - DAY ? 2 : at >= today - 7 * DAY ? 3 : 4][1].push(task);
    }
    return groups.filter(([, list]) => list.length);
}

/** Those whose name holds every word of `query`. */
export function findTasks(tasks, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return tasks.filter(task => words.every(word => taskTitle(task).toLowerCase().includes(word)));
}

/** Where a task stands: a question first, an AI at it (also between two calls), else as the task lists say. */
const standOf = summary => (summary.asks > 0 ? 'asks' : isListedAtWork(summary) ? 'live' : taskState(summary));

/** What a row says under the name: where the task stands (a finished one: its pictures), and when; the time today and yesterday, else the day. */
function underName(summary, status) {
    const stands = status === 'asks' ? t('aiCountAsks', { count: summary.asks })
        : status === 'done' && summary.images ? t('aiCountImages', { count: summary.images })
            : t(status === 'idle' ? 'copilotRailOpen' : `aiState_${status}`);
    const day = dayLabel(summary.updated);
    return [stands, [t('activityToday'), t('activityYesterday')].includes(day) ? timeLabel(summary.updated) : day].join(' · ');
}

function taskRow(summary, open) {
    const status = standOf(summary);
    const name = taskTitle(summary), under = underName(summary, status);
    const sign = JSON.stringify([resolveLocale(), name, under, status, summary.cover]);
    const before = kept.rows.get(summary.id);
    if (before?.sign === sign) return before.node;
    const cover = el('span', 'anomalous-copilot-rail-cover');
    const bare = () => cover.replaceChildren(icon(STATE_ICONS[status], 18));
    if (summary.cover) {
        const image = el('img');
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.src = picturePreview(summary.cover);
        image.onerror = bare;
        cover.append(image);
    } else bare();
    const words = el('span', 'anomalous-copilot-rail-words');
    words.append(el('span', 'anomalous-copilot-rail-name', name), el('span', 'anomalous-copilot-rail-state', under));
    const node = button(`anomalous-copilot-rail-row is-${status}`, undefined, () => open(summary.id));
    node.title = name;
    node.append(cover, words);
    kept.rows.set(summary.id, { sign, node });
    return node;
}

/** Draws the column into `rail`. `{ tasks, currentId, open(id), newTask(), foot }` as the switcher's menu takes them. */
export function drawTaskRail(rail, ctx) {
    let list = rail.querySelector('.anomalous-copilot-rail-list');
    let find = rail.querySelector('.anomalous-copilot-rail-find');
    const opened = !list;
    if (opened) {
        list = el('div', 'anomalous-copilot-rail-list');
        find = el('input', 'anomalous-copilot-rail-find');
        find.type = 'search';
        rail.append(find, list);
    }
    const fill = () => {
        const found = findTasks(ctx.tasks, kept.query);
        const rows = dayGroups(found.slice(0, kept.count)).flatMap(([key, group]) => [el('div', 'anomalous-copilot-menu-label', t(key)), ...group.map(task => taskRow(task, ctx.open))]);
        if (!found.length && kept.query) rows.push(el('div', 'anomalous-copilot-rail-none', t('copilotRailNone')));
        if (found.length > kept.count) rows.push(button('anomalous-copilot-menu-row is-foot', t('copilotRailMore'), () => { kept.count += STEP; fill(); }));
        list.replaceChildren(...rows);
        for (const [id, { node }] of kept.rows) {
            const here = id === ctx.currentId;
            node.classList.toggle('is-current', here);
            if (here) node.setAttribute('aria-current', 'true');
            else node.removeAttribute('aria-current');
        }
    };
    find.hidden = ctx.tasks.length < FIND_FROM;
    find.placeholder = t('copilotRailFind');
    find.setAttribute('aria-label', find.placeholder);
    find.oninput = () => {
        kept.query = find.value.trim();
        kept.count = STEP;
        fill();
        list.scrollTop = 0;
    };
    const top = list.scrollTop;
    fill();
    list.scrollTop = top;
    for (const node of [...rail.children]) if (node !== find && node !== list) node.remove(); // the box and the list never leave: no focus or place lost
    rail.prepend(newTaskRow(ctx));
    rail.append(...footRows(ctx.foot));
    if (opened) list.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' }); // the task open now in sight
}

/** The column goes: docked, or no room for it. */
export function dropTaskRail(rail) {
    rail.replaceChildren();
    Object.assign(kept, { query: '', count: STEP });
    kept.rows.clear();
}

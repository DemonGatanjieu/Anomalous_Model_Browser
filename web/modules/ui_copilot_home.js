/**
 * The AI co-pilot with no task open (ui_copilot.js): one question, "What should the AI help with?", a
 * big box to say it in, and ways to begin from the canvas beside it (the canvas hand-off's wishes,
 * ui_ai_canvas_hand.js). Under them the few tasks worth going on with (waiting on the user first, then
 * the newest) and the way to every task. Someone who never connected an AI sees how, right there.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { CANVAS_WISHES } from './ui_ai_canvas_hand.js';
import { icon } from './ui_ai_icons.js';

const GO_ON = 4;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className);
    node.type = 'button';
    if (label instanceof Node) node.append(label);
    else node.textContent = label;
    node.onclick = onClick;
    return node;
}

/** The tasks worth going on with: those waiting on the user, then the newest of the rest. */
function goingOn(tasks) {
    const open = tasks.filter(task => !task.removed);
    const waiting = open.filter(task => task.asks > 0 || task.gates > 0);
    const rest = open.filter(task => !waiting.includes(task));
    return [...waiting, ...rest].slice(0, GO_ON);
}

/** For someone who never connected an AI app: the three steps, the first one a button. */
function firstSteps(connect) {
    const box = el('div', 'anomalous-copilot-home-steps');
    box.append(el('div', 'anomalous-copilot-home-steps-title', t('copilotStepsTitle')));
    const list = el('ol', 'anomalous-copilot-home-steps-list');
    const first = el('li', 'is-first');
    first.append(el('span', '', t('copilotStep1')), button('anomalous-copilot-chip is-strong', t('copilotConnect'), connect));
    list.append(first, el('li', '', t('copilotStep2')), el('li', '', t('copilotStep3')));
    box.append(list);
    return box;
}

/**
 * Draws the start into `box`. `ctx`: {tasks (summaries, newest first), connected, canvasName, start(text),
 * open(id), allTasks(), connect()}.
 */
export function drawHome(box, ctx) {
    const page = el('div', 'anomalous-copilot-home');
    if (!ctx.connected) page.append(firstSteps(ctx.connect));
    page.append(el('h2', 'anomalous-copilot-home-title', t('copilotHomeTitle')));
    const field = el('textarea', 'anomalous-copilot-home-input');
    field.rows = 3;
    field.maxLength = 1000;
    field.placeholder = t('copilotHomePlaceholder');
    const go = button('anomalous-copilot-home-go', icon('arrowUp', 18), () => {
        const text = field.value.trim();
        if (!text) return field.focus();
        go.disabled = true;
        void Promise.resolve(ctx.start(text)).finally(() => { go.disabled = false; });
    });
    go.title = t('copilotHomeGo');
    go.setAttribute('aria-label', t('copilotHomeGo'));
    field.addEventListener('keydown', (event) => {
        event.stopPropagation(); // typing here is not the canvas's shortcuts
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            go.click();
        }
    });
    const ask = el('div', 'anomalous-copilot-home-ask');
    ask.append(field, go);
    page.append(ask);
    const wishes = el('div', 'anomalous-copilot-home-wishes');
    wishes.append(el('div', 'anomalous-copilot-home-label', ctx.canvasName ? t('copilotFromCanvasNamed', { name: ctx.canvasName }) : t('copilotFromCanvas')));
    const chips = el('div', 'anomalous-copilot-home-chips');
    for (const key of CANVAS_WISHES) {
        const words = t(`aiCanvasWish_${key}`);
        chips.append(button('anomalous-copilot-chip is-wish', t(`copilotWish_${key}`), () => {
            field.value = words;
            field.focus();
        }));
    }
    wishes.append(chips);
    page.append(wishes);
    const tasks = goingOn(ctx.tasks);
    if (tasks.length) {
        const list = el('div', 'anomalous-copilot-home-tasks');
        list.append(el('div', 'anomalous-copilot-home-label', t('copilotGoOn')));
        for (const task of tasks) {
            const status = taskState(task);
            const row = button(`anomalous-copilot-home-task is-${task.asks > 0 ? 'asks' : status}`, '', () => ctx.open(task.id));
            row.append(el('span', 'anomalous-copilot-home-task-dot'), el('span', 'anomalous-copilot-home-task-name', taskTitle(task)),
                el('span', 'anomalous-copilot-home-task-state', task.asks > 0 ? t('aiCountAsks', { count: task.asks }) : t(`aiState_${status}`)));
            list.append(row);
        }
        list.append(button('anomalous-copilot-link', t('copilotAllTasks'), ctx.allTasks));
        page.append(list);
    }
    box.replaceChildren(page);
    requestAnimationFrame(() => field.focus({ preventScroll: true }));
}

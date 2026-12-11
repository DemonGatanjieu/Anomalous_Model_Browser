/**
 * The AI co-pilot with no task open (ui_copilot.js): one question, "What should the AI help with?", a
 * big box to say it in, and ways to begin from the canvas beside it (the canvas hand-off's wishes,
 * ui_ai_canvas_hand.js). Under them the few tasks worth going on with (waiting on the user first, then
 * the newest) and the way to every task. Beside the wishes, "Voice a script" opens that start (ui_ai_voice_sheet.js). Someone who never connected an AI sees how, right there. Privacy
 * mode is a switch right under the box, so a task can be private from its first word (remembered in this
 * browser); while it is on, Hide seals chosen words of the box.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { taskState } from './ai_task_view.js';
import { CANVAS_WISHES } from './ui_ai_canvas_hand.js';
import { icon } from './ui_ai_icons.js';
import { hideButton } from './ai_hide_mark.js';
import { createHomeAttach } from './ui_copilot_home_attach.js';

const GO_ON = 4;
const PRIVATE_KEY = 'anomalous_copilot_start_private';

function readPrivate() {
    try { return localStorage.getItem(PRIVATE_KEY) === '1'; } catch { return false; }
}

function writePrivate(on) {
    try { localStorage.setItem(PRIVATE_KEY, on ? '1' : '0'); } catch { /* this visit only */ }
}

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
 * Privacy before the first word: the switch, a line on what it does, and Hide for chosen words of `field`.
 * `base` names its classes (the canvas card's start, ui_ai_float_start.js, draws the same row smaller).
 */
export function privacyRow(field, base = 'anomalous-copilot-home-privacy') {
    const row = el('div', base);
    const toggle = el('button', `${base}-switch`);
    toggle.type = 'button';
    toggle.setAttribute('role', 'switch');
    const say = el('span', `${base}-say`);
    const hide = hideButton(field, (words) => { say.textContent = words; });
    let on = readPrivate();
    const show = () => {
        toggle.setAttribute('aria-checked', String(on));
        toggle.classList.toggle('is-on', on);
        toggle.replaceChildren(icon(on ? 'lock' : 'shield', 15), el('span', '', t(on ? 'copilotStartPrivateOn' : 'copilotStartPrivateOff')));
        say.textContent = t(on ? 'copilotStartPrivateSay' : 'copilotStartPrivateOffSay');
        hide.hidden = !on;
        row.classList.toggle('is-on', on);
    };
    toggle.onclick = () => {
        on = !on;
        writePrivate(on);
        show();
    };
    show();
    row.append(toggle, hide, say);
    return { row, isOn: () => on };
}

/**
 * Draws the start into `box`. `ctx`: {tasks (summaries, newest first), connected, canvasName, start(text),
 * open(id), allTasks(), connect(), draft (words typed so far, kept by the co-pilot across draws and from the
 * canvas card's start), setDraft(text)}; start's second argument is {secret} when privacy mode is on.
 */
export function drawHome(box, ctx) {
    const page = el('div', 'anomalous-copilot-home');
    if (!ctx.connected) page.append(firstSteps(ctx.connect));
    page.append(el('h2', 'anomalous-copilot-home-title', t('copilotHomeTitle')));
    const field = el('textarea', 'anomalous-copilot-home-input');
    field.rows = 3;
    field.maxLength = 1000;
    field.placeholder = t('copilotHomePlaceholder');
    field.value = ctx.draft || '';
    field.addEventListener('input', () => ctx.setDraft?.(field.value));
    const ask = el('div', 'anomalous-copilot-home-ask');
    const attach = createHomeAttach(ask, field, ctx.attachments);
    const privacy = privacyRow(field);
    const go = button('anomalous-copilot-home-go', icon('arrowUp', 18), () => {
        const text = field.value.trim();
        if (!text && !attach.hasItems()) return field.focus();
        go.disabled = true;
        const brought = attach.read();
        const headline = text || attach.defaultTitle();
        void Promise.resolve(ctx.start(headline, { secret: privacy.isOn(), ...brought })).finally(() => { go.disabled = false; });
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
    const bar = el('div', 'anomalous-copilot-home-bar');
    bar.append(attach.plusBtn, go);
    ask.append(attach.tray, field, bar, attach.fileInput);
    page.append(ask, attach.status, privacy.row);
    const wishes = el('div', 'anomalous-copilot-home-wishes');
    wishes.append(el('div', 'anomalous-copilot-home-label', ctx.canvasName ? t('copilotFromCanvasNamed', { name: ctx.canvasName }) : t('copilotFromCanvas')));
    const chips = el('div', 'anomalous-copilot-home-chips');
    for (const key of CANVAS_WISHES) {
        const words = t(`aiCanvasWish_${key}`);
        chips.append(button('anomalous-copilot-chip is-wish', t(`copilotWish_${key}`), () => {
            field.value = words;
            ctx.setDraft?.(words);
            field.focus();
        }));
    }
    wishes.append(chips);
    if (ctx.voice) {
        const also = el('div', 'anomalous-copilot-home-also');
        also.append(el('span', 'anomalous-copilot-home-label', t('copilotAlso')), button('anomalous-copilot-chip is-voice', icon('mic', 14), ctx.voice));
        also.lastChild.append(el('span', '', t('aiStart_voice_title')));
        wishes.append(also);
    }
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
    return { dispose: () => attach.dispose() };
}

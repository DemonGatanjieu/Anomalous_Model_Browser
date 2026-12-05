/**
 * The canvas card's start (ui_ai_float.js): the co-pilot's start (ui_copilot_home.js) made small, so a
 * task can begin from the card on the canvas or in its desktop window over the AI app, never going
 * through the panel beside the canvas. One box ("What should the AI help with?"), the privacy switch
 * (the same one, remembered in this browser), the canvas's few wishes, and, when the card showed a
 * task before, the way back to it. The task is made on the canvas open now (as the co-pilot's start
 * makes it, canvasTask) and stays on the card: the card follows it from its first word.
 */

import { translate as t } from './locales.js';
import { CANVAS_WISHES, frontTab } from './ui_ai_canvas_hand.js';
import { icon, iconButton } from './ui_ai_icons.js';
import { privacyRow } from './ui_copilot_home.js';

const SAY_MAX = 1000;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/**
 * What a task started from the user's words is made of, on the canvas open now: its name (the words, or a
 * plain "Private task" in privacy mode, the words then going as its first message, sealed parts and all).
 */
export function canvasTask(text, { secret = false } = {}) {
    const tab = frontTab();
    const about = tab.path ? [{ type: 'canvas', tab: tab.path, label: tab.name }] : [];
    if (secret) return { title: t('copilotPrivateTaskTitle'), about, switches: { privacy: true, canvas: 'current' }, note: text };
    return { title: text, about, switches: { canvas: 'current' }, note: '' };
}

/** The start's head: "New task", the question under it, then `tools` (the window's buttons, made by the card). */
export function startHead(tools) {
    const head = el('div', 'anomalous-ai-float-head');
    head.title = t('aiFloatDrag');
    const badge = el('span', 'anomalous-ai-float-badge is-start');
    badge.append(icon('sparkle', 14));
    const titles = el('div', 'anomalous-ai-float-titles');
    titles.append(el('span', 'anomalous-ai-float-title', t('copilotNewTask')), el('span', 'anomalous-ai-float-brief', t('copilotHomeTitle')));
    const holder = el('div', 'anomalous-ai-float-tools');
    holder.append(...tools);
    head.append(badge, titles, holder);
    return head;
}

/**
 * The start, for the card's body. `ctx`: { draft (the words typed so far), setDraft(text), started(task)
 * (the new task, made), back: { title, go() } or null (the task the card showed before) }.
 */
export function startView(ctx) {
    const box = el('div', 'anomalous-ai-float-start');
    const field = el('textarea', 'anomalous-ai-float-start-input');
    field.rows = 2;
    field.maxLength = SAY_MAX;
    field.placeholder = t('copilotHomePlaceholder');
    field.setAttribute('aria-label', t('copilotHomeTitle'));
    field.value = ctx.draft || '';
    const note = el('div', 'anomalous-ai-float-error');
    const privacy = privacyRow(field, 'anomalous-ai-float-start-privacy');
    const go = iconButton('anomalous-ai-float-go', 'arrowUp', t('copilotHomeGo'), () => void send(), { iconOnly: true, size: 15 });
    async function send() {
        const text = field.value.trim();
        if (!text) return field.focus();
        if (go.disabled) return;
        go.disabled = field.disabled = true;
        note.textContent = '';
        try {
            const { title, about, switches, note: first } = canvasTask(text, { secret: privacy.isOn() });
            // Loaded when used, as the co-pilot's start loads it.
            const { createTask } = await import('./ui_ai_handoff.js');
            const made = await createTask(title, about, { switches, note: first });
            if (made) ctx.started(made);
        } catch (error) {
            note.textContent = error.message;
        } finally {
            go.disabled = field.disabled = false;
        }
    }
    field.addEventListener('input', () => ctx.setDraft(field.value));
    field.addEventListener('keydown', (event) => {
        event.stopPropagation(); // typing here is not the canvas's shortcuts
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            void send();
        }
    });
    const ask = el('div', 'anomalous-ai-float-start-ask');
    ask.append(field, go);
    const chips = el('div', 'anomalous-ai-float-start-wishes');
    chips.setAttribute('aria-label', t('copilotFromCanvas'));
    for (const key of CANVAS_WISHES) {
        const chip = el('button', 'anomalous-ai-float-start-wish', t(`copilotWish_${key}`));
        chip.type = 'button';
        chip.onclick = () => {
            field.value = t(`aiCanvasWish_${key}`);
            ctx.setDraft(field.value);
            field.focus();
        };
        chips.append(chip);
    }
    box.append(ask, note, privacy.row, chips);
    if (ctx.back) {
        const back = el('button', 'anomalous-ai-float-link anomalous-ai-float-start-back');
        back.type = 'button';
        back.append(icon('chevronLeft', 13), el('span', '', t('aiFloatBackTo', { task: ctx.back.title })));
        back.title = ctx.back.title;
        back.onclick = ctx.back.go;
        box.append(back);
    }
    return box;
}

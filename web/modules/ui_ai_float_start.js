/**
 * The canvas card's start (ui_ai_float.js): the co-pilot's start (ui_copilot_home.js) made small, so a
 * task can begin from the card on the canvas or in its desktop window over the AI app, never going
 * through the panel beside the canvas. One box ("What should the AI help with?"), the privacy switch
 * (the same one, remembered in this browser), at most three chips for the canvas in front
 * (ai_start_scenes.js canvasStarts), and, when the card showed a task before, the way back to it. What is
 * written, the way to start picked and what comes along are the co-pilot's start's too (ai_start_draft.js).
 * The task made stays on the card: the card follows it from its first word.
 */

import { frontTab, senseCanvas, watchCanvas } from './ai_canvas_sense.js';
import { clearStartDraft, fillDraft, holdsFilled, startDraft } from './ai_start_draft.js';
import { canvasStarts, isExample, rememberStart, startOf, startSentences, startTaskOf } from './ai_start_scenes.js';
import { translate as t } from './locales.js';
import { pictureItem } from './ui_ai_gallery_pick.js';
import { icon, iconButton } from './ui_ai_icons.js';
import { privacySwitch } from './ui_copilot_home.js';
import { drawBrought, readBrought } from './ui_copilot_home_attach.js';
import { canvasLabel } from './ui_copilot_home_scenes.js';

const SAY_MAX = 1000;
let watching = null; // the card has one start at a time

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/**
 * The start, for the card's body. `ctx`: { started(task) (the new task, made), back: { title, go() } or null
 * (the task the card showed before) }.
 */
export function startView(ctx) {
    const draft = startDraft;
    const box = el('div', 'anomalous-ai-float-start');
    const field = el('textarea', 'anomalous-ai-float-start-input');
    field.rows = 2;
    field.maxLength = SAY_MAX;
    field.placeholder = t('copilotHomePlaceholder');
    field.setAttribute('aria-label', t('copilotHomeTitle'));
    field.value = draft.text;
    const note = el('div', 'anomalous-ai-float-error');
    const clearNote = () => { note.textContent = ''; };
    const privacy = privacySwitch(field, { base: 'anomalous-ai-float-start-privacy', short: true, changed: (on) => { // the failure's words go, or come back
        if (draft.start === 'error' && holdsFilled(draft)) field.value = fillDraft(draft, startSentences('error', { why: senseCanvas().why, secret: on })[0]);
    } });
    const secret = el('div', 'anomalous-ai-float-start-privacy');
    secret.append(privacy.toggle, privacy.note);
    const tray = el('div', 'anomalous-copilot-home-tray');
    drawBrought(tray, draft, clearNote);
    const go = iconButton('anomalous-ai-float-go', 'arrowUp', t('copilotHomeGo'), () => void send(), { iconOnly: true, size: 15 });
    async function send() {
        const text = field.value.trim();
        const hasItems = draft.pictures.length > 0 || draft.notes.length > 0;
        if (!text && !hasItems) return field.focus();
        if (go.disabled) return;
        if (startOf(draft.start)?.scene === 'picture' && !draft.pictures.length) {
            note.textContent = t('aiStartNeedPicture');
            return;
        }
        const firstName = draft.pictures[0]?.title || draft.notes[0]?.name || '';
        const finalTitle = text || (firstName ? t('copilotHomeAttachTitle', { name: firstName }) : '');
        go.disabled = field.disabled = true;
        note.textContent = '';
        try {
            const { refs: brought, notes } = readBrought(draft);
            const { title, about, switches, note: first, refs } = startTaskOf(draft.start, finalTitle, { secret: privacy.isOn(), refs: brought, tab: frontTab() });
            // Loaded when used, as the co-pilot's start loads it.
            const { createTask } = await import('./ui_ai_handoff.js');
            const made = await createTask(title, about, { switches, note: first, refs, notes });
            if (!made) return;
            rememberStart(draft.start);
            clearStartDraft();
            ctx.started(made);
        } catch (error) {
            note.textContent = error.message;
        } finally {
            go.disabled = field.disabled = false;
        }
    }
    const chips = el('div', 'anomalous-ai-float-start-wishes');
    /** The canvas's chips; the way to start picked is the lit one (shown too when the co-pilot's start picked it), pressed again it goes. */
    function drawChips(sense) {
        chips.setAttribute('aria-label', canvasLabel(sense));
        const ids = canvasStarts(sense);
        const asked = startOf(draft.start);
        if (asked && !asked.form && !ids.includes(asked.id) && asked.scene !== 'canvas') ids.push(asked.id);
        chips.replaceChildren(...ids.map((id) => {
            const start = startOf(id);
            const on = id === draft.start && start.scene !== 'canvas';
            const chip = el('button', `anomalous-ai-float-start-wish${id === 'error' ? ' is-alert' : ''}${on ? ' is-on' : ''}`, start.name);
            chip.type = 'button';
            chip.dataset.start = id;
            chip.setAttribute('aria-pressed', String(on));
            chip.onclick = () => (on ? drop() : pick(start));
            return chip;
        }));
    }
    function drop() {
        draft.start = '';
        drawChips(senseCanvas());
        field.focus();
    }
    function pick(start) {
        const sense = senseCanvas();
        draft.start = start.id;
        field.value = fillDraft(draft, startSentences(start.id, { why: sense.why, secret: privacy.isOn() })[0], isExample(start.id));
        if (start.ask && start.scene === 'picture' && sense.picture) {
            const item = pictureItem({ type: 'image', folder: 'output', ...sense.picture }, true);
            if (!draft.pictures.some(have => have.id === item.id)) draft.pictures.push(item);
            drawBrought(tray, draft, clearNote);
        }
        note.textContent = '';
        drawChips(sense);
        field.focus();
    }
    field.addEventListener('input', () => {
        draft.text = field.value;
        const start = startOf(draft.start);
        if (start?.ask && start.scene === 'canvas' && !draft.text.includes(draft.filled)) draft.start = ''; // written over: the user's own words
    });
    field.addEventListener('keydown', (event) => {
        event.stopPropagation(); // typing here is not the canvas's shortcuts
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            void send();
        }
    });
    const ask = el('div', 'anomalous-ai-float-start-ask');
    ask.append(field, go);
    watching?.stop();
    watching = watchCanvas(drawChips, () => {
        if (!box.isConnected) {
            watching?.stop();
            watching = null;
            return true;
        }
        return chips.matches(':hover');
    });
    drawChips(watching.now());
    box.append(ask, tray, note, secret, chips);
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

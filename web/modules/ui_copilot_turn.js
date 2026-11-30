/**
 * "Your turn" in the AI co-pilot (ui_copilot.js): the one place where the user answers, right over the
 * message box, so the answer goes where one speaks. What waits first (copilot_events.js turnOf): an
 * approval (the gate's own card, ui_ai_gate.js), a pick among pictures (pressed in the conversation
 * above; here what is picked, "That one" and "Let the AI decide"), a choice (its options as buttons
 * here), a question to write (the message box below answers it, and says so), or a card that answers
 * itself (a plan, prompts: here a way to it). Nothing waiting: the bar is not there.
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { sendAnswer } from './ui_ai_panel.js';
import { gateCard } from './ui_ai_gate.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(className, label, onClick, title = '') {
    const node = el('button', className, label);
    node.type = 'button';
    if (title) node.title = title;
    node.onclick = onClick;
    return node;
}

/** Sends `body` as the answer to the turn's question; the error, if any, in `note`. */
async function answer(turn, body, note, ctx, buttons) {
    buttons.forEach((node) => { node.disabled = true; });
    try {
        await sendAnswer(ctx.taskId, { step: turn.step.id, block: turn.block.id, ...body });
        ctx.answered(turn);
    } catch (error) {
        note.textContent = error.message;
        buttons.forEach((node) => { node.disabled = false; });
    }
}

function head(text, kind) {
    const line = el('div', 'anomalous-copilot-turn-head');
    line.append(el('span', 'anomalous-copilot-turn-tag', t('copilotYourTurn')), icon(kind === 'gate' ? 'shield' : 'question', 14),
        el('span', 'anomalous-copilot-turn-question', text));
    return line;
}

function picksTurn(turn, ctx) {
    const box = [];
    const items = Array.isArray(turn.block.items) ? turn.block.items : [];
    const picked = [...ctx.picked(turn.step.id, turn.block.id)];
    const numbers = picked.map(id => items.findIndex(item => item.id === id) + 1).filter(Boolean);
    const note = el('div', 'anomalous-copilot-turn-error');
    const status = el('div', 'anomalous-copilot-turn-status', numbers.length
        ? t('copilotPickedNumbers', { numbers: numbers.join(t('copilotListJoin')) })
        : t(turn.block.multiple ? 'copilotPickSome' : 'copilotPickOne'));
    const take = button('anomalous-copilot-turn-go', t('copilotTakeIt'), () => answer(turn, { choice: picked }, note, ctx, [take, skip]));
    take.disabled = !picked.length;
    const skip = button('anomalous-copilot-turn-skip', t('aiPanelSkip'), () => answer(turn, { skip: true }, note, ctx, [take, skip]));
    const row = el('div', 'anomalous-copilot-turn-actions');
    row.append(status, take, skip);
    box.push(row, note);
    return box;
}

function choicesTurn(turn, ctx) {
    const note = el('div', 'anomalous-copilot-turn-error');
    const options = Array.isArray(turn.block.options) ? turn.block.options : [];
    const row = el('div', 'anomalous-copilot-turn-options');
    const buttons = [];
    const chosen = new Set();
    for (const option of options) {
        const label = option.label_key ? t(option.label_key) : option.label;
        const node = button(`anomalous-copilot-option${option.recommended ? ' is-recommended' : ''}`, label, () => {
            if (!turn.block.multiple) return void answer(turn, { choice: [option.id] }, note, ctx, buttons);
            if (chosen.has(option.id)) chosen.delete(option.id);
            else chosen.add(option.id);
            node.classList.toggle('is-picked', chosen.has(option.id));
            send.disabled = !chosen.size;
        }, option.detail || '');
        buttons.push(node);
        row.append(node);
    }
    const send = turn.block.multiple ? button('anomalous-copilot-turn-go', t('copilotTakeThese'), () => answer(turn, { choice: [...chosen] }, note, ctx, buttons)) : null;
    if (send) {
        send.disabled = true;
        buttons.push(send);
    }
    const skip = button('anomalous-copilot-turn-skip', t('aiPanelSkip'), () => answer(turn, { skip: true }, note, ctx, buttons));
    buttons.push(skip);
    row.append(...(send ? [send] : []), skip);
    const hint = turn.block.other === false ? null : el('div', 'anomalous-copilot-turn-hint', t('copilotOrType'));
    return [row, ...(hint ? [hint] : []), note];
}

function inputTurn(turn, ctx) {
    const note = el('div', 'anomalous-copilot-turn-error');
    const skip = button('anomalous-copilot-turn-skip', t('aiPanelSkip'), () => answer(turn, { skip: true }, note, ctx, [skip]));
    const row = el('div', 'anomalous-copilot-turn-actions');
    row.append(el('div', 'anomalous-copilot-turn-status', t('copilotTypeBelow')), skip);
    return [row, note];
}

function cardTurn(turn, ctx) {
    const row = el('div', 'anomalous-copilot-turn-actions');
    row.append(el('div', 'anomalous-copilot-turn-status', t('copilotAnswerInCard')),
        button('anomalous-copilot-turn-go', t('copilotGoThere'), () => ctx.scrollTo(`panel:${turn.step.id}`)));
    return [row];
}

/**
 * Draws `turn` (copilot_events.js turnOf, or null) into `holder`. `ctx`: {taskId, picked(stepId, blockId) → Set,
 * answered(turn), changed(), scrollTo(eventKey)}. Returns whether the message box answers it (a question to write, or a choice's own words).
 */
export function drawTurn(holder, turn, ctx) {
    holder.hidden = !turn;
    if (!turn) {
        holder.replaceChildren();
        return false;
    }
    if (turn.type === 'gate') {
        holder.replaceChildren(head(t(`aiGateQ_${turn.step.gate?.gate}`), 'gate'), gateCard(turn.step, ctx.taskId, ctx.changed) || el('div'));
        return false;
    }
    const block = turn.block;
    const question = block.question || turn.step.panel?.title || '';
    const parts = block.type === 'picks' ? picksTurn(turn, ctx)
        : block.type === 'choices' ? choicesTurn(turn, ctx)
            : block.type === 'input' ? inputTurn(turn, ctx)
                : cardTurn(turn, ctx);
    holder.replaceChildren(head(question, 'ask'), ...parts);
    return block.type === 'input' || (block.type === 'choices' && block.other !== false);
}

/**
 * Under the co-pilot's conversation while no AI has taken the task (ui_copilot.js): the sentence to paste into the
 * AI app, Copy, and how to connect one for someone who never did. Copying is the moment the user leaves for the AI
 * app, so where the browser has the desktop window the main button does both: copies, then puts the task's card
 * on the desktop over every app (ui_ai_float_pip.js), where the user still sees it while they paste.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { icon } from './ui_ai_icons.js';
import { notifyLine } from './ui_ai_notify.js';
import { openConnectGuide, sentenceForAi } from './ui_ai_connect.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

/** Copies `sentence`; says on `button` whether it went. Resolves whether it did. */
async function copy(sentence, button, words) {
    try {
        await navigator.clipboard.writeText(sentence);
        words.textContent = t('copilotCopied');
        return true;
    } catch (_) {
        words.textContent = t('copilotCopyFailed');
        button.classList.add('is-failed');
        return false;
    }
}

/**
 * Draws the hand-off card for `task` into `box`. `connected`: an AI app has called AMB before (the short line then);
 * `toDesk()`: the desktop window, or null where the browser has none.
 */
export function drawHandoff(box, task, { connected, toDesk }) {
    const sentence = connected ? t('aiHandSentence', { task: taskTitle(task) }) : sentenceForAi(taskTitle(task));
    const card = el('div', 'anomalous-copilot-handoff');
    card.append(el('div', 'anomalous-copilot-handoff-title', t('copilotNobodyYet')), el('div', 'anomalous-copilot-handoff-say', t('copilotPasteThis')));
    const line = el('div', 'anomalous-copilot-handoff-line');
    const only = el('button', `anomalous-copilot-chip ${toDesk ? 'is-quiet' : 'is-strong'}`, t(toDesk ? 'copilotCopyOnly' : 'copilotCopy'));
    only.type = 'button';
    only.onclick = () => void copy(sentence, only, only);
    line.append(el('span', 'anomalous-copilot-handoff-sentence', sentence), only);
    card.append(line);
    if (toDesk) {
        const both = el('button', 'anomalous-copilot-handoff-desk');
        both.type = 'button';
        const words = el('span', '', t('copilotCopyAndDesk'));
        both.append(icon('popout', 16), words);
        both.title = t('copilotCopyAndDeskTip');
        // Copied first, from ComfyUI's own window: once the desktop window has the focus, this one may no longer copy.
        both.onclick = async () => { if (await copy(sentence, both, words)) toDesk(); };
        card.append(both, el('div', 'anomalous-copilot-handoff-why', t('copilotCopyAndDeskWhy')));
    }
    if (!connected) {
        const connect = el('button', 'anomalous-copilot-link', t('copilotConnectSteps'));
        connect.type = 'button';
        connect.onclick = () => openConnectGuide();
        card.append(connect);
    }
    const notify = notifyLine(); // a desktop notice when the AI wants the user, while they are elsewhere
    if (notify) card.append(notify);
    box.replaceChildren(card);
}

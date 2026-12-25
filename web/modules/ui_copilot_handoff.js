/**
 * Under the co-pilot's conversation while a task needs an AI (copilot_events.js needsAi: a new one, a finished one the
 * user wrote to again, one whose AI has long gone quiet; ui_copilot_sync.js): an AI app opened with the
 * sentence for it already in the box (ui_ai_app.js), the sentence to copy into any other, and how to connect one for
 * someone who never did. Opening the app is the moment the user leaves for it, so where the browser has the desktop
 * window the task's card goes there on the same press (ui_ai_float_pip.js), over every app.
 */

import { translate as t } from './locales.js';
import { appButtons, autoLine, copySentence, handSentence, handedOf, openedHint } from './ui_ai_app.js';
import { openConnectGuide } from './ui_ai_connect.js';
import { notifyLine } from './ui_ai_notify.js';
import { button, el } from './ui_dom.js';

/**
 * Draws the hand-off card for `task` into `box`. `ways`: { connected: an AI app has called AMB before (the short
 * sentence then), toDesk(): the desktop window, or null where the browser has none }.
 */
export function drawHandoff(box, task, ways) {
    const { app } = handedOf(task.id);
    const sentence = handSentence(task, ways.connected);
    const take = doc => copySentence(sentence, doc);
    const card = el('div', 'anomalous-copilot-handoff');
    card.append(el('div', 'anomalous-copilot-handoff-title', app ? t('aiAppOpened', { app }) : t(task.client ? 'copilotBringAi' : 'copilotNobodyYet')));
    if (!ways.connected) card.append(button('anomalous-copilot-link', t('copilotConnectSteps'), () => openConnectGuide())); // first, in view on a short window too
    const hint = el('div', 'anomalous-copilot-handoff-say', app ? openedHint(app) : t('aiAppHint'));
    card.append(hint, appButtons({ take, taskId: task.id, opened: () => { drawHandoff(box, task, ways); ways.toDesk?.(); }, none: () => hint.remove() }));
    const auto = autoLine();
    if (auto) card.append(auto);
    const copy = button('anomalous-copilot-chip is-quiet', t('copilotCopy'), async () => {
        copy.textContent = t((await take(document)).ok ? 'copilotCopied' : 'copilotCopyFailed');
    });
    const line = el('div', 'anomalous-copilot-handoff-line');
    line.append(el('span', 'anomalous-copilot-handoff-sentence', sentence), copy);
    card.append(el('div', 'anomalous-copilot-handoff-say', t('copilotPasteThis')), line);
    const notify = notifyLine(); // a desktop notice when the AI wants the user, while they are elsewhere
    if (notify) card.append(notify);
    box.replaceChildren(card);
}

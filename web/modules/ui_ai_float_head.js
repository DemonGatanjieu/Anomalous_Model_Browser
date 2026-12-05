/**
 * The head of the AI's canvas card (ui_ai_float.js): its badge (an icon by what goes on), the task's name and a
 * short state, and the card's buttons in the order every AI window keeps (desktop window, smaller, bigger, close);
 * or, as the start (ui_ai_float_start.js), "New task" and the question. The card says what each button does.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { icon } from './ui_ai_icons.js';
import { floatTool } from './ui_ai_float_parts.js';
import { supportsDesktopPip } from './ui_ai_float_pip.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/** The badge's icon for `view` (ai_float_state.js floatState). */
export function badgeIcon(view) {
    if (view.kind === 'gate') return 'shield';
    if (view.kind === 'ask') return 'question';
    if (view.kind === 'halt') return view.step?.pause ? 'pause' : 'stop';
    if (view.kind === 'done') return 'check';
    if (view.kind === 'error') return 'alert';
    if (view.kind === 'waiting' || view.kind === 'idle') return 'clock';
    if (view.kind === 'run' || view.kind === 'tool' || view.kind === 'thinking') return 'thinking';
    return 'sparkle';
}

/** The desktop window's button (to it, or back to the canvas from in it; always in sight), where the browser has one. */
export const deskButtons = ({ desktop, toDesk, toCanvas }) => (!supportsDesktopPip() ? [] : [desktop
    ? floatTool('pip', t('aiFloatDock'), toCanvas)
    : floatTool('popout', t('aiFloatPopout'), toDesk, { title: t('copilotDesktopTip'), extra: ' is-popout' })]);

function frame(badgeName, title, brief, tools) {
    const head = el('div', 'anomalous-ai-float-head');
    head.title = t('aiFloatDrag');
    const badge = el('span', 'anomalous-ai-float-badge');
    badge.append(icon(badgeName, 14));
    const name = el('span', 'anomalous-ai-float-title', title);
    name.title = title;
    const titles = el('div', 'anomalous-ai-float-titles');
    titles.append(name, el('span', 'anomalous-ai-float-brief', brief));
    const holder = el('div', 'anomalous-ai-float-tools');
    holder.append(...tools);
    head.append(badge, titles, holder);
    return head;
}

/**
 * The head over `task`. `on`: { folded, sayOpen, desktop, rehearsing, say(), pause() (null: it cannot be paused),
 * start(), toDesk(), toCanvas(), fold(), open(), close() }. Message and Pause are now-and-then tools (is-extra):
 * they show while the card is under the pointer or the keyboard (always on a touch screen); the rest always do.
 */
export function taskHead(task, view, on) {
    const tools = [];
    if (!on.folded && !task.ended) {
        const say = floatTool('chat', t('aiFloatSay'), on.say, { extra: ' is-say is-extra' });
        say.setAttribute('aria-expanded', String(on.sayOpen));
        tools.push(say);
    }
    if (!on.folded && on.pause) tools.push(floatTool('pause', t('aiPause'), on.pause, { title: `${t('aiPause')} · ${t('aiPauseHint')}`, extra: ' is-extra' }));
    if (!on.folded && !on.rehearsing) tools.push(floatTool('plus', t('copilotNewTask'), on.start, { title: t('aiFloatNewTip') })); // the next task starts here
    tools.push(...deskButtons(on));
    if (!on.desktop) { // smaller here is folding into a line
        tools.push(floatTool(on.folded ? 'chevronDown' : 'chevronUp', t(on.folded ? 'aiFloatUnfold' : 'aiFloatFold'), on.fold,
            { title: t(on.folded ? 'aiFloatUnfoldTip' : 'aiFloatFoldTip') }));
    }
    tools.push(floatTool('expand', t('aiFloatOpen'), on.open, { title: t('aiFloatOpenTip') }));
    if (!on.folded) tools.push(floatTool('close', t('aiFloatClose'), on.close));
    return frame(badgeIcon(view), taskTitle(task), '', tools);
}

/** The start's head: "New task", the question under it, then `tools` (the window's buttons, made by the card). */
export function startHead(tools) {
    const head = frame('sparkle', t('copilotNewTask'), t('copilotHomeTitle'), tools);
    head.querySelector('.anomalous-ai-float-badge').classList.add('is-start');
    return head;
}

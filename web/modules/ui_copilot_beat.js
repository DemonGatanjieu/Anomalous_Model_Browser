/**
 * The beat of the AI co-pilot (ui_copilot.js): one line always saying what the AI does now (copilot_events.js
 * beatOf): waiting for an AI, waiting for the user's answer or OK, making pictures (where the run stands, a bar,
 * the time and Stop), busy with a tool, thinking (Pause), done, stopped by a failure, paused, or quiet for a
 * while: then for how long, and "Copy a nudge", a line for the user to give the AI to come back.
 */

import { translate as t } from './locales.js';
import { taskTitle } from './ai_task_title.js';
import { beatOf, pictureCount } from './copilot_events.js';
import { canHalt, pauseTask } from './ui_ai_halt.js';
import { clock, progressWords, stopButton } from './ui_ai_run_live.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

/** Draws the beat of `task` into `box`; `refresh()` reads the task again after Stop or Pause. */
export function drawBeat(box, task, refresh) {
    box.hidden = !task;
    if (!task) return;
    const beat = beatOf(task);
    box.className = `anomalous-copilot-beat is-${beat.kind}${beat.busy ? ' is-busy' : ''}`;
    const words = el('span', 'anomalous-copilot-beat-words');
    let extra = null;
    if (beat.kind === 'run') {
        const { words: where, share } = progressWords(beat.progress || { state: 'submitting' });
        words.textContent = t('copilotBeat_run', { where });
        extra = el('span', 'anomalous-copilot-beat-bar');
        const fill = el('i');
        if (share === null) extra.classList.add('is-unknown');
        else fill.style.width = `${Math.round(share * 100)}%`;
        extra.append(fill);
    } else if (beat.kind === 'tool' && beat.step) {
        const named = t(`aiTool_${beat.step.tool}`);
        words.textContent = t('copilotBeat_tool', { what: named.startsWith('aiTool_') ? beat.step.tool : named });
    } else if (beat.kind === 'done') {
        const count = pictureCount(task);
        words.textContent = count ? t('copilotBeat_doneMade', { count }) : t('copilotBeat_done');
    } else if (beat.kind === 'idle') {
        words.textContent = t('copilotBeat_idleFor', { time: quietFor(task) });
    } else {
        words.textContent = t(`copilotBeat_${beat.kind}`);
    }
    const dot = el('span', 'anomalous-copilot-beat-dot');
    const parts = [dot, words];
    if (extra) parts.push(extra);
    if (beat.kind === 'run') parts.push(el('span', 'anomalous-copilot-beat-clock', clock(beat.seconds)), stopButton(task.id, beat.step.id, refresh, true));
    else if (beat.busy && canHalt(task)) {
        const pause = el('button', 'anomalous-copilot-beat-act', t('copilotPause'));
        pause.type = 'button';
        pause.onclick = () => pauseTask(task, refresh);
        parts.push(pause);
    } else if (beat.kind === 'idle') {
        parts.push(nudgeButton(task)); // the AI went quiet: a line for the user to give it, to come back
    }
    box.replaceChildren(...parts);
}

/** How long the AI of `task` has been quiet, in words ("12 分钟", "3 小时"). */
function quietFor(task) {
    const last = (task.steps || []).filter(step => step.kind !== 'user').reduce((at, step) => Math.max(at, step.at || 0), task.started || 0);
    const minutes = Math.max(1, Math.round((Date.now() / 1000 - last) / 60));
    return minutes < 90 ? t('copilotMinutes', { count: minutes }) : t('copilotHours', { count: Math.round(minutes / 60) });
}

/** "Copy a nudge": the line that sends the AI back to this task, for the user to paste into the AI app. */
function nudgeButton(task) {
    const node = el('button', 'anomalous-copilot-beat-act', t('copilotNudge'));
    node.type = 'button';
    node.title = t('copilotNudgeLine', { task: taskTitle(task) });
    node.onclick = async () => {
        try {
            await navigator.clipboard.writeText(t('copilotNudgeLine', { task: taskTitle(task) }));
            node.textContent = t('copilotNudgeCopied');
        } catch (_) {
            node.textContent = t('copilotCopyFailed');
        }
    };
    return node;
}

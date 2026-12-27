/**
 * The beat of the AI co-pilot (ui_copilot.js): one line always saying what the AI does now (copilot_events.js
 * beatOf): waiting for an AI, waiting for the user's answer or OK, making pictures (where the run stands, a bar,
 * the time and Stop, whether the AI comes back by itself after it), being called back, a run over that the AI has not heard of, busy with a tool, thinking (Pause), done, stopped by a failure, paused, or quiet for a
 * while: then for how long, and (as after such a run) "Copy a nudge", a line for the user to give the AI to come back (quiet for long, the
 * hand-off card under the conversation has it: needsAi).
 */

import { translate as t } from './locales.js';
import { beatOf, needsAi, pictureCount } from './copilot_events.js';
import { copySentence, handSentence } from './ui_ai_app.js';
import { canHalt, pauseTask } from './ui_ai_halt.js';
import { clock, progressWords, stopButton } from './ui_ai_run_live.js';
import { el } from './ui_dom.js';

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
        words.textContent = t(beat.step.listening ? 'copilotBeat_runBack' : 'copilotBeat_run', { where });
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
    } else if (['idle', 'ran'].includes(beat.kind) && !needsAi(task)) parts.push(nudgeButton(task));
    box.replaceChildren(...parts);
}

/** How long the AI of `task` has been quiet, in words ("12 分钟", "3 小时", "4 天"). */
function quietFor(task) {
    const last = (task.steps || []).filter(step => step.kind !== 'user').reduce((at, step) => Math.max(at, step.at || 0), task.started || 0);
    const minutes = Math.max(1, Math.round((Date.now() / 1000 - last) / 60));
    if (minutes < 90) return t('copilotMinutes', { count: minutes });
    return minutes < 48 * 60 ? t('copilotHours', { count: Math.round(minutes / 60) }) : t('copilotDays', { count: Math.round(minutes / 1440) });
}

/** "Copy a nudge": the line that sends the AI back to this task, for the user to paste into the AI app. */
function nudgeButton(task) {
    const node = el('button', 'anomalous-copilot-beat-act', t('copilotNudge'));
    node.type = 'button';
    const line = node.title = handSentence(task, true);
    node.onclick = async () => {
        node.textContent = t((await copySentence(line)).ok ? 'copilotNudgeCopied' : 'copilotCopyFailed');
    };
    return node;
}

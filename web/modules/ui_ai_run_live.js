/**
 * A run the AI started, while it goes (api/ai_task_runs.py, api/ai_run_watch.py): where it stands in one line
 * (progressWords: queued, the node and its steps, the percent), the time left as a clock, the graphics card's
 * memory, and the stop button (api/ai_run_control.py).
 */

import { translate as t } from './locales.js';
import { anomalousAlert } from './ui_dialog.js';
import { icon } from './ui_ai_icons.js';
import { el } from './ui_dom.js';

/** "1:05" / "12 s" for `seconds`. */
export function clock(seconds) {
    const whole = Math.max(0, Math.round(seconds));
    if (whole < 60) return t('aiRunSeconds', { seconds: whole });
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    const rest = String(whole % 60).padStart(2, '0');
    return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

/** "3.9 / 12 GB" free of all. */
export function memory(vram) {
    const gb = mb => (mb / 1024).toFixed(mb >= 10240 ? 0 : 1);
    return t('aiRunVram', { free: gb(vram.free_mb), total: gb(vram.total_mb) });
}

/** The stop button of run step `stepId` in task `taskId`; `stopped()` after the server took it.
 * `stopping`: the run was stopped already and ends when its node does (ComfyUI stops between nodes). */
export function stopButton(taskId, stepId, stopped = () => {}, compact = false, stopping = false) {
    const node = el('button', `anomalous-ai-run-stop${compact ? ' is-compact' : ''}${stopping ? ' is-busy' : ''}`);
    node.type = 'button';
    node.title = t(stopping ? 'aiRunStoppingHint' : 'aiRunStopHint');
    node.disabled = stopping;
    node.append(icon('stop', compact ? 13 : 14));
    if (!compact) node.append(el('span', '', t(stopping ? 'aiRunStopping' : 'aiRunStop')));
    node.onclick = async (event) => {
        event.stopPropagation();
        node.disabled = true;
        node.classList.add('is-busy');
        try {
            const response = await fetch(`/anomalous/ai_tasks/${encodeURIComponent(taskId)}/runs/${encodeURIComponent(stepId)}/stop`, { method: 'POST' });
            const answer = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(answer.error || response.statusText);
            node.replaceChildren(icon('stop', compact ? 13 : 14), ...(compact ? [] : [el('span', '', t('aiRunStopping'))]));
            stopped();
        } catch (error) {
            node.disabled = false;
            node.classList.remove('is-busy');
            await anomalousAlert(error.message);
        }
    };
    return node;
}

/** Where a run stands in words, and how far it is (0…1, or null while that is not known). */
export function progressWords(progress) {
    if (progress.state === 'submitting') return { words: t('aiExecution_submitting'), share: null };
    if (progress.state === 'queued') return { words: t('aiRunQueued', { ahead: progress.ahead }), share: null };
    const parts = [];
    if (progress.prompts > 1) parts.push(t('aiRunPrompt', { at: progress.prompt, count: progress.prompts }));
    if (progress.node) parts.push(progress.max > 1 ? `${progress.node} ${progress.value}/${progress.max}` : progress.node);
    if (progress.nodes) parts.push(t('aiRunNodes', { done: progress.nodes_done, count: progress.nodes }));
    let share = null;
    if (Number.isFinite(progress.percent)) share = progress.percent / 100;
    else if (progress.max > 1) share = progress.value / progress.max;
    else if (progress.nodes) share = progress.nodes_done / progress.nodes;
    return { words: parts.join(' · ') || t('aiRunRunning'), share: share === null ? null : Math.min(1, Math.max(0, share)) };
}


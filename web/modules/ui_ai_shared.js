/**
 * What the parts of the AI page share: AMB's window, the task shown, its canvas entries, the player and
 * the way to a run's map; and how a result or a privacy note leads back to its step in the timeline. It imports
 * nothing, so it stands before any of them runs: ui_ai_workbench.js writes here as it loads, and ComfyUI may run
 * any of AMB's modules first (tests/module_cycles.mjs).
 */

export const shared = { owner: null, taskId: null, entries: new Map(), player: null, openMap: null };

/** Brings the timeline's row of step `id` into view and marks it a moment (a narrow window shows the timeline first). */
export function showStepRow(id) {
    document.querySelector('.anomalous-ai.shows-stage .anomalous-ai-stage .anomalous-ai-tab')?.click();
    requestAnimationFrame(() => {
        const row = document.querySelector(`.anomalous-ai-timeline [data-step-ids~="${CSS.escape(id)}"]`);
        if (!row) return;
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        row.classList.add('is-flash');
        setTimeout(() => row.classList.remove('is-flash'), 1600);
    });
}

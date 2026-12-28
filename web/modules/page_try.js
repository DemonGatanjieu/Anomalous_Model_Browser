/**
 * 跑一张看看: the values changed on a workflow's page run once before they are saved, off the canvas
 * (off_canvas_runs.js), from the same noise as the newest picture of the values they were changed from, so what
 * differs between the two is what was changed. One a page at a time, kept while ComfyUI's page is open, so the
 * picture is there on coming back. No DOM.
 */

import { outcomeOf, refusal } from './job_sheet_plan.js';
import { followRun, picturesOf, problemsOf, queueWorkflow, recordOf, seedsIn, takeBack, workflowInPicture } from './off_canvas_runs.js';
import { pageWatchers } from './page_watchers.js';

const tries = new Map(); // `card#preset` → { edits, state: 'sending' | 'waiting' | 'drawing' | 'done' | 'failed' | 'stopped', share, why, images, sameNoise, id }
const watchers = pageWatchers();
const keyOf = (card, preset) => `${card}#${preset || ''}`;

export const tryOf = (card, preset) => tries.get(keyOf(card, preset)) || null;
/** The run of page `from`, a ComfyUI workflow, goes with it to card `to` made of it (comfy_card.js). */
export function moveTries(from, to) {
    const run = tryOf(from, '');
    if (run && tries.delete(keyOf(from, ''))) tries.set(keyOf(to, ''), run);
}
export const trying = run => ['sending', 'waiting', 'drawing'].includes(run?.state);
/** `draw(key)` at every change of a run while `node` is on the page. */
export const watchTries = (node, draw) => watchers.add(node, draw);

function tell(run, change) {
    Object.assign(run, change);
    for (const draw of watchers.live()) draw();
}

/** The seeds picture `image` was made with; null when it does not say. */
async function seedsOf(image) {
    try {
        return image ? await seedsIn(await workflowInPicture(image)) : null;
    } catch (error) {
        console.warn('[AMB] A picture does not say its seeds: a new one is used.', error);
        return null;
    }
}

/** Runs `workflow`, card `card`'s (its preset `preset`'s) with `edits` over it, once; `beside`: the picture it will be held against, or null. */
export async function tryOnce({ card, preset, workflow, edits, beside }) {
    if (trying(tryOf(card, preset))) return;
    const run = { edits, state: 'sending', share: null, why: '', images: [], sameNoise: false, id: '' };
    tries.set(keyOf(card, preset), run);
    tell(run, {});
    try {
        const problems = await problemsOf(workflow);
        if (problems.length) throw new Error(problems.slice(0, 3).join('\n'));
        const seeds = await seedsOf(beside);
        const { id } = await queueWorkflow(workflow, seeds);
        if (run.state === 'stopped') return void takeBack(id);
        tell(run, { id, state: 'waiting', sameNoise: Boolean(seeds?.length) });
        followRun(id, { drawing: share => trying(run) && tell(run, { state: 'drawing', share: share ?? run.share }), ended: () => void ended(run) });
    } catch (error) {
        if (run.state !== 'stopped') tell(run, { state: 'failed', why: refusal(error) });
    }
}

async function ended(run) {
    const record = await recordOf(run.id);
    if (!trying(run)) return;
    const { outcome, why } = outcomeOf(record);
    tell(run, { state: { ok: 'done', error: 'failed' }[outcome] || 'stopped', why, images: outcome === 'ok' ? picturesOf(record) : [] });
}

export function stopTry(run) {
    if (!trying(run)) return;
    const { id } = run;
    tell(run, { state: 'stopped' });
    if (id) void takeBack(id);
}

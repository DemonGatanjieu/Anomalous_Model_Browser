/**
 * The pretend AI app of the newcomer mode (review_sandbox_data.js): what /anomalous/ai_tasks, ai_callers and
 * ai_starters say there, so the way from "no AI yet" to the first picture can be walked without one. The tasks are the
 * workbench rehearsal's (review_workbench_data.js), from an empty list. The app does one thing per press in the review
 * console (nextMove, moveOn): it connects, takes the task that waits for it and starts a run, finishes the picture;
 * then it waits for what is written to it next. Nothing here is the user's, and nothing leaves the page.
 */

import { DEMO_PICTURES, answerWorkbenchRequest, createWorkbenchStore, demoStep } from './review_workbench_data.js';

const TASKS = '/anomalous/ai_tasks';
const APP = 'Claude Desktop';

export const createSandboxAi = () => ({ store: createWorkbenchStore({ scene: 'welcome', idPrefix: 'sandbox_', preview: false }), calledAt: 0, made: 0 });

const newest = ai => [...ai.store.tasks.values()].filter(task => !task.ended).sort((a, b) => b.updated - a.updated);
const running = task => task.steps.find(step => step.kind === 'run' && step.state === 'running');
/** Whether the user said something the app has not taken up: the task itself, or a message after its last step. */
const owed = task => task.waiting || task.steps.at(-1)?.kind === 'user';

/** What the app would do next: 'picture', 'take', 'connect', or 'wait' (for the user). */
export function nextMove(ai) {
    const tasks = newest(ai);
    if (tasks.some(running)) return 'picture';
    if (tasks.some(owed)) return 'take';
    return ai.calledAt ? 'wait' : 'connect';
}

/** The app does it; returns the id of the task it was about, '' when it only connected. `now` in ms. */
export function moveOn(ai, { locale = 'zh', now = Date.now() } = {}) {
    const say = (zh, en) => (locale === 'zh' ? zh : en);
    const at = now / 1000;
    const move = nextMove(ai);
    if (move === 'wait') return '';
    ai.calledAt = at;
    if (move === 'connect') return '';
    const task = newest(ai).find(move === 'take' ? owed : running);
    const add = (kind, tool, extra) => task.steps.push(demoStep(`ai-${task.steps.length + 1}`, kind, tool, at, extra));
    if (move === 'take') {
        Object.assign(task, { client: APP, waiting: false });
        add('look', 'describe_canvas');
        add('canvas', 'set_prompt', { stage: 'prompt' });
        add('run', 'run_workflow', { state: 'running', stage: 'picture', prompt_ids: [`preview-sandbox-${++ai.made}`],
            progress: { state: 'running', node: 'KSampler', value: 12, max: 20, percent: 60 } });
    } else {
        const run = running(task);
        delete run.progress;
        Object.assign(run, { state: 'done', ms: 42000, verdict: null, results: [DEMO_PICTURES[(ai.made - 1) % DEMO_PICTURES.length]] });
        add('note', 'report', { text: say('小图出来了（演练用的假图）。哪里想改，直接跟我说。', 'Here is the small picture (a pretend one). Tell me what to change.') });
    }
    task.updated = at;
    return task.id;
}

/** The answer to a request about the AI's tasks, {status, body}, or null when it is not one. `now` in ms. */
export function answerAi(ai, { method, path, query, body, now, models = 0 }) {
    const came = [...ai.store.tasks.values()].some(task => task.client);
    if (method === 'GET' && path === '/anomalous/ai_callers') return { status: 200, body: { last: ai.calledAt ? { client: APP, at: ai.calledAt } : null } };
    if (method === 'GET' && path === '/anomalous/ai_starters') {
        return { status: 200, body: { workflows: [], download_asks: true, app: came ? { client: APP, when: ai.calledAt, tools: 'all' } : null, came, models } };
    }
    if (path !== TASKS && !path.startsWith(`${TASKS}/`)) return null;
    const answer = answerWorkbenchRequest(ai.store, { method, path, query, body, now: now / 1000 });
    return { status: answer.status, body: answer.status === 200 && path === TASKS && method === 'POST' ? { ...answer.body, recent_client: came } : answer.body };
}

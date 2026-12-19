/**
 * "Your first picture, step by step" (「第一张图，跟着做」): where a newcomer stands on the way to the first picture
 * an AI makes for them, in four steps: connect an AI app, say one thing, paste the line into the AI app, see the
 * picture. It only follows what really happened (an app called, a task was made, an AI took it, a picture is there),
 * so a step can be done out of order and ticks itself. Begun for someone no AI ever took a task for, over with the
 * first picture or when they skip it, and then it never comes back; remembered in this browser (KEY):
 *   'on' | 'said' (they say an app is connected) | 'connected' (an app did call) | 'over'.
 * Drawn by ui_first_picture.js on the co-pilot's start, over a task's conversation and on the canvas card.
 * No DOM here: tests/first_picture.mjs.
 */

import { onlyLooked } from './ai_start_scenes.js';

const KEY = 'anomalous_ai_first_picture';
const RUNNING = ['on', 'said', 'connected'];
export const FIRST_STEPS = ['connect', 'say', 'hand', 'see'];

let held = false; // a rehearsal of made-up tasks is neither the user's first picture nor the end of their way to it
let finished = null; // the task whose first picture was just made: its "there it is" stays until it is answered

function kept() {
    try { return localStorage.getItem(KEY) || ''; } catch { return ''; }
}

function keep(value) {
    try { localStorage.setItem(KEY, value); } catch { /* without storage there is no guide: nothing could end it */ }
}

/** The workbench rehearsal's tasks (review_workbench.js) neither show the guide nor move it. */
export const holdFirstPicture = (on) => { held = Boolean(on); };

/** Whether the guide is on its way. */
export const firstPictureOn = () => !held && RUNNING.includes(kept());

/** Whether an AI app did call AMB while the guide watched: it needs only the short line then. */
export const firstPictureCalled = () => kept() === 'connected';

/** Who is there, once the tasks were read ('new' | 'used', ai_start_scenes.js familiarity): settles it once for this browser. */
export function beginFirstPicture(who) {
    if (held || kept() || !['new', 'used'].includes(who)) return;
    keep(who === 'new' ? 'on' : 'over');
}

/** An AI app called (`sure`), or the user says one is connected. */
export function noteConnected(sure = true) {
    if (!firstPictureOn() || kept() === 'connected') return;
    keep(sure ? 'connected' : 'said');
}

/** Skipped, or seen to its end. */
export function endFirstPicture() {
    finished = null;
    if (!held) keep('over');
}

/** Forgets the task just finished (another browser state is in front: review_sandbox.js). */
export const forgetFirstPicture = () => { finished = null; };

/** The steps with what is ticked: every one before `at`, connecting only when an app is known to be there. */
function steps(at, connected) {
    const now = FIRST_STEPS.indexOf(at);
    return FIRST_STEPS.map((id, index) => ({ id, now: id === at, done: at === 'done' || (index < now && (id !== 'connect' || connected)) }));
}

const view = (at, connected, more = {}) => ({ at, steps: steps(at, connected), ...more });

/**
 * Where they stand on the co-pilot's start, or null when the guide is not on: {at, steps, task}. `at`: 'connect',
 * 'say', 'send' shown as 'say' (`writing`: there are words in the box), 'hand' (`task` waits for an AI), 'see' (an
 * AI is on `task`). A picture made meanwhile, wherever it was seen, ends the guide.
 */
export function firstPictureStart({ tasks, connected = false, writing = false }) {
    if (!firstPictureOn()) return null;
    if (tasks.some(task => task.images > 0)) {
        endFirstPicture();
        return null;
    }
    if (connected) noteConnected();
    const there = kept() !== 'on';
    const [task] = tasks.filter(item => !item.chat_only && !item.removed && !onlyLooked(item)).sort((a, b) => b.updated - a.updated);
    if (!writing && task && !task.ended) return view(task.client ? 'see' : 'hand', there || Boolean(task.client), { task });
    if (writing) return view('say', there, { writing });
    return view(there ? 'say' : 'connect', there);
}

/**
 * Where they stand with `task` in front (its record; `pictures`: how many it made), or null: 'hand' until an AI took
 * it, 'see' while one works, 'done' once the first picture is there (the guide is over then, and this last word
 * stays with that task until it is answered).
 */
export function firstPictureTask(task, pictures, connected = false) {
    if (!task || held) return null;
    if (finished === task.id) return view('done', true);
    if (!firstPictureOn() || task.chat_only || onlyLooked(task)) return null;
    if (pictures > 0) {
        endFirstPicture();
        finished = task.id;
        return view('done', true);
    }
    if (task.ended) return null;
    if (connected || task.client) noteConnected();
    return view(task.client ? 'see' : 'hand', kept() !== 'on');
}

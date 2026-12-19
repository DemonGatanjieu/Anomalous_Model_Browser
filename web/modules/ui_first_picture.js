/**
 * Draws "Your first picture, step by step" (ai_first_picture.js): a small card with the four steps, the one they
 * are on in words, and at most one thing to press. It never covers the page and is not a tour: it stands where the
 * next press is, under the box on the co-pilot's start (startGuide), over the conversation of a task (taskGuide), and
 * small on the canvas card and its desktop window, where the card itself already says what to paste (cardGuide). With
 * the first picture there it says so once and offers the tour of the co-pilot, which no longer starts by itself before.
 */

import { translate as t } from './locales.js';
import {
    FIRST_STEPS, endFirstPicture, firstPictureStart, firstPictureTask, noteConnected,
} from './ai_first_picture.js';
import { settleAiTour, startAiTour } from './ui_ai_tour.js';
import { icon } from './ui_ai_icons.js';

const LOOK_MS = 2500; // how often it asks whether an AI app has come, while that is the step
const LOOKS_UNSHOWN = 20; // a card never put on the page stops asking

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** The four steps in a row: ticked, the one now, the ones to come. */
function stepRow(guide) {
    const row = el('ol', 'anomalous-first-picture-steps');
    guide.steps.forEach((step, index) => {
        const item = el('li', `anomalous-first-picture-step${step.done ? ' is-done' : ''}${step.now ? ' is-now' : ''}`);
        const mark = el('span', 'anomalous-first-picture-mark');
        if (step.done) mark.append(icon('check', 12));
        else mark.textContent = String(index + 1);
        if (step.now) item.setAttribute('aria-current', 'step');
        item.append(mark, el('span', '', t(`firstPicture_${step.id}`)));
        row.append(item);
    });
    return row;
}

/** The card for `guide`. `words`: the line under the steps; `acts`: [label key, run, main] each; `skip()`: shown when given. */
function card(guide, { words = '', acts = [], skip = null, small = false } = {}) {
    const box = el('section', `anomalous-first-picture is-${guide.at}${small ? ' is-small' : ''}`);
    box.setAttribute('aria-label', t('firstPictureTitle'));
    if (!small || guide.at === 'done') {
        const head = el('div', 'anomalous-first-picture-head');
        head.append(el('span', 'anomalous-first-picture-title', t(guide.at === 'done' ? 'firstPictureDone' : 'firstPictureTitle')));
        if (skip) head.append(button('anomalous-first-picture-skip', t('firstPictureSkip'), skip));
        box.append(head);
    }
    box.append(stepRow(guide));
    if (words || acts.length) {
        const line = el('div', 'anomalous-first-picture-line');
        line.setAttribute('role', 'status');
        line.append(el('span', 'anomalous-first-picture-say', words));
        const row = el('span', 'anomalous-first-picture-acts');
        for (const [key, run, main] of acts) row.append(button(`anomalous-first-picture-${main ? 'go' : 'link'}`, t(key), run));
        if (acts.length) line.append(row);
        box.append(line);
    }
    return box;
}

/** Skipped: the tour does not come instead. */
function skipAll(changed) {
    settleAiTour();
    endFirstPicture();
    changed();
}

/** The last word, with the first picture in sight. In the co-pilot it offers the tour, which then does not start by
    itself later; the canvas card has no place for that, so there the tour still comes once in the co-pilot. */
function doneCard(changed, small) {
    if (!small) settleAiTour();
    const over = () => {
        endFirstPicture();
        changed();
    };
    return card({ at: 'done', steps: FIRST_STEPS.map(id => ({ id, done: true, now: false })) }, { small, words: t('firstPictureSay_done'),
        acts: [...(small ? [] : [['firstPictureTour', () => { over(); void startAiTour(); }, true]]), ['firstPictureOk', over, false]] });
}

/** Asks whether an AI app has come while `node` is on the page; `came()` once. */
function watchForApp(node, came) {
    let shown = false;
    let unshown = 0;
    const look = async () => {
        if (node.isConnected) shown = true;
        else if (shown || ++unshown > LOOKS_UNSHOWN) return; // another step took its place, or it never came to the page
        const last = node.isConnected ? await fetch('/anomalous/ai_callers').then(response => response.json()).then(data => data.last).catch(() => null) : null;
        if (last && node.isConnected) return came();
        setTimeout(look, LOOK_MS);
    };
    setTimeout(look, 300);
}

/**
 * The card on the co-pilot's start, or null. `known`: {tasks, connected, writing} (firstPictureStart); `acts`:
 * {connect(), open(id), changed()}. `before`: the card there now, kept when it says the same.
 */
export function startGuide(known, acts, before = null) {
    const guide = firstPictureStart(known);
    if (!guide) return null;
    const { at, task, writing } = guide;
    const sign = JSON.stringify([at, writing, task?.id, guide.steps.map(step => step.done), t('firstPictureTitle')]);
    if (before?.dataset.sign === sign) return before;
    const say = { connect: 'connect', say: writing ? 'send' : 'say', hand: 'waits', see: 'works' }[at];
    const press = {
        connect: [['firstPictureClaim', () => { noteConnected(false); acts.changed(); }, false], ['firstPictureConnect', acts.connect, true]],
        hand: [['firstPictureOpen', () => acts.open(task.id), true]],
        see: [['firstPictureLook', () => acts.open(task.id), true]],
    }[at] || [];
    const node = card(guide, { words: t(`firstPictureSay_${say}`), acts: press, skip: () => skipAll(acts.changed) });
    node.dataset.sign = sign;
    node.dataset.next = at === 'say' ? (writing ? 'send' : 'try') : ''; // what is lit on the page beside it
    if (at === 'connect') watchForApp(node, () => { noteConnected(); acts.changed(); });
    return node;
}

/** Draws the card for `task` in front into `box` (the co-pilot, over the conversation); returns whether there is one. */
export function taskGuide(box, task, { pictures, connected, changed }) {
    const guide = firstPictureTask(task, pictures, connected);
    const sign = guide ? JSON.stringify([task.id, guide.at, guide.steps.map(step => step.done), t('firstPictureTitle')]) : '';
    box.hidden = !guide;
    if ((box.dataset.sign || '') === sign) return Boolean(guide);
    box.dataset.sign = sign;
    const say = guide?.at === 'hand' && !guide.steps[0].done ? 'handNew' : guide?.at;
    box.replaceChildren(...(!guide ? [] : [guide.at === 'done' ? doneCard(changed) : card(guide, { words: t(`firstPictureSay_${say}`), skip: () => skipAll(changed) })]));
    return Boolean(guide);
}

/** The canvas card's (ui_ai_float.js): {key, make()}, the steps alone while the card's own line says what to do. */
export function cardGuide(task, pictures, changed, connected = false) {
    const guide = firstPictureTask(task, pictures, connected);
    if (!guide) return { key: '', make: () => null };
    return { key: JSON.stringify([task.id, guide.at, guide.steps.map(step => step.done), t('firstPictureTitle')]),
        make: () => (guide.at === 'done' ? doneCard(changed, true) : card(guide, { small: true })) };
}

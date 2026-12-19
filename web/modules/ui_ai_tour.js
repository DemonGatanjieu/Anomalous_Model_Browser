/**
 * Notes for a newcomer to the AI workbench, in two kinds and never as paragraphs on the page:
 * - the co-pilot's tour (the spotlight tour of ui_spotlight_tour.js with its own steps, ui_copilot.js): it works
 *   beside the canvas, the beat, the conversation, your turn and the message box, every picture, the AI view, and
 *   the desktop window (the card over every app, for while the user is in their AI app; not where the browser has none).
 *   It never comes before the first picture: a newcomer's next press is under it then. Their first picture offers it
 *   (ui_first_picture.js); someone without that guide gets it by itself once, with a picture there and nothing to
 *   answer; and it runs from the home page's "How it works" (startAiTour). A step whose part is not there is left out.
 * - firstHint(): one line under a control that only shows up later (a run's verdict, undo for the AI's
 *   canvas changes, the Hide button of a private task), shown until the user says Got it.
 * What was seen is remembered in this browser only; without storage the notes simply come again.
 */

import { translate as t } from './locales.js';
import { isSpotlightTourActive, startSpotlightTour } from './ui_spotlight_tour.js';

const TOUR_KEY = 'anomalous_ai_tour_seen';
const HINTS_KEY = 'anomalous_ai_hints_seen';
let suppressed = false;
let tourTimer = null;

export function setAiTourSuppressed(on) {
    suppressed = Boolean(on);
    if (suppressed) clearTimeout(tourTimer);
}
const step = (id, targetSelector, icon, position) => ({ id, targetSelector, icon, position, titleKey: `aiTour_${id}_title`, bodyKey: `aiTour_${id}_body` });
export const AI_TOUR = Object.freeze([
    step('beside', '#anomalous-copilot .anomalous-copilot-switch', '🧭', 'left'),
    step('beat', '#anomalous-copilot .anomalous-copilot-beat', '💓', 'left'),
    step('talk', '#anomalous-copilot .anomalous-copilot-body', '💬', 'left'),
    step('turn', '#anomalous-copilot .anomalous-copilot-foot', '✋', 'left'),
    step('results', '#anomalous-copilot .anomalous-copilot-shelf-button', '🖼️', 'bottom'),
    step('lens', '#anomalous-copilot .anomalous-copilot-privacy', '🔒', 'bottom'),
    step('desk', '#anomalous-copilot .anomalous-copilot-tool.is-desktop', '🪟', 'bottom'),
]);

function seen(key) {
    try {
        const ids = JSON.parse(localStorage.getItem(key) || '[]');
        return new Set(Array.isArray(ids) ? ids : []);
    } catch (_) {
        return new Set();
    }
}

function remember(key, id) {
    if (suppressed) return;
    try {
        localStorage.setItem(key, JSON.stringify([...seen(key).add(id)]));
    } catch (_) {
        // a convenience only: the note comes again next time
    }
}

/** Whether the co-pilot shows a task, laid out (not mid-animation). */
const settled = page => !page.hidden && Boolean(page.querySelector('.anomalous-copilot-beat:not([hidden])')) && page.getBoundingClientRect().width > 200;

/** Starts the tour; resolves whether it started. */
export function startAiTour() {
    return Promise.resolve(startSpotlightTour(null, { steps: AI_TOUR }));
}

/** The tour was offered or turned down elsewhere (ui_first_picture.js): it does not start by itself any more. */
export const settleAiTour = () => remember(TOUR_KEY, 'copilot');

/** The tour as soon as the co-pilot shows a task (after going there from the home page); gives up after a few seconds. */
export function tourWhenShown(tries = 20) {
    const page = document.querySelector('#anomalous-copilot');
    if (page && settled(page)) {
        remember(TOUR_KEY, 'copilot');
        void startAiTour();
    } else if (tries > 0) {
        setTimeout(() => tourWhenShown(tries - 1), 200);
    }
}

/** The tour by itself, once, when `page` (the co-pilot) shows a task and nothing else is in front; after it has
 * settled, since a tour started while it draws points at a layout still moving. */
export function aiTourOnce(page) {
    if (suppressed || seen(TOUR_KEY).has('copilot') || isSpotlightTourActive() || !page?.isConnected) return;
    clearTimeout(tourTimer);
    tourTimer = setTimeout(() => {
        if (suppressed || !page.isConnected || isSpotlightTourActive() || !settled(page)) return;
        void startAiTour().then(started => started && remember(TOUR_KEY, 'copilot'));
    }, 900);
}

/** The line for `id` (words `text`) until the user said Got it, or null; one of each on the page at a time. */
export function firstHint(id, text) {
    if (seen(HINTS_KEY).has(id) || document.querySelector(`.anomalous-ai-first-hint[data-hint="${id}"]`)) return null;
    const line = document.createElement('div');
    line.className = 'anomalous-ai-first-hint';
    line.dataset.hint = id;
    const words = document.createElement('span');
    words.textContent = text;
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'anomalous-ai-first-hint-done';
    done.textContent = t('aiFirstHintDone');
    done.onclick = () => {
        remember(HINTS_KEY, id);
        line.remove();
    };
    line.append(words, done);
    return line;
}

/**
 * Where the AI's canvas card stands (ui_ai_float.js) and dragging it by its head: the card holds the pointer
 * while it moves, so the canvas under it never swallows the release, and the page's text is not selected meanwhile.
 */

import { clampFloatPosition } from './ai_float_state.js';

/** Puts `card` where it was dragged (`pos`, kept inside its holder); none: the top middle (the CSS). */
export function placeFloat(card, pos) {
    card.classList.toggle('has-pos', Boolean(pos));
    if (!pos) {
        card.style.left = '';
        card.style.top = '';
        return;
    }
    const host = card.parentElement;
    const at = clampFloatPosition(pos, { width: host.clientWidth, height: host.clientHeight }, { width: card.offsetWidth, height: card.offsetHeight });
    card.style.left = `${at.left}px`;
    card.style.top = `${at.top}px`;
}

/**
 * Starts a drag of `card` from `event` (a pointerdown on its head). `move(pos)` with where its top left
 * would stand in its holder, `end(moved)` once let go. Returns stop(), which ends it at once (safe twice).
 */
export function dragFloat(card, event, { move, end }) {
    event.preventDefault();
    const host = card.parentElement.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    const grab = { x: event.clientX - box.left, y: event.clientY - box.top };
    const select = document.body.style.userSelect;
    let moved = false;
    let done = false;
    document.body.style.userSelect = 'none';
    card.classList.add('is-dragging');
    const onMove = (next) => {
        moved = true;
        move({ left: next.clientX - host.left - grab.x, top: next.clientY - host.top - grab.y });
    };
    let target = card;
    try { card.setPointerCapture(event.pointerId); } catch { target = window; }
    const stop = () => {
        if (done) return;
        done = true;
        for (const [name, run] of ends) target.removeEventListener(name, run);
        document.body.style.userSelect = select;
        card.classList.remove('is-dragging');
        end(moved);
    };
    const ends = [['pointermove', onMove], ['pointerup', stop], ['pointercancel', stop], ['lostpointercapture', stop]];
    for (const [name, run] of ends) target.addEventListener(name, run);
    return stop;
}

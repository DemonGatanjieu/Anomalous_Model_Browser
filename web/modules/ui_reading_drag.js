/**
 * Dragging on the reading view's assembly table (ui_reading_edit.js): a press on a tray part or a grip
 * that moves a few pixels becomes a drag; a small label follows the pointer and a line shows where it
 * will land, worked out from the boxes on the paper (reading_compose.js dropSpot / gapSpot): inside a
 * block of its kind between its entries (that block lit), else in the gap between two blocks; nothing
 * where it cannot go (a full block, the same place, off the paper). Near the scroller's top or bottom
 * edge the page scrolls on its own. Letting go hands the drag and its place to `onDrop`; Esc, losing
 * the pointer or the editor going away drops nothing. A press that never moved is a click (the part's
 * own click handler, told apart by `wasDrag`). One drag at a time, every listener freed when it ends.
 */

import { applyDrop, dropSpot, gapSpot, takes } from './reading_compose.js';

const START = 5; // pixels a press moves before it is a drag
const EDGE = 56; // pixels from the scroller's edge where it scrolls
const BLOCK_EDGE = 12; // pixels inside a block's top and bottom that still mean "between blocks"
let active = null;

/** Whether a drag is going on (the page waits with drawing again until it ends). */
export const isDragging = () => Boolean(active?.dragging());

/** Ends the drag going on, dropping nothing (the editor drawing again or closing). */
export function cancelDrag() {
    active?.end(false);
}

const rectOf = element => element.getBoundingClientRect();

/** The place a drop at `point` lands for `drag` on `paper` (blocks: [data-amb-rv-block], entries: [data-amb-rv-entry]), or null. */
function placeAt(paper, drag, view, point) {
    const area = rectOf(paper);
    if (point.x < area.left - 24 || point.x > area.right + 24 || point.y < area.top - 40 || point.y > area.bottom + 40) return null;
    const blocks = [...paper.querySelectorAll(':scope > [data-amb-rv-block]')];
    const rects = blocks.map(rectOf);
    if (drag.move === undefined && drag.kind !== 'idea') {
        const at = rects.findIndex(rect => point.y >= rect.top + BLOCK_EDGE && point.y <= rect.bottom - BLOCK_EDGE);
        if (at >= 0 && takes(view, at, drag.kind, drag.from || null)) {
            const entries = [...blocks[at].querySelectorAll('[data-amb-rv-entry]')];
            return { block: at, index: dropSpot(entries.map(rectOf), point) };
        }
    }
    return { gap: gapSpot(rects, point.y) };
}

/** Where to draw the line for `target`: { x, y, w, h } on the page, and the block to light. */
function lineFor(paper, target) {
    const blocks = [...paper.querySelectorAll(':scope > [data-amb-rv-block]')];
    const area = rectOf(paper);
    if (target.gap !== undefined) {
        const above = blocks[target.gap - 1] ? rectOf(blocks[target.gap - 1]) : null;
        const below = blocks[target.gap] ? rectOf(blocks[target.gap]) : null;
        const y = above && below ? (above.bottom + below.top) / 2 : above ? above.bottom + 8 : below ? below.top - 8 : area.top + 8;
        return { line: { x: area.left, y: y - 1.5, w: area.width, h: 3 }, lit: null };
    }
    const block = blocks[target.block];
    const entries = [...block.querySelectorAll('[data-amb-rv-entry]')].map(rectOf);
    if (!entries.length) {
        const slot = block.querySelector('[data-amb-rv-empty]') || block;
        const rect = rectOf(slot);
        return { line: { x: rect.left, y: rect.bottom - 3, w: rect.width, h: 3 }, lit: block };
    }
    const next = entries[target.index];
    const last = entries[entries.length - 1];
    const box = next || last;
    const x = next ? next.left - 5 : last.right + 3;
    return { line: { x, y: box.top, w: 3, h: box.height }, lit: block };
}

/**
 * Makes `element` start drags: `describe()` gives the drag ({ kind, item } | { kind, from } | { move })
 * and `label()` the text under the pointer; `table` is { paper, scroller, root, view: () => view being edited, onDrop(drag, target),
 * top: () => where the scroller's room starts under what stays in view over it }.
 */
export function makeDraggable(element, table, describe, label) {
    element.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !event.isPrimary || active) return;
        startPress(element, table, describe, label, event);
    });
}

/** Whether `element` was just dragged, so its click (which follows the release) is no click. */
export const wasDrag = element => element.dataset.ambRvDragged === '1';

function startPress(element, table, describe, label, down) {
    const listen = new AbortController();
    const origin = { x: down.clientX, y: down.clientY };
    let point = origin;
    let dragging = false;
    let drag = null;
    let target = null;
    let ghost = null;
    let marker = null;
    let lit = null;
    let lifted = null; // what the drag picked up, faint while it moves: the entry or block of a grip, else the part
    let frame = 0;
    let last = 0;
    const pointerId = down.pointerId;
    try { element.setPointerCapture(pointerId); } catch (error) { /* a press the page lost already */ }

    const place = () => {
        const view = table.view();
        let found = placeAt(table.paper, drag, view, point);
        if (found && applyDrop(view, drag, found).refused) found = null;
        target = found;
        lit?.classList.remove('is-drop-target');
        lit = null;
        ghost.classList.toggle('is-refused', !found);
        marker.hidden = !found;
        if (!found) return;
        const drawn = lineFor(table.paper, found);
        Object.assign(marker.style, { left: `${drawn.line.x}px`, top: `${drawn.line.y}px`, width: `${drawn.line.w}px`, height: `${drawn.line.h}px` });
        lit = drawn.lit;
        lit?.classList.add('is-drop-target');
    };
    const scroll = (time) => {
        frame = requestAnimationFrame(scroll);
        const step = last ? Math.min(time - last, 50) : 16;
        last = time;
        const box = rectOf(table.scroller);
        // the scroller's own top is under the bar that stays in view: its edge zone starts below the bar
        const top = Math.max(box.top, table.top?.() ?? box.top);
        const into = point.y < top + EDGE ? point.y - (top + EDGE) : point.y > box.bottom - EDGE ? point.y - (box.bottom - EDGE) : 0;
        if (!into) return;
        const before = table.scroller.scrollTop;
        table.scroller.scrollTop += Math.max(-EDGE * 2, Math.min(EDGE * 2, into)) * step / 40;
        if (table.scroller.scrollTop !== before) place();
    };
    const begin = () => {
        drag = describe();
        if (!drag) return false;
        dragging = true;
        ghost = document.createElement('div');
        ghost.className = 'anomalous-rv-ghost';
        ghost.textContent = label();
        marker = document.createElement('div');
        marker.className = 'anomalous-rv-marker';
        marker.hidden = true;
        document.body.append(ghost, marker);
        lifted = element.closest('[data-amb-rv-entry], [data-amb-rv-block]') || element;
        lifted.classList.add('is-lifted');
        table.root.classList.add('is-dragging');
        frame = requestAnimationFrame(scroll);
        return true;
    };
    const end = (drop) => {
        if (active?.element !== element) return;
        active = null;
        listen.abort();
        cancelAnimationFrame(frame);
        try { if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId); } catch (error) { /* gone with its page */ }
        ghost?.remove();
        marker?.remove();
        lit?.classList.remove('is-drop-target');
        lifted?.classList.remove('is-lifted');
        table.root.classList.remove('is-dragging');
        if (!dragging) return;
        // the click that follows this release is no click
        element.dataset.ambRvDragged = '1';
        setTimeout(() => { delete element.dataset.ambRvDragged; }, 0);
        if (drop && target) table.onDrop(drag, target);
    };
    active = { element, end, dragging: () => dragging };
    const options = { signal: listen.signal };
    element.addEventListener('pointermove', (event) => {
        if (event.pointerId !== pointerId) return;
        point = { x: event.clientX, y: event.clientY };
        if (!dragging) {
            if (Math.hypot(point.x - origin.x, point.y - origin.y) < START) return;
            if (!begin()) {
                end(false);
                return;
            }
        }
        event.preventDefault();
        ghost.style.transform = `translate(${point.x + 14}px, ${point.y + 10}px)`;
        place();
    }, options);
    element.addEventListener('pointerup', (event) => { if (event.pointerId === pointerId) end(true); }, options);
    element.addEventListener('pointercancel', (event) => { if (event.pointerId === pointerId) end(false); }, options);
    element.addEventListener('lostpointercapture', (event) => { if (event.pointerId === pointerId) end(false); }, options);
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !dragging) return;
        event.preventDefault();
        event.stopPropagation();
        end(false);
    }, { ...options, capture: true });
}

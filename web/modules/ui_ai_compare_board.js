/**
 * The compare board: two pictures over each other in a big view on the page (over the co-pilot full screen too),
 * the divider dragged between them as on the slider in a conversation (ui_ai_stage.js); the wheel or the buttons
 * zoom where the pointer is and a drag moves the picture to look closer, the line staying true
 * (compare_board_view.js); when the task made more pictures, which two are compared is picked at its top.
 * Esc or × closes it and the focus goes back where it was. Videos and gone files never open one.
 */

import { translate as t } from './locales.js';
import { createViewScope } from './ui_lifecycle.js';
import { isVideo, outputUrl } from './ai_task_view.js';
import {
    MAX_SCALE, boardChoices, clampView, cutPercent, fitBox, fitted, keepLine, panBy, shownBox, zoomAt,
} from './compare_board_view.js';

const STEP = 1.4; // one press of + or -
let closeOpen = null; // the board on screen: its close()

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(className, label, onClick, title) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    if (title) {
        node.title = title;
        node.setAttribute('aria-label', title);
    }
    return node;
}

const fileWords = item => String(item.filename || '').replace(/\.[^.]+$/, '');

/** The board's elements, empty: its head (filled by the caller) and its stage with the two pictures and the line. */
function buildBoard() {
    const root = el('div', 'anomalous-ai-board');
    root.id = 'anomalous-ai-board'; // an anomalous- id: keys typed here are not ComfyUI's (ui_key_guard.js)
    root.tabIndex = -1;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', t('aiBoardLabel'));
    const head = el('div', 'anomalous-ai-board-head');
    const stage = el('div', 'anomalous-ai-board-stage');
    stage.title = t('aiBoardHint');
    const content = el('div', 'anomalous-ai-board-content');
    const pictures = [el('img', 'anomalous-ai-board-picture is-left'), el('img', 'anomalous-ai-board-picture is-right')];
    pictures.forEach((img) => { img.draggable = false; img.decoding = 'async'; });
    content.append(...pictures);
    const line = el('div', 'anomalous-ai-board-line');
    line.setAttribute('aria-hidden', 'true');
    line.append(el('span', 'anomalous-ai-board-knob', '⇔'));
    const tags = [el('span', 'anomalous-ai-board-tag is-left'), el('span', 'anomalous-ai-board-tag is-right')];
    const failed = el('div', 'anomalous-ai-board-failed');
    failed.hidden = true;
    stage.append(content, line, ...tags, failed);
    root.append(head, stage);
    return { root, head, stage, content, pictures, line, tags, failed };
}

/**
 * Opens the board on `left` and `right` (output items {filename, subfolder, folder}); `leftLabel` / `rightLabel` name
 * them while they are the ones shown; `others` are the task's other pictures to switch to. False when they are not
 * two pictures (a video, a gone file, the same one twice): nothing opens then.
 */
export function openCompareBoard({ left, right, leftLabel = '', rightLabel = '', others = [] }) {
    const choices = boardChoices(left, right, others, isVideo);
    if (!choices.length) return false;
    closeOpen?.();
    const named = new Map([[choices[0], leftLabel], [choices[1], rightLabel]]);
    const label = item => named.get(item) || item.caption || item.label || fileWords(item);
    const opener = document.activeElement;
    const scope = createViewScope();
    const state = { sides: [choices[0], choices[1]], view: fitted(), fit: null, board: { width: 0, height: 0 }, line: null, natural: null };
    const { root, head, stage, content, pictures, line, tags, failed } = buildBoard();

    const paint = () => {
        if (!state.fit) return;
        const { fit: box, view } = state;
        const shown = shownBox(view, box); // laid out at its size (not scaled), so a zoomed picture stays sharp
        Object.assign(content.style, { left: `${shown.left}px`, top: `${shown.top}px`, width: `${shown.width}px`, height: `${shown.height}px` });
        state.line = keepLine(state.line ?? (shown.left + shown.width / 2), view, box, state.board);
        pictures[1].style.clipPath = `inset(0 0 0 ${cutPercent(state.line, view, box)}%)`;
        line.style.left = `${state.line}px`;
        tags[0].style.left = `${Math.max(0, shown.left) + 12}px`; // the names at the picture's foot corners, on the board
        tags[1].style.right = `${Math.max(0, state.board.width - shown.left - shown.width) + 12}px`;
        tags.forEach((tag) => { tag.style.bottom = `${Math.max(0, state.board.height - shown.top - shown.height) + 12}px`; });
        tools.scale.textContent = `${Math.round(view.scale * 100)}%`;
        tools.zoomOut.disabled = view.scale <= 1;
        tools.zoomIn.disabled = view.scale >= MAX_SCALE;
        stage.classList.toggle('is-zoomed', view.scale > 1);
    };
    const layout = () => {
        const rect = stage.getBoundingClientRect();
        state.board = { width: rect.width, height: rect.height };
        if (!state.natural) return;
        state.fit = fitBox(rect.width, rect.height, state.natural.width, state.natural.height);
        state.view = clampView(state.view, state.fit, state.board);
        paint();
    };
    const load = () => {
        Object.assign(state, { natural: null, fit: null, view: fitted(), line: null });
        failed.hidden = true;
        state.sides.forEach((item, at) => {
            pictures[at].onerror = () => {
                failed.hidden = false;
                failed.textContent = t('compareLoadFailed', { error: item.filename });
            };
            pictures[at].alt = label(item);
            pictures[at].src = outputUrl(item);
            tags[at].textContent = label(item);
        });
        const first = pictures[0]; // the left one sets the board's shape; the right one is fitted into it
        const ready = () => {
            if (!first.naturalWidth) return;
            state.natural = { width: first.naturalWidth, height: first.naturalHeight };
            layout();
        };
        first.onload = ready;
        if (first.complete) ready();
    };
    const zoomBy = (factor, point = { x: state.board.width / 2, y: state.board.height / 2 }) => {
        if (!state.fit) return;
        state.view = zoomAt(state.view, factor, point, state.fit, state.board);
        paint();
    };
    const fit = () => {
        state.view = fitted();
        layout();
    };
    const moveLine = (x) => {
        state.line = x;
        paint();
    };
    const close = () => {
        if (closeOpen !== close) return;
        closeOpen = null;
        scope.dispose();
        root.remove();
        if (opener?.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
    };
    const tools = {
        zoomOut: button('anomalous-ai-board-tool', '−', () => zoomBy(1 / STEP), t('aiBoardZoomOut')),
        scale: button('anomalous-ai-board-tool is-scale', '100%', fit, t('aiBoardFit')),
        zoomIn: button('anomalous-ai-board-tool', '+', () => zoomBy(STEP), t('aiBoardZoomIn')),
    };
    const zoom = el('span', 'anomalous-ai-board-zoom');
    zoom.append(tools.zoomOut, tools.scale, tools.zoomIn);
    head.append(sidePickers(choices, state.sides, label, (side, item) => { state.sides[side] = item; load(); }),
        el('span', 'anomalous-ai-board-hint', t('aiBoardHint')), zoom, button('anomalous-ai-board-tool is-close', '×', close, t('close')));

    const pointOf = (event) => {
        const rect = stage.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    bindPointer(stage, scope, {
        ready: () => Boolean(state.fit), zoomed: () => state.view.scale > 1, lineTo: moveLine, pointOf,
        pan: (dx, dy) => { state.view = panBy(state.view, dx, dy, state.fit, state.board); paint(); },
    });
    scope.listen(stage, 'wheel', (event) => {
        event.preventDefault();
        zoomBy(Math.exp(-event.deltaY * 0.0015), pointOf(event));
    }, { passive: false });
    scope.listen(stage, 'dblclick', (event) => {
        if (event.target.closest('.anomalous-ai-board-line')) return;
        if (state.view.scale > 1) fit();
        else zoomBy(2.5, pointOf(event));
    });
    scope.listen(root, 'keydown', (event) => {
        event.stopPropagation(); // the board's keys, never the canvas's or the co-pilot's
        const nudge = (event.shiftKey ? 0.1 : 0.02) * state.board.width;
        const act = {
            Escape: close, ArrowLeft: () => moveLine((state.line ?? 0) - nudge), ArrowRight: () => moveLine((state.line ?? 0) + nudge),
            '+': () => zoomBy(STEP), '=': () => zoomBy(STEP), '-': () => zoomBy(1 / STEP), 0: fit,
        }[event.key];
        if (!act || (event.key !== 'Escape' && event.target.closest('select'))) return; // a drop-down keeps its arrows
        event.preventDefault();
        act();
    });
    const watch = new ResizeObserver(layout);
    watch.observe(stage);
    scope.onDispose(() => watch.disconnect());

    closeOpen = close;
    document.body.append(root);
    load();
    root.focus({ preventScroll: true });
    return true;
}

/** Left and right as two drop-downs when there are more than two pictures; else the two names. */
function sidePickers(choices, sides, label, pick) {
    const box = el('span', 'anomalous-ai-board-sides');
    if (choices.length <= 2) {
        box.append(el('span', 'anomalous-ai-board-name', label(choices[0])), el('span', 'anomalous-ai-board-vs', '⇔'),
            el('span', 'anomalous-ai-board-name', label(choices[1])));
        return box;
    }
    [['aiBoardLeft', 0], ['aiBoardRight', 1]].forEach(([words, side]) => {
        const field = el('label', 'anomalous-ai-board-side');
        const select = el('select', 'anomalous-ai-board-select');
        choices.forEach((item, at) => {
            const option = el('option', '', `${at + 1}. ${label(item)}`);
            option.value = String(at);
            select.append(option);
        });
        select.value = String(choices.indexOf(sides[side]));
        select.onchange = () => pick(side, choices[Number(select.value)]);
        field.append(el('span', 'anomalous-ai-board-side-words', t(words)), select);
        box.append(field);
    });
    return box;
}

/**
 * Pointer drags on the board: on the line (or anywhere while the whole picture shows) it moves the divider; zoomed
 * in, elsewhere it moves the picture. One drag at a time, released however it ends (the board closing included).
 */
function bindPointer(stage, scope, { ready, zoomed, lineTo, pan, pointOf }) {
    let drag = null;
    const end = () => {
        if (!drag) return;
        if (stage.hasPointerCapture?.(drag.id)) stage.releasePointerCapture(drag.id);
        stage.classList.remove('is-dragging');
        drag = null;
    };
    scope.listen(stage, 'pointerdown', (event) => {
        if (event.button !== 0 || !ready()) return;
        const onLine = Boolean(event.target.closest('.anomalous-ai-board-line'));
        const at = pointOf(event);
        drag = { id: event.pointerId, mode: onLine || !zoomed() ? 'line' : 'pan', x: at.x, y: at.y };
        stage.setPointerCapture?.(event.pointerId);
        stage.classList.add('is-dragging');
        if (drag.mode === 'line' && !onLine) lineTo(at.x);
        event.preventDefault();
    });
    scope.listen(stage, 'pointermove', (event) => {
        if (!drag || event.pointerId !== drag.id) return;
        const at = pointOf(event);
        if (drag.mode === 'line') lineTo(at.x);
        else pan(at.x - drag.x, at.y - drag.y);
        drag.x = at.x;
        drag.y = at.y;
    });
    scope.listen(stage, 'pointerup', end);
    scope.listen(stage, 'pointercancel', end);
    scope.onDispose(end);
}

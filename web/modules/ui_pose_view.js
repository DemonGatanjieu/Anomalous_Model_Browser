/**
 * The pose editor's view: zoom and move it to work close, never the pose or the output. The wheel zooms around
 * the pointer, Space or the middle button drags the view, and a corner holds −, the zoom, + and Fit, with a map of
 * the whole pose while zoomed. The stage keeps its size and is only transformed, so its hit tests and drags read its
 * box on screen (ui_pose_stage.js); its dots and limbs keep their size on screen through --amb-pose-zoom.
 */
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';

const STEPS = [1, 1.5, 2, 3, 4, 6, 8];
const MAX = STEPS.at(-1);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const typing = target => Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"]'));

function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}
function button(className, label, content, onClick) {
    const node = el('button', className);
    node.type = 'button';
    node.title = label;
    // A worded button is named by its word; an icon by `label`.
    if (typeof content !== 'string') node.setAttribute('aria-label', label);
    node.append(content);
    node.onclick = onClick;
    return node;
}

/** `onChange(zoomed)` after the view moves; the editor words its hint from it. */
export function poseView(viewport, stage, scope, { onChange = () => {} } = {}) {
    let zoom = 1, x = 0, y = 0, drag = null, space = false, over = false, stale = true;

    const out = button('anomalous-pose-zoom-step', t('poseZoomOut'), icon('minus', 15), () => step(-1));
    const value = el('output', 'anomalous-pose-zoom-value');
    value.title = t('poseZoomTip');
    const into = button('anomalous-pose-zoom-step', t('poseZoomIn'), icon('plus', 15), () => step(1));
    const fit = button('anomalous-pose-zoom-fit', t('poseZoomFitTip'), t('poseZoomFit'), () => reset());
    const controls = el('div', 'anomalous-pose-zoom');
    controls.append(out, value, into, fit);
    const map = el('div', 'anomalous-pose-map');
    map.title = t('poseMapTip');
    map.setAttribute('aria-hidden', 'true');
    const seen = el('span', 'anomalous-pose-map-view');
    viewport.append(controls, map);

    function apply() {
        // Zoomed, a point of the pose stays at the middle of the view; at Fit it is centered.
        const w = stage.offsetWidth * zoom / 2, h = stage.offsetHeight * zoom / 2;
        x = zoom === 1 ? 0 : clamp(x, -w, w);
        y = zoom === 1 ? 0 : clamp(y, -h, h);
        stage.style.transform = zoom === 1 ? '' : `translate(${x}px, ${y}px) scale(${zoom})`;
        stage.style.setProperty('--amb-pose-zoom', String(zoom));
        value.textContent = Math.round(zoom * 100) + '%';
        out.disabled = fit.disabled = zoom === 1;
        into.disabled = zoom >= MAX;
        viewport.classList.toggle('is-zoomed', zoom > 1);
        drawMap();
        onChange(zoom > 1);
    }
    /** Zoom to `next`, the point under (`cx`, `cy`) staying where it is. */
    function zoomAt(next, cx, cy) {
        next = clamp(next, 1, MAX);
        const box = viewport.getBoundingClientRect();
        const dx = cx - box.left - box.width / 2, dy = cy - box.top - box.height / 2;
        x = dx - next / zoom * (dx - x);
        y = dy - next / zoom * (dy - y);
        zoom = next;
        apply();
    }
    function step(direction) {
        const next = direction > 0 ? STEPS.find(s => s > zoom + 0.01) ?? MAX : STEPS.findLast(s => s < zoom - 0.01) ?? 1;
        const box = viewport.getBoundingClientRect();
        zoomAt(next, box.left + box.width / 2, box.top + box.height / 2);
    }
    function reset() {
        zoom = 1;
        apply();
    }

    function drawMap() {
        map.hidden = zoom === 1;
        if (map.hidden) return;
        if (stale) {
            const copy = stage.cloneNode(true);
            copy.className = 'anomalous-pose-map-pose';
            copy.removeAttribute('tabindex');
            copy.removeAttribute('title');
            copy.style.removeProperty('transform');
            copy.style.setProperty('--amb-pose-zoom', '1');
            map.style.setProperty('--amb-pose-ratio', stage.style.getPropertyValue('--amb-pose-ratio'));
            map.replaceChildren(copy, seen);
            stale = false;
        }
        const shown = viewport.getBoundingClientRect(), pose = stage.getBoundingClientRect();
        const left = clamp((shown.left - pose.left) / pose.width, 0, 1), top = clamp((shown.top - pose.top) / pose.height, 0, 1);
        const right = clamp((shown.right - pose.left) / pose.width, 0, 1), bottom = clamp((shown.bottom - pose.top) / pose.height, 0, 1);
        Object.assign(seen.style, { left: left * 100 + '%', top: top * 100 + '%',
            width: (right - left) * 100 + '%', height: (bottom - top) * 100 + '%' });
    }
    /** The map pressed at (`cx`, `cy`): that point of the pose to the middle of the view. */
    function centerOn(cx, cy) {
        const box = map.getBoundingClientRect();
        const fx = clamp((cx - box.left) / box.width, 0, 1), fy = clamp((cy - box.top) / box.height, 0, 1);
        x = -zoom * (fx - 0.5) * stage.offsetWidth;
        y = -zoom * (fy - 0.5) * stage.offsetHeight;
        apply();
    }

    const off = () => stage.inert || !viewport.isConnected;
    scope.listen(viewport, 'wheel', event => {
        if (off() || event.target.closest('.anomalous-pose-form-slot')) return;
        event.preventDefault();
        zoomAt(zoom * Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0015)), event.clientX, event.clientY);
    }, { passive: false });
    // Before the stage's own press: Space or the middle button moves the view instead of a joint.
    scope.listen(viewport, 'pointerdown', event => {
        if (off() || drag) return;
        const onMap = event.button === 0 && map.contains(event.target);
        if (!onMap && !(event.button === 1 || (event.button === 0 && space))) return;
        if (!onMap && event.target.closest('.anomalous-pose-zoom, .anomalous-pose-form-slot')) return;
        event.preventDefault();
        event.stopPropagation();
        viewport.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, onMap, x: event.clientX - x, y: event.clientY - y };
        viewport.classList.add('is-panning');
        if (onMap) centerOn(event.clientX, event.clientY);
    }, true);
    scope.listen(viewport, 'mousedown', event => { if (event.button === 1) event.preventDefault(); });
    scope.listen(viewport, 'pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        if (drag.onMap) return centerOn(event.clientX, event.clientY);
        x = event.clientX - drag.x;
        y = event.clientY - drag.y;
        apply();
    });
    const drop = event => {
        if (drag?.id !== event.pointerId) return;
        drag = null;
        viewport.classList.remove('is-panning');
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) scope.listen(viewport, name, drop);
    scope.listen(viewport, 'pointerenter', () => { over = true; });
    scope.listen(viewport, 'pointerleave', () => { over = false; });
    const hold = on => {
        space = on;
        viewport.classList.toggle('is-pan-ready', on);
    };
    scope.listen(window, 'keydown', event => {
        if (event.code !== 'Space' || !over || off() || typing(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        if (!space) hold(true);
    }, true);
    scope.listen(window, 'keyup', event => {
        if (event.code !== 'Space' || !space) return;
        event.preventDefault();
        event.stopPropagation();
        hold(false);
    }, true);
    scope.listen(window, 'blur', () => hold(false));
    const watch = new ResizeObserver(() => { if (zoom > 1) apply(); });
    watch.observe(viewport);
    scope.onDispose(() => watch.disconnect());
    apply();

    return {
        /** Back to the whole pose: a pose opened, or the output reshaped. */
        reset() { stale = true; reset(); },
        /** The pose was drawn again: the map follows. */
        drawn() { stale = true; if (zoom > 1) drawMap(); },
        zoomed: () => zoom > 1,
    };
}

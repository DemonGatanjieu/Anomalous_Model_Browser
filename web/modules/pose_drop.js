/** A gesture from the library temporarily yields to the canvas. Never accept external drag data. */
import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { createViewScope } from './ui_lifecycle.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { bindMaterialDrag, getCanvasPosition } from './material_drag.js';
import { poseDestination, putPoseImage } from './mcp_canvas_edit.js';
import { renderPose } from './pose_library.js';

export async function placeImage(params, node, position, signal, destination = poseDestination(node, signal)) {
    destination();
    const picture = await renderPose(params);
    return putPoseImage(picture.image, node, position, destination);
}

/** Keep the preview out of graph history and the input folder until a real canvas click. */
export function followPose(start, stage, owner, scope, place, moduleLabel = '') {
    const canvas = app.canvas;
    if (!canvas?.canvas || !canvas.graph || stage.hasAttribute('data-anomalous-escape')) return;
    const destination = poseDestination(null, scope.signal);
    const session = createViewScope();
    const overlays = [...document.querySelectorAll('.anomalous-ai-connect-overlay')];
    if (owner?.modal && !owner.modal.querySelector('.anomalous-docked')) overlays.push(owner.modal);
    const preview = document.createElement('div');
    preview.className = 'anomalous-pose-follow';
    preview.setAttribute('role', 'status');
    const clone = stage.cloneNode(true);
    clone.removeAttribute('tabindex');
    clone.querySelector('.is-target')?.classList.remove('is-target');
    clone.setAttribute('aria-hidden', 'true');
    clone.querySelectorAll('circle[opacity="0.24"]').forEach(dot => dot.remove());
    if (moduleLabel) {
        const label = document.createElement('strong');
        label.textContent = moduleLabel;
        preview.append(label);
    }
    preview.append(clone, t('poseFollow'));
    document.body.append(preview);
    stage.setAttribute('data-anomalous-escape', '');
    overlays.forEach(el => el.classList.add('anomalous-material-dragging'));
    const release = scope.onDispose(() => session.dispose());
    session.onDispose(() => {
        release();
        stage.removeAttribute('data-anomalous-escape');
        overlays.forEach(el => el.classList.remove('anomalous-material-dragging'));
        preview.remove();
    });

    let pending = false;
    const move = event => {
        if (pending) return;
        const x = event.clientX, y = event.clientY;
        preview.style.left = (x + 220 < innerWidth ? x + 12 : Math.max(4, x - 208)) + 'px';
        preview.style.top = Math.max(4, Math.min(y + 12, innerHeight - 174)) + 'px';
    };
    const stop = event => {
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    const cancel = event => {
        if (pending) return;
        if (event.type !== 'blur') stop(event);
        session.dispose();
    };
    const drop = async event => {
        if (event.button !== 0 || pending) return;
        if (event.target !== canvas.canvas || app.canvas !== canvas) {
            session.dispose();
            return;
        }
        stop(event);
        if (event.type !== 'click') return;
        try { destination(); } catch (error) {
            session.dispose();
            showWorkbenchToast(error.message);
            return;
        }
        const position = getCanvasPosition(event, canvas);
        if (!position || canvas.graph.getNodeOnPos?.(...position)) {
            showWorkbenchToast(t(moduleLabel ? 'poseModuleBlank' : 'poseEmptySpot'));
            return;
        }
        pending = true;
        preview.classList.add('is-pending');
        try { await place(position, destination); }
        finally { session.dispose(); }
    };
    move(start);
    session.listen(window, 'pointermove', move, true);
    session.listen(window, 'keydown', event => { if (event.key === 'Escape') cancel(event); }, true);
    session.listen(window, 'contextmenu', cancel, true);
    session.listen(window, 'blur', cancel);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
        session.listen(window, type, drop, true);
}

/** `moduleOnly`: true, or a function asked at each drag, when the drop is a control group that needs empty canvas. */
export function bindPoseDrag(handle, owner, scope, source, place, moduleOnly = false) {
    let highlight;
    const only = () => typeof moduleOnly === 'function' ? moduleOnly() : moduleOnly;
    bindMaterialDrag(handle, owner, {
        signal:scope.signal, recordsOwnStep:true,
        payload() {
            const params = source();
            return params && { params, keepDock:true, dragHint:t(only() ? 'poseModuleBlank' : 'poseDropHint'),
                destination:only() ? poseDestination(null, scope.signal) : null };
        },
        onStart() {
            handle.setAttribute('data-anomalous-escape', '');
            const overlays = [...document.querySelectorAll('.anomalous-ai-connect-overlay')];
            const timer = setTimeout(() => overlays.forEach(o => o.classList.add('anomalous-material-dragging')), 0);
            highlight = document.createElement('div');
            highlight.className = 'anomalous-pose-drop-target';
            highlight.hidden = true;
            document.body.append(highlight);
            return () => {
                clearTimeout(timer);
                handle.removeAttribute('data-anomalous-escape');
                overlays.forEach(o => o.classList.remove('anomalous-material-dragging'));
                highlight.remove();
            };
        },
        accepts: node => !only() && node.type === 'LoadImage' && node.widgets?.some(w => w.name === 'image')
            && !node.inputs?.some(i => i.name === 'image' && i.link != null),
        targetHint: () => t('poseReplace'),
        rejectHint: () => t(only() ? 'poseModuleBlank' : 'poseWrongTarget'),
        onMove(node) {
            highlight.hidden = !node;
            if (!node) return;
            const {canvas, ds} = app.canvas;
            const rect = canvas.getBoundingClientRect();
            const [x,y,w,h] = node.getBounding?.() || [...node.pos, ...node.size];
            Object.assign(highlight.style, {
                left:rect.left + (x+ds.offset[0])*ds.scale+'px', top:rect.top + (y+ds.offset[1])*ds.scale+'px',
                width:w*ds.scale+'px', height:h*ds.scale+'px',
            });
        },
        drop: (node, data) => place(data.params, node),
        dropOnCanvas: (_event, data, _graph, position) => position && place(data.params, null, position, data.destination || undefined),
    });
}

/** A gesture from the library temporarily yields to the canvas. Never accept external drag data. */
import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { bindMaterialDrag } from './material_drag.js';
import { poseDestination, putPoseImage } from './mcp_canvas_edit.js';
import { renderPose } from './pose_library.js';

export async function placeImage(params, node, position, signal) {
    const destination = poseDestination(node, signal);
    const picture = await renderPose(params);
    return putPoseImage(picture.image, node, position, destination);
}

export function bindPoseDrag(handle, owner, scope, source, place) {
    let highlight;
    bindMaterialDrag(handle, owner, {
        signal:scope.signal, recordsOwnStep:true,
        payload() {
            const params = source();
            return params && { params, dragHint:t('poseDropHint') };
        },
        onStart() {
            const overlays = [...document.querySelectorAll('.anomalous-ai-connect-overlay')];
            const timer = setTimeout(() => overlays.forEach(o => o.classList.add('anomalous-material-dragging')), 0);
            highlight = document.createElement('div');
            highlight.className = 'anomalous-pose-drop-target';
            highlight.hidden = true;
            document.body.append(highlight);
            return () => {
                clearTimeout(timer);
                overlays.forEach(o => o.classList.remove('anomalous-material-dragging'));
                highlight.remove();
            };
        },
        accepts: node => node.type === 'LoadImage' && node.widgets?.some(w => w.name === 'image')
            && !node.inputs?.some(i => i.name === 'image' && i.link != null),
        targetHint: () => t('poseReplace'),
        rejectHint: () => t('poseWrongTarget'),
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
        dropOnCanvas: (_event, data, _graph, position) => position && place(data.params, null, position),
    });
}

/** Local, pointer-captured SVG editing. A gesture edits one snapshot, even across many pointer moves. */
import { clamp, frame, limbs, moveJoint, ratio, swap, toggleHidden } from './pose_geometry.js';
import { previewUrl, previewSize } from './pose_library.js';
import { translate as t } from './locales.js';

const svg = (name, attrs = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
};
const color = (index, light = 50) => 'hsl(' + index * 20 + ' 100% ' + light + '%)';

function figure(layer, pose, person, box, active) {
    const flip = pose.view.flip;
    const points = pose.people[person].map(p => p && box.project(p));
    const hidden = new Set(pose.hidden[person]);
    const r = Math.max(1, Math.min(box.w, box.h) / 105);
    limbs.forEach(([from, to], i) => {
        const a = flip ? swap[from] : from, b = flip ? swap[to] : to;
        if (!points[a] || !points[b] || hidden.has(a) || hidden.has(b)) return;
        const [x, y] = points[a], [u, v] = points[b];
        const angle = Math.atan2(v-y, u-x) * 180 / Math.PI;
        layer.append(svg('ellipse', { rx: Math.hypot(u-x, v-y)/2, ry: r, fill: color(i, 30),
            transform: 'translate(' + (x+u)/2 + ' ' + (y+v)/2 + ') rotate(' + angle + ')' }));
    });
    points.forEach((p, i) => {
        if (!p) return;
        const dot = svg('circle', { cx:p[0], cy:p[1], r:Math.max(r, pose.view.height / 110),
            'data-joint':i, 'data-person':person, fill:color(flip ? swap[i] : i),
            stroke:active ? 'white' : '#888', 'stroke-width':0.9, 'vector-effect':'non-scaling-stroke',
            opacity:hidden.has(i) ? .24 : 1 });
        layer.append(dot);
    });
}

export function poseStage(stage, change) {
    const layer = svg('svg', {role:'img', 'aria-label':t('poseDragHint')});
    const image = document.createElement('img');
    image.className = 'anomalous-pose-stage-img';
    image.draggable = false;
    let current, hiding = false, active = 0, grab = null;

    function draw(pose) {
        current = pose;
        const { width, height, flip } = pose.view;
        stage.style.setProperty('--amb-pose-ratio', String(width / height));
        const box = frame(pose);
        if (!pose.people) {
            const url = previewUrl(pose.id, ...previewSize(width, height, 512), flip);
            if (image.getAttribute('src') !== url) image.src = url;
            Object.assign(image.style, { width: pose.view.scale * 100 + '%', height: pose.view.scale * 100 + '%',
                left: (pose.view.offset_x + (1-pose.view.scale)/2)*100+'%',
                top: (pose.view.offset_y + (1-pose.view.scale)/2)*100+'%' });
            if (!stage.contains(image)) stage.replaceChildren(image);
            return;
        }
        if (!stage.contains(layer)) stage.replaceChildren(layer);
        layer.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
        layer.replaceChildren();
        pose.people.forEach((_, i) => figure(layer, pose, i, box, i === active));
    }

    function closest(event) {
        let best = 13, result = null;
        for (const dot of layer.querySelectorAll('circle')) {
            const rect = dot.getBoundingClientRect();
            const d = Math.hypot(event.clientX - rect.left - rect.width/2, event.clientY - rect.top - rect.height/2);
            if (d < best) {
                best = d;
                result = { index:Number(dot.dataset.joint), person:Number(dot.dataset.person) };
            }
        }
        return result;
    }

    stage.tabIndex = 0;
    stage.onpointerdown = event => {
        if (grab || event.button !== 0 || !current) return;
        event.preventDefault();
        stage.focus({ preventScroll:true });
        const hit = current.people && closest(event);
        if (hit) active = hit.person;
        if (hit && (hiding || current.hidden[active].includes(hit.index))) {
            change(p => toggleHidden(p, active, [hit.index]));
            return;
        }
        if (hiding) return;
        stage.setPointerCapture(event.pointerId);
        grab = { id:event.pointerId, x:event.clientX, y:event.clientY, hit, pose:current, rect:stage.getBoundingClientRect() };
    };
    stage.onpointermove = event => {
        if (!grab || grab.id !== event.pointerId) return;
        const { pose, hit, rect, x, y } = grab;
        const dx = (event.clientX-x) / rect.width, dy = (event.clientY-y) / rect.height;
        const next = structuredClone(pose);
        if (hit) {
            const box = frame(pose);
            const person = pose.people[hit.person];
            const [u,v] = box.project(person[hit.index]);
            const target = box.unproject([u + dx * pose.view.width, v + dy * pose.view.height]);
            next.people[hit.person] = moveJoint(person, hit.index, target, ratio(pose));
        } else {
            next.view.offset_x = clamp(pose.view.offset_x + dx, -.5, .5);
            next.view.offset_y = clamp(pose.view.offset_y + dy, -.3, .3);
        }
        draw(next);
    };
    stage.onpointerup = event => {
        if (grab?.id !== event.pointerId) return;
        grab = null;
        change(p => Object.assign(p, current));
    };
    stage.onlostpointercapture = stage.onpointercancel = event => {
        if (grab?.id !== event.pointerId) return;
        const {pose} = grab;
        grab = null;
        draw(pose);
    };
    return {
        draw, person: () => active,
        reset() { active = 0; grab = null; hiding = false; },
        hideMode(on) { hiding = on; },
    };
}

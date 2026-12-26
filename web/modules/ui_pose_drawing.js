/**
 * Drawing a pose: its skeleton as ControlNet reads it, and under it the body that skeleton stands for (pose_silhouette.js), so
 * a card or the editor shows a person and not only sticks. The body is for the eye alone, never in what is rendered or saved,
 * and the user can switch it off.
 */
import { frame, limbs, swap } from './pose_geometry.js';
import { bodyShapes } from './pose_silhouette.js';
import { sizeForAspect } from './pose_library.js';
import { icon } from './ui_ai_icons.js';

export const svg = (name, attrs = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
};
const SHOWN = 'anomalous_pose_body';
let body = globalThis.localStorage?.getItem(SHOWN) !== '0';

/** The switch for the body under every skeleton, one choice for this computer. A press says "amb-pose-body" on the document: whoever shows skeletons draws them again. */
export function bodySwitch(className, label, tip) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.title = tip;
    node.setAttribute('aria-label', label);
    const word = document.createElement('span');
    word.className = 'anomalous-control-word';
    word.textContent = label;
    node.append(icon('body', 15), word);
    const paint = () => node.setAttribute('aria-pressed', String(body));
    node.onclick = () => {
        body = !body;
        localStorage.setItem(SHOWN, body ? '1' : '0');
        document.dispatchEvent(new CustomEvent('amb-pose-body'));
    };
    paint();
    return { node, paint };
}
const color = (index, light = 50) => 'hsl(' + index * 20 + ' 100% ' + light + '%)';
/** A thickness that stays its size on screen while the editor's view is zoomed (ui_pose_view.js). */
export const steady = (property, length) => property + ': calc(' + length + 'px / var(--amb-pose-zoom, 1))';

/** One person's bones and joints; `active`: the one being edited. */
export function drawPerson(layer, pose, person, box, active) {
    const flip = pose.view.flip;
    const points = pose.people[person].map(p => p && box.project(p));
    const hidden = new Set(pose.hidden[person]);
    const r = Math.max(1, Math.min(box.w, box.h) / 105);
    limbs.forEach(([from, to], i) => {
        const a = flip ? swap[from] : from, b = flip ? swap[to] : to;
        if (!points[a] || !points[b] || hidden.has(a) || hidden.has(b)) return;
        const [x, y] = points[a], [u, v] = points[b];
        const angle = Math.atan2(v-y, u-x) * 180 / Math.PI;
        layer.append(svg('ellipse', { rx: Math.hypot(u-x, v-y)/2, ry: r, style: steady('ry', r), fill: color(i, 30),
            transform: 'translate(' + (x+u)/2 + ' ' + (y+v)/2 + ') rotate(' + angle + ')' }));
    });
    points.forEach((p, i) => {
        if (!p) return;
        const size = Math.max(r, pose.view.height / 110);
        const dot = svg('circle', { cx:p[0], cy:p[1], r:size, style:steady('r', size),
            'data-joint':i, 'data-person':person, fill:color(flip ? swap[i] : i),
            stroke:active ? 'white' : '#888', 'stroke-width':0.9, 'vector-effect':'non-scaling-stroke',
            opacity:hidden.has(i) ? .24 : 1 });
        layer.append(dot);
    });
}

/** Everybody's body, each whole over the one before; none with the switch off. */
export function drawBodies(layer, pose, box) {
    if (!body) return;
    pose.people.forEach((person, n) => {
        const group = svg('g', { class: 'anomalous-pose-body', 'stroke-width': box.h / 130 });
        for (const { part, d } of bodyShapes(person.map(p => p && box.project(p)), pose.hidden[n])) group.append(svg('path', { class: 'is-' + part, d }));
        layer.append(group);
    });
}

/** The part of the picture worth a card, 4:5, around everybody and inside the frame: [x, y, w, h]. */
function closeUp(pose, box) {
    const { width, height } = pose.view;
    const seen = pose.people.flatMap((person, n) => {
        const own = person.map((p, i) => p && !pose.hidden[n].includes(i) ? box.project(p) : null), [neck, hip] = [own[1], own[8] || own[11]];
        // Seen from behind there is no face to go by: room for the head all the same.
        if (neck && hip && !own[0]) own.push(neck.map((at, i) => at + (at - hip[i]) * .5));
        return own.filter(Boolean);
    });
    const [xs, ys] = [0, 1].map(i => seen.map(p => p[i]));
    const room = box.h * .09;
    const [left, right, top, bottom] = [Math.min(...xs) - room, Math.max(...xs) + room, Math.min(...ys) - room, Math.max(...ys) + room];
    const h = Math.max(bottom - top, (right - left) * 1.25), w = h * .8;
    const within = (middle, length, limit) => length > limit ? (limit - length) / 2 : Math.min(limit - length, Math.max(0, middle - length / 2));
    return [within((left + right) / 2, w, width), within((top + bottom) / 2, h, height), w, h];
}

/** A pose from the library's list ({figure, aspect, width, height}) as the drawing wants it: every person, the framing filled in. */
export function listedPose({ figure, aspect, width, height }) {
    const [w, h] = width && height ? [width, height] : sizeForAspect(aspect);
    return { aspect, ...figure, view: { width: w, height: h, scale: 1, flip: false, offset_x: 0, offset_y: 0, ...figure.view } };
}

/** `pose` as a picture: the whole of what it frames, or `close` around the people. */
export function posePicture(pose, { close = false } = {}) {
    const { width, height } = pose.view, box = frame(pose);
    const picture = svg('svg', { class: 'anomalous-pose-picture', viewBox: (close ? closeUp(pose, box) : [0, 0, width, height]).join(' '), 'aria-hidden': 'true' });
    if (!close) picture.append(svg('rect', { class: 'anomalous-pose-edge', width, height, 'vector-effect': 'non-scaling-stroke' }));
    drawBodies(picture, pose, box);
    pose.people.forEach((_, person) => drawPerson(picture, pose, person, box, false));
    picture.querySelectorAll('circle[opacity="0.24"]').forEach(dot => dot.remove());
    return picture;
}

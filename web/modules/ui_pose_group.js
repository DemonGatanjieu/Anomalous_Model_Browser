/**
 * The box round what is chosen on the pose editor's stage, a limb, a few joints or a whole figure: four corners make it larger
 * or smaller and a knob turns it (pose_body.js does both). Everything here is in the picture's own units; the stage
 * (ui_pose_stage.js) draws it last and says where a press fell.
 */
import { clamp } from './pose_geometry.js';
import { bounds, corners } from './pose_people.js';
import { steady, svg } from './ui_pose_drawing.js';

const ROOM = 14, KNOB = 26, EDGE = 9; // pixels: round the joints, from the box to its knob, and from the picture's edge
const ARROW = 'M3.4 1.9A3.9 3.9 0 1 1 3.6 -1.5M3.9 -4.3 3.7 -1.3 .8 -1.6';

/**
 * {corners, knob, foot, pivot} of the `chosen` joints of `person` as `box` (pose_geometry.js frame) shows them. `pivot`: where they turn.
 * `pixel`: a screen pixel at Fit. All of it stays in the picture, so a figure that fills it can still be held.
 */
export function groupShape(person, chosen, box, view, pivot, pixel) {
    const points = person.map((p, i) => p && chosen.has(i) ? box.project(p) : null);
    if (!points.some(Boolean)) return null;
    const [left, top, right, bottom] = bounds(points), x = n => clamp(n, EDGE * pixel, view.width - EDGE * pixel), y = n => clamp(n, EDGE * pixel, view.height - EDGE * pixel);
    const held = [x(left - ROOM * pixel), y(top - ROOM * pixel), x(right + ROOM * pixel), y(bottom + ROOM * pixel)];
    const middle = (held[0] + held[2]) / 2, above = held[1] - KNOB * pixel, below = held[3] + KNOB * pixel;
    const [foot, knob] = above >= EDGE * pixel ? [held[1], above] : below <= view.height - EDGE * pixel ? [held[3], below] : [held[1], held[1] + KNOB * pixel];
    return { corners: corners(held), foot: [middle, foot], knob: [middle, knob], pivot: box.project(pivot) };
}

/** `shape` turned by `angle` (on the screen) about its pivot, to go with the pointer while it turns. */
export function turnedShape(shape, angle) {
    const [x, y] = shape.pivot, c = Math.cos(angle), s = Math.sin(angle);
    const turn = ([a, b]) => [x + (a - x) * c - (b - y) * s, y + (a - x) * s + (b - y) * c];
    return { ...shape, corners: shape.corners.map(turn), foot: turn(shape.foot), knob: turn(shape.knob) };
}

export function drawGroup(layer, shape, pixel) {
    const group = svg('g', { class: 'anomalous-pose-group-box' });
    const dot = ([cx, cy], r, name) => svg('circle', { class: name, cx, cy, r: r * pixel, style: steady('r', r * pixel), 'vector-effect': 'non-scaling-stroke' });
    const [x, y] = shape.knob;
    group.append(svg('polygon', { points: shape.corners.map(p => p.join(',')).join(' '), 'vector-effect': 'non-scaling-stroke' }),
        svg('line', { x1: shape.foot[0], y1: shape.foot[1], x2: x, y2: y, 'vector-effect': 'non-scaling-stroke' }),
        dot(shape.pivot, 3.5, 'is-pivot'), ...shape.corners.map(p => dot(p, 5.5, 'is-corner')), dot(shape.knob, 9, 'is-knob'));
    const arrow = svg('g', { transform: `translate(${x} ${y}) scale(${pixel})` });
    arrow.append(svg('path', { d: ARROW, class: 'is-arrow' }));
    group.append(arrow);
    layer.append(group);
}

/** What of `shape` a press took, `near(point)` being its distance in pixels: "turn", a corner's number, or null; never what is further than `most`. */
export function handleAt(shape, near, most) {
    const [turn, ...sides] = [near(shape.knob) - 2, ...shape.corners.map(near)], corner = Math.min(...sides);
    if (Math.min(turn, corner) >= Math.min(most, 12)) return null;
    return turn <= corner ? 'turn' : sides.indexOf(corner);
}

/** Whether a point of the picture is in the box. */
export const inShape = (shape, [x, y]) => {
    const [left, top, right, bottom] = bounds(shape.corners);
    return x >= left && x <= right && y >= top && y <= bottom;
};

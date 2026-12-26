/**
 * The body a skeleton stands for, so a pose is read at a glance: a plain figure drawn from BODY-18 joints (no page). Points
 * come in equal units, as they are drawn; what comes out is one path per limb, back to front. A guess for the eye only: what
 * ControlNet gets is the skeleton alone. Lengths are in torso lengths (pose_body.js torso).
 */
import { torso } from './pose_body.js';
import { clamp } from './pose_geometry.js';

const plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const less = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const unit = (v, otherwise = [0, 1]) => { const n = Math.hypot(...v); return n > 1e-9 ? [v[0] / n, v[1] / n] : otherwise; };
const middle = points => points.length ? points.reduce((sum, p) => plus(sum, p, 1 / points.length), [0, 0]) : null;
const xy = p => p.map(n => n.toFixed(2)).join(' ');

const round = (c, r) => `M${xy([c[0] - r, c[1]])}a${xy([r, r])} 0 1 1 ${xy([2 * r, 0])}a${xy([r, r])} 0 1 1 ${xy([-2 * r, 0])}z`;

/** A bone with flesh on it: `r` thick at `a`, `s` at `b`, both ends round. Drawn clockwise, as `round` is, so parts of a limb join. */
function piece(a, b, r, s) {
    const along = less(b, a), side = [along[1], -along[0]];
    const out = unit(side, [1, 0]);
    return `M${xy(plus(a, out, r))}L${xy(plus(b, out, s))}L${xy(plus(b, out, -s))}L${xy(plus(a, out, -r))}z${round(a, r)}${round(b, s)}`;
}

/** Shoulders, waist and hips as one shape, `r` thick at the shoulders and `s` at the hips. */
function trunk([a, b], [d, c], r, s) {
    const heart = middle([a, b, c, d]);
    const waist = (from, to) => { const half = middle([from, to]); return plus(half, less(heart, half), .34); };
    const right = waist(b, c), left = waist(d, a), w = (r + s) / 2 * .86;
    // Round the body the same way whichever side is on the left: clockwise, as every piece is.
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const ring = turn >= 0 ? [a, b, right, c, d, left] : [a, left, d, c, right, b];
    return `M${ring.map(xy).join('L')}z` + piece(a, b, r, r) + piece(b, right, r, w) + piece(right, c, w, s) + piece(c, d, s, s) + piece(d, left, s, w) + piece(left, a, w, r);
}

/**
 * `points`: one person's joints where they are drawn, null for none; `hidden`: those not drawn. Gives [{part, d}], `part`
 * being "arm", "leg", "body", "head", or "face" and "join" (over the edge where a limb leaves the body), in the order to draw
 * them; [] when there is too little to go by.
 */
export function bodyShapes(points, hidden = []) {
    const T = torso(points);
    if (!T) return [];
    const seen = points.map((p, i) => hidden.includes(i) ? null : p);
    const [nose, neck] = seen, pair = (a, b) => [points[a] || points[b], points[b] || points[a]];
    const shoulders = pair(2, 5), hips = pair(8, 11);
    const chest = points[1] || (shoulders[0] && middle(shoulders));
    const up = unit(chest && hips[0] ? less(chest, middle(hips)) : [0, -1], [0, -1]);
    const face = [nose, seen[14], seen[15]].filter(Boolean), ears = [seen[16], seen[17]].filter(Boolean);

    let skull = null;
    if (ears.length === 2) skull = middle(ears);
    else if (ears.length && nose) skull = plus(ears[0], less(nose, ears[0]), .3);
    else if (face.length) skull = plus(middle(face), up, .05 * T);
    else if (neck) skull = plus(neck, up, .36 * T); // seen from behind
    const looks = skull && face.length ? less(middle(face), skull) : [0, 0];

    const limb = (part, a, b, c, [r, s, u], end) => {
        const [from, joint, to] = [seen[a], seen[b], seen[c]];
        if (!from || !joint) return null;
        const tip = to && end(to, unit(less(to, joint)));
        return { part, d: piece(from, joint, r * T, s * T) + (to ? piece(joint, to, s * T, u * T) + piece(to, tip, u * T, u * T * .92) : '') };
    };
    const hand = (wrist, along) => plus(wrist, along, .13 * T);
    /** A foot points where the face looks: to a side from the side, at the viewer (short) from the front. */
    const foot = (ankle, along) => {
        const aside = [-along[1], along[0]];
        return plus(plus(ankle, along, .1 * T), aside, clamp(dot(looks, aside) / (.09 * T), -1, 1) * .2 * T);
    };
    const arms = [limb('arm', 2, 3, 4, [.1, .072, .05], hand), limb('arm', 5, 6, 7, [.1, .072, .05], hand)];
    // Thighs meet between the legs, however wide the hips are.
    const thigh = points[8] && points[11] ? clamp(Math.hypot(...less(points[8], points[11])) / 2 / T, .15, .24) : .15;
    const legs = [limb('leg', 8, 9, 10, [thigh, .1, .062], foot), limb('leg', 11, 12, 13, [thigh, .1, .062], foot)];

    let body = null;
    if (shoulders[0] && chest) {
        const low = hips[0] ? hips : shoulders.map(p => plus(plus(chest, less(p, chest), .7), up, -1.05 * T));
        body = { part: 'body', d: trunk(shoulders, low, .1 * T, .13 * T) + (skull ? piece(chest, skull, .085 * T, .08 * T) : '') };
    }
    const head = [];
    if (skull) {
        const crown = unit(chest ? less(skull, chest) : up, up);
        // As large as a usual one, unless the ears stand well further out than on one.
        const wide = Math.max(...[[ears[0], ears[1], 1], [nose, ears[0], 1.6], [nose, ears[1], 1.6]].map(([a, b, k]) => a && b ? Math.hypot(...less(a, b)) * k : 0));
        const H = T * clamp(1 + (wide / (.28 * T) - 1.15) * 1.3, 1, 1.9);
        head.push({ part: 'head', d: piece(plus(skull, crown, .07 * H), plus(skull, crown, -.07 * H), .2 * H, .165 * H) });
        if (face.length) head.push({ part: 'face', d: round(plus(skull, looks, .75), .115 * H) });
    }
    /** Flesh from each joint into the body, over the limb's end there: a thigh grows out of the hips, with no line around it. */
    const join = (limbs, joints, into, r, s) => body && limbs.some(Boolean) ? { part: 'join',
        d: limbs.map((it, i) => it ? piece(joints[i], into(joints[i]), r * T, s * T) : '').join('') + (limbs.every(Boolean) ? piece(...joints, r * T, r * T) : '') } : null;
    const hip = join(legs, [points[8], points[11]], p => plus(p, up, .2 * T), thigh - .004, .1);
    const shoulder = join(arms, [points[2], points[5]], p => plus(p, unit(less(chest, p)), .12 * T), .096, .07);
    const order = face.length || !skull ? [body, ...legs, hip, ...head, ...arms, shoulder] : [...arms, body, ...legs, hip, ...head];
    return order.filter(Boolean);
}

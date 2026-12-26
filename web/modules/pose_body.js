/**
 * Dragging a joint the way a body moves (no page). Bones keep their length, what hangs on a joint comes along, and the
 * head and shoulders stop where a neck and a spine do. A limb pointing at the viewer looks short, so it may be pulled out
 * to the length of the other side's. A flat figure does not say which way it faces, so a knee may bend either way.
 * One point alone, pulled anywhere, is pose_geometry.js movePoint. Points here are [x * aspect, y], equal units.
 */
import { clamp, distance } from './pose_geometry.js';

/** Bones from the neck outwards: from, to, the same bone on the other side, and its usual length in torso lengths. */
const BONES = [[1, 8, 11, 1], [1, 11, 8, 1], [1, 2, 5, .25], [1, 5, 2, .25], [1, 0, 0, .27], [2, 3, 6, .46], [5, 6, 3, .46],
    [3, 4, 7, .44], [6, 7, 4, .44], [8, 9, 12, .68], [11, 12, 9, .68], [9, 10, 13, .72], [12, 13, 10, .72],
    [0, 14, 15, .09], [0, 15, 14, .09], [14, 16, 17, .1], [15, 17, 16, .1]];
const FROM = Object.fromEntries(BONES.map(([from, to]) => [to, from]));
/** What hangs on a joint: a shoulder carries its arm. */
const hanging = joint => BONES.filter(([from]) => from === joint).flatMap(([, to]) => [to, ...hanging(to)]);
const LONGEST = 1.6;  // times the usual length; the built-in figures reach 1.5
const HEAD = [0, 14, 15, 16, 17], UPPER = [1, 2, 3, 4, 5, 6, 7, ...HEAD];
const NECK_TILT = 45, SHOULDER_TILT = 35;  // degrees from straight

const less = (a, b) => [a[0] - b[0], a[1] - b[1]];
const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const inside = p => p.every(n => n >= -1e-9 && n <= 1 + 1e-9);
const middle = values => [...values].sort((a, b) => a - b)[values.length >> 1];
const angleOf = (from, to) => Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
const turned = (point, about, angle, by = 1) => {
    const [x, y] = less(point, about), c = Math.cos(angle) * by, s = Math.sin(angle) * by;
    return [about[0] + x * c - y * s, about[1] + x * s + y * c];
};
const flat = (person, aspect) => person.map(p => p && [p[0] * aspect, p[1]]);
const framed = (person, aspect) => person.map(p => p && [clamp(p[0] / aspect, 0, 1), clamp(p[1], 0, 1)]);
const bone = (p, to) => p[to] && p[FROM[to]] ? distance(p[FROM[to]], p[to]) : 0;
const hipsOf = p => p[8] && p[11] ? [(p[8][0] + p[11][0]) / 2, (p[8][1] + p[11][1]) / 2] : p[8] || p[11];

/** The torso length most bones agree on, whatever one or two pulled ones say. */
export function torso(p) {
    const says = BONES.filter(([, to]) => to < 14 && bone(p, to)).map(([, to, , usual]) => bone(p, to) / usual);
    return says.length ? middle(says) : 0;
}

/** How long a bone may be pulled out: as the other side's, never past what a body has. */
function full(p, to) {
    const [, , other, usual] = BONES.find(b => b[1] === to);
    return Math.max(bone(p, to), Math.min(bone(p, other), usual * LONGEST * torso(p)));
}

/** Two bones of lengths `a` and `b` from `root` to as near `target` as they get, bent to the side they were. */
function solve(root, joint, end, target, side, a, b) {
    if (Math.min(a, b) < 1e-6) return [joint, end];
    const away = distance(root, target);
    const d = clamp(away, Math.abs(a - b) + 1e-7, a + b);
    const [x, y] = away ? less(target, root).map(n => n / away) : less(end, root).map(n => n / (distance(root, end) || 1));
    const out = less(end, root), knee = less(joint, root);
    const along = (a * a - b * b + d * d) / (2 * d);
    const offset = Math.sqrt(Math.max(0, a * a - along * along)) * (Math.sign(out[0] * knee[1] - out[1] * knee[0]) || side);
    return [plus(root, [along * x - offset * y, along * y + offset * x]), plus(root, [d * x, d * y])];
}

/** A hand or foot goes where it is pulled, elbow or knee following; past its reach the limb is straight. */
function reach(p, end, to, side) {
    const root = p[end - 2];
    let a = bone(p, end - 1), b = bone(p, end);
    const more = full(p, end - 1) + full(p, end) - a - b, beyond = distance(root, to) - a - b;
    if (more > 1e-9 && beyond > 0) {
        const part = Math.min(1, beyond / more);
        a += part * (full(p, end - 1) - a);
        b += part * (full(p, end) - b);
    }
    return solve(root, p[end - 1], p[end], to, side, a, b);
}

/** The joints that go along by `by`. */
function carry(p, next, joints, by) {
    for (const i of joints) if (p[i]) next[i] = plus(p[i], by);
}

/** `turn` held so that `now` + turn stays within `most` degrees, or where it already is when further. */
function held(now, turn, most) {
    const limit = Math.max(most * Math.PI / 180, Math.abs(now));
    let next = now + turn;
    if (Math.abs(next) > Math.PI) next -= Math.sign(next) * 2 * Math.PI;
    return clamp(next, -limit, limit) - now;
}

function shoulders(p, index, to) {
    const next = p.slice(), hips = hipsOf(p), neck = p[1];
    const across = less(p[index], neck), wanted = less(to, neck);
    const up = hips ? less(neck, hips) : [0, -1];
    const straight = across[0] * -up[1] + across[1] * up[0] < 0 ? [up[1], -up[0]] : [-up[1], up[0]];
    const turn = held(angleOf(straight, across), angleOf(across, wanted), SHOULDER_TILT);
    // Pulled towards the neck both narrow, as a body turning sideways; outwards they widen to a body's own width.
    const along = Math.hypot(...wanted) * Math.cos(angleOf(across, wanted) - turn) / Math.hypot(...across);
    for (const s of [2, 5]) if (p[s]) {
        const own = bone(p, s), widest = Math.max(full(p, s), .25 * torso(p)) / own;
        next[s] = turned(p[s], neck, turn, clamp(along, .2, widest));
        carry(p, next, hanging(s), less(next[s], p[s]));
    }
    return next;
}

/** The body goes with its hips; feet it stands on stay, so it crouches and gets up. */
function hipsTo(p, index, to) {
    const by = less(to, p[index]), next = p.map(q => q && plus(q, by));
    const ground = Math.max(...[10, 13].map(i => p[i]?.[1] ?? -Infinity)) - .25 * torso(p);
    for (const foot of [10, 13]) if (p[foot] && p[foot - 1] && p[foot - 2] && p[foot][1] >= ground)
        [next[foot - 1], next[foot]] = reach(next, foot, p[foot], foot === 13 ? 1 : -1);
    return next;
}

function bend(p, index, to) {
    const next = p.slice(), hips = hipsOf(p), head = HEAD.includes(index), parent = p[head ? 1 : FROM[index]];
    const spin = (joints, about, angle) => { for (const i of joints) if (p[i]) next[i] = turned(p[i], about, angle); };
    if (index === 8 || index === 11 || (index === 1 && !hips)) return hipsTo(p, index, to);
    if (index !== 1 && (!parent || distance(parent, p[index]) < 1e-6)) carry(p, next, head ? HEAD : [index, ...hanging(index)], less(to, p[index]));
    else if (index === 1) spin(UPPER, hips, angleOf(less(p[1], hips), less(to, hips)));
    else if (head) {
        const face = HEAD.filter(i => p[i]), up = hips ? less(p[1], hips) : [0, -1];
        const centre = p[0] || face.map(i => p[i]).reduce(plus).map(n => n / face.length);
        spin(HEAD, p[1], held(angleOf(up, less(centre, p[1])), angleOf(less(p[index], p[1]), less(to, p[1])), NECK_TILT));
    } else if (index === 2 || index === 5) return shoulders(p, index, to);
    else if ([4, 7, 10, 13].includes(index) && p[index - 2]) [next[index - 1], next[index]] = reach(p, index, to, [4, 13].includes(index) ? 1 : -1);
    else {
        const own = bone(p, index), away = distance(to, parent);
        next[index] = turned(p[index], parent, angleOf(less(p[index], parent), less(to, parent)), clamp(away, own, full(p, index)) / own);
        carry(p, next, hanging(index), less(next[index], p[index]));
    }
    return next;
}

/** The person with `index` pulled towards `point`, as far as the whole of it stays in the frame. */
export function moveBody(person, index, point, aspect) {
    const p = flat(person, aspect);
    const from = p[index], to = [clamp(point[0], 0, 1) * aspect, clamp(point[1], 0, 1)];
    const at = part => bend(p, index, [from[0] + part * (to[0] - from[0]), from[1] + part * (to[1] - from[1])]);
    const fits = next => next.every(q => !q || inside([q[0] / aspect, q[1]]));
    let next = at(1);
    if (!fits(next)) {
        let low = 0, high = 1;
        for (let i = 0; i < 14; i++) {
            const half = (low + high) / 2;
            if (fits(at(half))) low = half;
            else high = half;
        }
        next = at(low);
    }
    return framed(next, aspect);
}

/**
 * Bones pulled out of proportion set right, every one keeping its direction: { person, changed }, `changed` the number
 * of bones. `before`: the same person as opened; a bone goes back to its length then, one that was too long already
 * to the other side's or a usual one. Narrow shoulders are a turned body and stay.
 */
export function evenOut(person, aspect, before = null) {
    const p = flat(person, aspect), was = before && flat(before, aspect);
    const pairs = BONES.map(([, to]) => was && bone(was, to) > 1e-6 && bone(p, to) / bone(was, to)).filter(Boolean);
    const scale = pairs.length ? middle(pairs) : 1;
    const base = pairs.length ? was.map(q => q && [q[0] * scale, q[1] * scale]) : p, unit = torso(base);
    const next = p.slice();
    let changed = 0;
    for (const [from, to, other, usual] of BONES) {
        if (!p[from] || !p[to]) continue;
        const most = usual * LONGEST * unit, now = bone(p, to), own = bone(base, to) || now;
        const sound = own <= most ? own : bone(base, other) && bone(base, other) <= most ? bone(base, other) : usual * unit;
        const widest = Math.max(sound, Math.min(bone(base, other), most), usual === .25 ? .25 * unit : 0);
        const well = now <= widest * 1.03 && (usual === .25 || now >= sound * .97), length = well ? now : sound;
        if (!well) changed++;
        const way = now > 1e-6 ? less(p[to], p[from]).map(n => n / now) : [0, 1];
        next[to] = plus(next[from], way.map(n => n * length));
    }
    if (!changed) return { person, changed };
    // Most joints stay where they were, and all of them in the frame.
    const shift = [0, 1].map(k => {
        const size = k ? 1 : aspect, values = next.filter(Boolean).map(q => q[k]);
        const by = -middle(next.map((q, i) => q && q[k] - p[i][k]).filter(n => n !== null));
        return clamp(by, -Math.min(...values), Math.max(-Math.min(...values), size - Math.max(...values)));
    });
    return { person: framed(next.map(q => q && plus(q, shift)), aspect), changed };
}

/**
 * Dragging a joint the way a body moves (no page). Bones keep their length, what hangs on a joint comes along, and the
 * head and shoulders stop where a neck and a spine do. A limb pointing at the viewer looks short, so it may be pulled out
 * to the length of the other side's. A flat figure does not say which way it faces, so a knee may bend either way, but
 * a foot pulled up high never folds it past the chest.
 * One point alone, pulled anywhere, is pose_geometry.js movePoint. Points here are [x * aspect, y], equal units.
 *
 * Several joints together move, turn and grow as what they are part of: an arm about its shoulder, a leg about its hip, the
 * head about the neck, the upper body about the hips, and all of it freely.
 */
import { clamp, distance, movePoint } from './pose_geometry.js';
import { bounds, movePerson, scalePerson } from './pose_people.js';

/** Bones from the neck outwards: from, to, the same bone on the other side, and its usual length in torso lengths. */
const BONES = [[1, 8, 11, 1], [1, 11, 8, 1], [1, 2, 5, .25], [1, 5, 2, .25], [1, 0, 0, .27], [2, 3, 6, .46], [5, 6, 3, .46],
    [3, 4, 7, .44], [6, 7, 4, .44], [8, 9, 12, .68], [11, 12, 9, .68], [9, 10, 13, .72], [12, 13, 10, .72],
    [0, 14, 15, .09], [0, 15, 14, .09], [14, 16, 17, .1], [15, 17, 16, .1]];
const FROM = Object.fromEntries(BONES.map(([from, to]) => [to, from]));
/** What hangs on a joint: a shoulder carries its arm. */
const hanging = joint => BONES.filter(([from]) => from === joint).flatMap(([, to]) => [to, ...hanging(to)]);
const LONGEST = 1.6;  // times the usual length; the built-in figures reach 1.5
const HEAD = [0, 14, 15, 16, 17], UPPER = [1, 2, 3, 4, 5, 6, 7, ...HEAD];
const LIMBS = [[2, 3, 4], [5, 6, 7], [8, 9, 10], [11, 12, 13]];
/** The parts one takes hold of together. An arm or a leg is the figure's own here; partsOf says which side it shows on. */
const PARTS = { body: Array.from({ length: 18 }, (_, i) => i), head: HEAD, upper: UPPER };
const NECK_TILT = 45, SHOULDER_TILT = 35;  // degrees from straight
const FOLDED = 50 * Math.PI / 180;  // a thigh closer than this to the way up to the neck lies on the chest

export const less = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const inside = p => p.every(n => n >= -1e-9 && n <= 1 + 1e-9);
const middle = values => [...values].sort((a, b) => a - b)[values.length >> 1];
const angleOf = (from, to) => Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
const turned = (point, about, angle, by = 1) => {
    const [x, y] = less(point, about), c = Math.cos(angle) * by, s = Math.sin(angle) * by;
    return [about[0] + x * c - y * s, about[1] + x * s + y * c];
};
export const flat = (person, aspect) => person.map(p => p && [p[0] * aspect, p[1]]);
export const framed = (person, aspect) => person.map(p => p && [clamp(p[0] / aspect, 0, 1), clamp(p[1], 0, 1)]);
const bone = (p, to) => p[to] && p[FROM[to]] ? distance(p[FROM[to]], p[to]) : 0;
export const hipsOf = p => p[8] && p[11] ? [(p[8][0] + p[11][0]) / 2, (p[8][1] + p[11][1]) / 2] : p[8] || p[11];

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

/** Two bones of lengths `a` and `b` from `root` to as near `target` as they get, bent to the side they were (0 when straight: `side`). */
export function solve(root, joint, end, target, side, a, b) {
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

/** The foot pulled up above the hips: a knee that would fold past the chest goes to the other side of the leg, out of the way. */
function lift(p, foot, to, side) {
    const bent = reach(p, foot, to, side), hip = p[foot - 2], hips = hipsOf(p), up = p[1] && hips && less(p[1], hips);
    if (!up || distance(to, p[foot]) < 1e-9) return bent;
    const [rise, across] = [less(bent[1], hip), less(bent[0], hip)], off = knee => Math.abs(angleOf(up, less(knee, hip)));
    if (rise[0] * up[0] + rise[1] * up[1] <= 0 || off(bent[0]) >= FOLDED) return bent;
    const turn = 2 * angleOf(across, rise), other = turned(bent[0], hip, turn);
    return off(other) > off(bent[0]) ? [other, bent[1]] : bent;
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

/** `next`, with the feet `p` stands on back where they were, knees following; `loose` ones go along. */
function standing(p, next, loose = new Set()) {
    const ground = Math.max(...[10, 13].map(i => p[i]?.[1] ?? -Infinity)) - .25 * torso(p);
    for (const foot of [10, 13]) if (!loose.has(foot) && p[foot] && p[foot - 1] && p[foot - 2] && p[foot][1] >= ground)
        [next[foot - 1], next[foot]] = reach(next, foot, p[foot], foot === 13 ? 1 : -1);
    return next;
}

/** The body goes with its hips; feet it stands on stay, so it crouches and gets up. */
const hipsTo = (p, index, to) => standing(p, p.map(q => q && plus(q, less(to, p[index]))));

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
    else if ([4, 7, 10, 13].includes(index) && p[index - 2]) [next[index - 1], next[index]] = (index > 7 ? lift : reach)(p, index, to, [4, 13].includes(index) ? 1 : -1);
    else {
        const own = bone(p, index), away = distance(to, parent);
        next[index] = turned(p[index], parent, angleOf(less(p[index], parent), less(to, parent)), clamp(away, own, full(p, index)) / own);
        // The hand or foot stays where it is, as near as its bone lets it.
        const [end] = hanging(index), left = p[end] ? distance(p[end], next[index]) : 0;
        if (left > 1e-6) next[end] = plus(next[index], less(p[end], next[index]).map(n => n * bone(p, end) / left));
        else carry(p, next, hanging(index), less(next[index], p[index]));
    }
    return next;
}

/** `at(1)` framed, or as much of it as keeps the whole person in the frame. */
function within(at, aspect) {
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

/** The person with `index` pulled towards `point`, as far as the whole of it stays in the frame. */
export function moveBody(person, index, point, aspect) {
    const p = flat(person, aspect);
    const from = p[index], to = [clamp(point[0], 0, 1) * aspect, clamp(point[1], 0, 1)];
    return within(part => bend(p, index, [from[0] + part * (to[0] - from[0]), from[1] + part * (to[1] - from[1])]), aspect);
}

/** The parts as they show: {leftArm: joints, …}. The left arm is the one on the left of the picture, whichever of the figure's it is. */
export function partsOf(person, flip = false) {
    const sides = (a, b) => person[a[0]] && person[b[0]] && person[a[0]][0] > person[b[0]][0] !== flip ? [b, a] : [a, b];
    const [leftArm, rightArm] = sides(LIMBS[0], LIMBS[1]), [leftLeg, rightLeg] = sides(LIMBS[2], LIMBS[3]);
    return { ...PARTS, leftArm, rightArm, leftLeg, rightLeg };
}

/**
 * What the chosen joints are pieces of, each by itself: {joints that go along, `about` what they turn, `feet`: which of them may
 * leave the ground, `lead`: the joint that stands for the piece, `pull`: bend() takes that one}.
 */
function pieces(p, chosen) {
    const has = i => Boolean(p[i]) && chosen.has(i), hips = hipsOf(p);
    const bare = ([root, ...rest]) => has(root) && !rest.some(has); // a shoulder or a hip without its limb
    const trunk = has(1) || LIMBS.slice(0, 2).every(bare), waist = LIMBS.slice(2).every(bare);
    const found = [];
    if (trunk && (has(8) || has(11))) found.push({ joints: PARTS.body, about: hips, lead: 1, feet: chosen });
    else if (trunk) found.push({ joints: UPPER, about: hips, lead: 1, pull: !hips });
    else if (waist) found.push({ joints: PARTS.body.filter(i => !UPPER.includes(i)), about: hips, lead: 8, feet: new Set(), pull: true });
    if (!trunk && HEAD.some(has)) found.push({ joints: HEAD, about: p[1], lead: HEAD.find(has), pull: true });
    LIMBS.forEach(([root, middle, end], n) => {
        const own = [root, middle, end].filter(has);
        if (!own.length || (n < 2 && trunk) || (n > 1 && (waist || found[0]?.feet))) return;
        const alone = own.length === 1, tip = alone && own[0] === end;
        found.push({ joints: tip && p[middle] ? [end] : [middle, end], about: (tip && p[middle]) || p[root], lead: alone ? own[0] : has(end) ? end : middle, pull: alone });
    });
    return found;
}

const every = (person, chosen) => person.every((q, i) => !q || chosen.has(i));
/** Between the chosen joints, the face counting as one: the same spot however they are turned. */
const middleOf = (p, chosen) => {
    const own = p.filter((q, i) => q && chosen.has(i) && i < 14), of = own.length ? own : p.filter((q, i) => q && chosen.has(i));
    return of.reduce(plus).map(n => n / of.length);
};
/** Turned by `angle` and `size` times as large about `about`; what is missing stays missing. */
const spun = (p, joints, about, angle, size = 1) => p.map((q, i) => q && joints.includes(i) ? turned(q, about, angle, size) : q);

/** Where the chosen joints turn: their one piece's joint, else the middle of them. A point of the frame. */
export function pivotOf(person, chosen, aspect, free = false) {
    const p = flat(person, aspect), found = free || every(person, chosen) ? [] : pieces(p, chosen);
    const [x, y] = found.length === 1 && found[0].about || middleOf(p, chosen);
    return [x / aspect, y];
}

/**
 * The person with the chosen joints moved by `by` (of the frame). `held`: the one under the pointer, which leads its piece.
 * `free`: they alone go, whatever hangs on them. As far as the whole of it stays in the frame.
 */
export function moveJoints(person, chosen, by, aspect, { held = null, free = false } = {}) {
    if (every(person, chosen)) return movePerson(person, ...by);
    const [only] = chosen, to = i => plus(person[i], by);
    if (chosen.size === 1) return person[only] ? (free ? movePoint : moveBody)(person, only, to(only), aspect) : person;
    const p = flat(person, aspect), far = [by[0] * aspect, by[1]];
    if (free) return within(part => p.map((q, i) => q && chosen.has(i) ? plus(q, far.map(n => n * part)) : q), aspect);
    return within(part => pieces(p, chosen).reduce((next, { joints, about, lead, feet, pull }) => {
        if (feet && !pull) return standing(next, next.map(q => q && plus(q, far.map(n => n * part))), feet);
        const guide = joints.includes(held) && chosen.has(held) ? held : lead, wanted = plus(next[guide], far.map(n => n * part));
        if (pull) return bend(next, guide, wanted);
        if (!about) return next.map((q, i) => q && joints.includes(i) ? plus(q, less(wanted, next[guide])) : q);
        return spun(next, joints, about, angleOf(less(next[guide], about), less(wanted, about)));
    }, p), aspect);
}

/** The person with the chosen joints turned by `angle`, each piece about what it hangs on, the whole of it about its middle. */
export function turnJoints(person, chosen, angle, aspect, free = false) {
    const p = flat(person, aspect);
    if (every(person, chosen)) return settled(spun(p, PARTS.body, middleOf(p, chosen), angle), aspect);
    if (free) return within(part => spun(p, [...chosen], middleOf(p, chosen), angle * part), aspect);
    return within(part => pieces(p, chosen).reduce((next, piece) => reshaped(next, piece, angle * part, 1), p), aspect);
}

/** The person with the chosen joints `factor` times as large: each piece about what it hangs on, the whole of it about `anchor`. */
export function sizeJoints(person, chosen, factor, anchor, aspect, free = false) {
    if (every(person, chosen)) return scalePerson(person, factor, anchor);
    const p = flat(person, aspect), most = clamp(factor, .2, 3) - 1;
    if (free) return within(part => spun(p, [...chosen], [anchor[0] * aspect, anchor[1]], 0, 1 + most * part), aspect);
    return within(part => pieces(p, chosen).reduce((next, piece) => reshaped(next, piece, 0, 1 + most * part), p), aspect);
}

function reshaped(p, { joints, about, feet, lead }, angle, size) {
    if (!about) return p;
    if (joints === HEAD && angle) return bend(p, lead, turned(p[lead], about, angle)); // no further than a neck goes
    const next = spun(p, joints, about, angle, size);
    return feet ? standing(p, next, feet) : next;
}

/** A whole figure turned, or the joints of several in one list: moved back into the frame, and made smaller when longer than the frame that way. */
export function settled(p, aspect) {
    const [left, top, right, bottom] = bounds(p), fit = Math.min(1, aspect / (right - left), 1 / (bottom - top));
    const shift = [[left, right, aspect], [top, bottom, 1]].map(([low, high, most]) =>
        clamp((low + high) / 2 * (1 - fit), -low * fit, most - high * fit));
    return framed(p.map(q => q && [q[0] * fit + shift[0], q[1] * fit + shift[1]]), aspect);
}

/**
 * Bones pulled out of proportion set right, every one keeping its direction: { person, changed }, `changed` the number
 * of bones. `before`: the same person as opened; a bone goes back to its length then, one that was too long already
 * to the other side's or a usual one. Narrow shoulders are a turned body and stay. `drawn`: them without the build they
 * were given (pose_build.js), which tells a leg made longer from one pulled too long.
 */
export function evenOut(person, aspect, before = null, drawn = null) {
    const p = flat(person, aspect), was = before && flat(before, aspect);
    const pairs = BONES.map(([, to]) => was && bone(was, to) > 1e-6 && bone(p, to) / bone(was, to)).filter(Boolean);
    const scale = pairs.length ? middle(pairs) : 1;
    const base = pairs.length ? was.map(q => q && [q[0] * scale, q[1] * scale]) : p, unit = torso(base);
    const plain = drawn ? flat(drawn, aspect) : base, whole = torso(plain);
    const next = p.slice();
    let changed = 0;
    for (const [from, to, other, usual] of BONES) {
        if (!p[from] || !p[to]) continue;
        const built = bone(base, to) && bone(plain, to) > 1e-6 ? bone(base, to) * whole / bone(plain, to) : unit;
        const due = usual * built, most = due * LONGEST, now = bone(p, to), own = bone(base, to) || now;
        const sound = own <= most ? own : bone(base, other) && bone(base, other) <= most ? bone(base, other) : due;
        const widest = Math.max(sound, Math.min(bone(base, other), most), usual === .25 ? due : 0);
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

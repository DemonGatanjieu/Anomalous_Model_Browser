/**
 * The people of one pose, as whole figures: add, remove, move and scale (no page, no server). Points are the pose's own
 * normalized ones, so a figure never leaves its frame and the server takes whatever comes out.
 */
import { clamp, frame, ratio } from './pose_geometry.js';
import { MAX_PEOPLE, aspectFor } from './pose_exchange.js';

const SMALLEST = .08;  // of the frame's height
/** Someone standing, arms down: x from the middle and y from the head, in figure heights. */
const STANDING = [[.008, .017], [0, .1], [-.092, .117], [-.117, .275], [-.092, .417], [.092, .117], [.133, .275], [.108, .408],
    [-.05, .483], [-.067, .733], [-.083, 1], [.05, .483], [.067, .733], [.083, 1], [-.017, 0], [.033, 0], [-.042, .017], [.058, .017]];
const HALF = .135;
const tidy = n => Math.round(clamp(n, 0, 1) * 1e5) / 1e5;

/** [left, top, right, bottom] of every joint it has, hidden ones too: they move along. */
export function bounds(person) {
    const points = person.filter(Boolean);
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** A standing figure as tall as person `beside`, feet on the same line, where the others leave the most room. Its index. */
export function addPerson(pose, beside = 0) {
    if (pose.people.length >= MAX_PEOPLE) return beside;
    const boxes = pose.people.map(bounds), [, top, , bottom] = boxes[beside] || boxes[0];
    const aspect = ratio(pose);
    const tall = Math.min(clamp(bottom - top, .3, .9), aspect / (2 * HALF));
    const half = HALF * tall / aspect, feet = Math.max(tall, bottom);
    const room = x => Math.min(...boxes.map(([left, , right]) => Math.abs(x - (left + right) / 2)));
    let best = .5;
    for (let i = 0; i <= 40; i++) {
        const x = half + (1 - 2 * half) * i / 40;
        if (room(x) > room(best) + 1e-6) best = x;
    }
    best = clamp(best, half, 1 - half);
    pose.people.push(STANDING.map(([x, y]) => [tidy(best + x * tall / aspect), tidy(feet - tall + y * tall)]));
    pose.hidden.push([]);
    pose.build?.push(null);
    return pose.people.length - 1;
}

/** `pose` in a frame of the shape `width` × `height` instead: in the middle, as tall as it was or as wide as fits. */
export function reframed(pose, width, height) {
    const from = ratio(pose), to = width / height, size = Math.min(1, to / from);
    const people = pose.people.map(person => person.map(p => p && [tidy(.5 + (p[0] - .5) * size * from / to), tidy(.5 + (p[1] - .5) * size)]));
    return { ...pose, people, ratio: to, aspect: aspectFor(to), view: { ...pose.view, width, height }, width, height };
}

/**
 * `edit(pose)` with all of the picture to move in. A pose made smaller, or of another shape than its picture, lies in a frame of
 * its own inside it that nobody sees: when the edit goes past that one, the picture becomes the frame, everybody looking as they did.
 */
export function inPicture(pose, edit) {
    const { width, height, flip } = pose.view, box = frame(pose), framed = people => people.flat().every(p => !p || p.every(n => n >= -1e-9 && n <= 1 + 1e-9));
    const wide = pose.people.map(person => person.map(p => {
        const [x, y] = p ? box.project(p) : [];
        return p && [flip ? 1 - x / width : x / width, y / height];
    }));
    const covered = box.x < 1 && box.y < 1 && box.x + box.w > width - 1 && box.y + box.h > height - 1, next = structuredClone(pose);
    if (covered || !framed(wide)) {
        edit(next);
        return next;
    }
    Object.assign(next, { people: structuredClone(wide), ratio: width / height, aspect: aspectFor(width / height) });
    Object.assign(next.view, { scale: 1, offset_x: 0, offset_y: 0 });
    edit(next);
    const back = next.people.map((person, n) => person.map((p, i) => p && (p.every((v, k) => v === wide[n][i][k]) ? pose.people[n][i]
        : box.unproject([(flip ? 1 - p[0] : p[0]) * width, p[1] * height]))));
    return framed(back) ? { ...structuredClone(pose), people: back.map(person => person.map(p => p && p.map(n => clamp(n, 0, 1)))) } : next;
}

/** One person always stays. */
export function removePerson(pose, index) {
    if (pose.people.length < 2 || !pose.people[index]) return;
    pose.people.splice(index, 1);
    pose.hidden.splice(index, 1);
    pose.build?.splice(index, 1);
}

/** Moved as it is, up to the frame's edge. */
export function movePerson(person, dx, dy) {
    const [left, top, right, bottom] = bounds(person);
    const x = clamp(dx, -left, 1 - right), y = clamp(dy, -top, 1 - bottom);
    return person.map(p => p && [tidy(p[0] + x), tidy(p[1] + y)]);
}

/** Larger or smaller about `anchor`, in proportion, up to the frame's edge and down to a figure still worth seeing. */
export function scalePerson(person, factor, anchor) {
    const [, top, , bottom] = bounds(person);
    let most = Infinity;
    for (const point of person) point?.forEach((n, k) => {
        if (n > anchor[k] + 1e-9) most = Math.min(most, (1 - anchor[k]) / (n - anchor[k]));
        else if (n < anchor[k] - 1e-9) most = Math.min(most, anchor[k] / (anchor[k] - n));
    });
    const least = Math.min(1, SMALLEST / Math.max(bottom - top, 1e-6));
    const by = clamp(factor, least, Math.max(least, most));
    return person.map(p => p && p.map((n, k) => tidy(anchor[k] + by * (n - anchor[k]))));
}

/** The corners of a person's box in order: each one's opposite is two on. */
export const corners = ([left, top, right, bottom]) => [[left, top], [right, top], [right, bottom], [left, bottom]];

/** How many times as large a corner pulled from `from` to `to` asks for, `anchor` staying (points of the frame). */
export function pulled(anchor, from, to, aspect) {
    const metric = p => [(p[0] - anchor[0]) * aspect, p[1] - anchor[1]];
    const a = metric(from), b = metric(to), length = a[0] ** 2 + a[1] ** 2;
    return length < 1e-9 ? 1 : (a[0] * b[0] + a[1] * b[1]) / length;
}

/**
 * Whose a press at `at` is; `near(point)` is how far a frame point is from it on screen, in pixels. The nearest joint's
 * person, then a box it is inside; null outside all of them.
 */
export function personAt(pose, active, at, near) {
    let best = 13, found = null;
    pose.people.forEach((person, i) => person.forEach(point => {
        const d = point ? near(point) : Infinity;
        if (d < best || (d === best && i === active)) { best = d; found = i; }
    }));
    const inside = i => { const [l, t, r, b] = bounds(pose.people[i]); return at[0] >= l && at[0] <= r && at[1] >= t && at[1] <= b; };
    return found ?? [active, ...pose.people.keys()].find(i => pose.people[i] && inside(i)) ?? null;
}

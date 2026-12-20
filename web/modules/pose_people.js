/**
 * The people of one pose, as whole figures: add, remove, move and scale (no page, no server). Points are the pose's own
 * normalized ones, so a figure never leaves its frame and the server takes whatever comes out.
 */
import { clamp, ratio } from './pose_geometry.js';
import { MAX_PEOPLE } from './pose_exchange.js';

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
    return pose.people.length - 1;
}

/** One person always stays. */
export function removePerson(pose, index) {
    if (pose.people.length < 2 || !pose.people[index]) return;
    pose.people.splice(index, 1);
    pose.hidden.splice(index, 1);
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

/**
 * A drag from `from` to `to` (points of the frame) on `part`: {person, corner}. A corner scales the person with the
 * opposite corner staying; no corner moves it.
 */
export function dragPerson(pose, { person, corner }, from, to) {
    const figure = pose.people[person];
    if (corner === undefined) return movePerson(figure, to[0] - from[0], to[1] - from[1]);
    const anchor = corners(bounds(figure))[(corner + 2) % 4], aspect = ratio(pose);
    const metric = p => [(p[0] - anchor[0]) * aspect, p[1] - anchor[1]];
    const a = metric(from), b = metric(to), length = a[0] ** 2 + a[1] ** 2;
    return length < 1e-9 ? figure : scalePerson(figure, (a[0] * b[0] + a[1] * b[1]) / length, anchor);
}

/**
 * What a press at `at` takes hold of; `near(point)` is how far a frame point is from it on screen, in pixels. The chosen
 * person's corners first, then the nearest joint's person, then a box it is inside; null outside all of them.
 */
export function personAt(pose, active, at, near) {
    const own = pose.people[active] && corners(bounds(pose.people[active])).map(near);
    const corner = own ? own.indexOf(Math.min(...own)) : -1;
    if (corner >= 0 && own[corner] < 14) return { person: active, corner };
    let best = 13, found = null;
    pose.people.forEach((person, i) => person.forEach(point => {
        const d = point ? near(point) : Infinity;
        if (d < best || (d === best && i === active)) { best = d; found = i; }
    }));
    const inside = i => { const [l, t, r, b] = bounds(pose.people[i]); return at[0] >= l && at[0] <= r && at[1] >= t && at[1] <= b; };
    if (found === null) found = [active, ...pose.people.keys()].find(i => pose.people[i] && inside(i)) ?? null;
    return found === null ? null : { person: found };
}

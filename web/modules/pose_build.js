/**
 * The build of the people in a pose: longer legs, narrower shoulders, wider hips, the pose itself and their height kept (no page).
 * Longer legs come with a shorter upper body, arms too, the feet staying on their line; the head is as it was. `pose.build` says
 * each person's, {leg, shoulders, hips} as times the pose's own (null: as it is), so another can take its place at any time.
 * A hand that lay on something, a hip, the other hand, somebody's shoulder, lies on it afterwards.
 */
import { clamp, distance, limbs, ratio } from './pose_geometry.js';
import { evenOut, flat, framed, hipsOf, less, plus, settled, solve, torso } from './pose_body.js';

const OWN = Object.freeze({ leg: 1, shoulders: 1, hips: 1 });
export const BUILDS = Object.freeze({ own: OWN, legs: { leg: 1.25, shoulders: 1, hips: 1 }, girl: { leg: 1.25, shoulders: .82, hips: 1.35 } });
/** As far as each goes (api/pose_presets.py BUILD knows them too). */
export const LIMITS = Object.freeze({ leg: [.7, 1.5], shoulders: [.6, 1.5], hips: [.6, 1.8] });

const LEGS = 1.4;   // a leg down to the ankle, in lengths of the upper body
const HAND = .15, TOUCH = .28;  // in torso lengths: from the wrist to what a hand lies on, and how near is on it
const HANGS = .92;  // an arm this straight, its hand as far from the shoulder as its bones go, hangs or reaches
const SKIN = [...limbs, [8, 11], [2, 8], [5, 11]];
const ARMS = [[2, 3, 4], [5, 6, 7]];
const times = (v, k) => [v[0] * k, v[1] * k];

export const sameBuild = (a, b) => Object.keys(OWN).every(key => Math.abs(a[key] - b[key]) < 1e-6);
export const buildOf = (pose, person) => pose.build?.[person] || OWN;
/** Which of BUILDS it is, null for one of the user's own making. */
export const buildName = build => Object.keys(BUILDS).find(name => sameBuild(BUILDS[name], build)) || null;

/** The upper body of somebody whose legs are `leg` times as long and who is no taller for it. */
const trunk = leg => (1 + LEGS) / (1 + LEGS * leg);

/** One person from one build to another, arms hanging on the shoulders as they did. */
function reshaped(p, from, to) {
    const next = p.slice(), hips = hipsOf(p), by = key => to[key] / from[key];
    const legs = hips && (p[9] || p[12]), size = legs ? trunk(to.leg) / trunk(from.leg) : 1;
    const shift = (joints, way) => { for (const i of joints) if (next[i]) next[i] = plus(next[i], way); };
    /** A limb from its root on, every bone `k` times as long. */
    const limb = ([root, ...rest], k) => {
        let last = root;
        for (const i of rest) if (p[i] && p[last]) {
            next[i] = plus(next[last], times(less(p[i], p[last]), k));
            last = i;
        }
    };
    if (hips && p[1]) shift([0, 1, 2, 3, 4, 5, 6, 7, 14, 15, 16, 17], times(less(p[1], hips), size - 1));
    for (const arm of ARMS) {
        if (p[1] && p[arm[0]]) shift(arm, times(less(p[arm[0]], p[1]), by('shoulders') - 1));
        limb(arm, size);
    }
    for (const leg of [[8, 9, 10], [11, 12, 13]]) {
        if (p[leg[0]]) next[leg[0]] = plus(hips, times(less(p[leg[0]], hips), by('hips')));
        limb(leg, size * by('leg'));
    }
    if (!legs) return next;
    const low = q => Math.max(...q.slice(8, 14).filter(Boolean).map(([, y]) => y));
    shift(next.keys(), [0, low(p) - low(next)]);
    return next;
}

/** Where on a line from `a` to `b` is nearest to `at`: 0 to 1. */
const along = (at, a, b) => {
    const way = less(b, a), off = less(at, a), length = way[0] ** 2 + way[1] ** 2;
    return length < 1e-12 ? 0 : clamp((way[0] * off[0] + way[1] * off[1]) / length, 0, 1);
};
const on = (p, [a, b], t) => plus(times(p[a], 1 - t), times(p[b], t));

/** What each hand of `was` lies on: {n, wrist, spot: {n, bone, t}}, `spot` null for a hand in the air. */
function touching(was) {
    return was.flatMap((p, n) => ARMS.filter(arm => arm.every(i => p[i])).map(arm => {
        const [, elbow, wrist] = arm, T = torso(p), length = distance(p[elbow], p[wrist]) || 1;
        const hand = plus(p[wrist], times(less(p[wrist], p[elbow]), HAND * T / length));
        let spot = null, best = TOUCH * T;
        was.forEach((q, m) => SKIN.forEach(bone => {
            if (!q[bone[0]] || !q[bone[1]] || (m === n && bone.some(i => arm.includes(i)))) return;
            for (const at of [hand, p[wrist]]) {
                const t = along(at, q[bone[0]], q[bone[1]]), off = distance(at, on(q, bone, t));
                if (off < best) { best = off; spot = { n: m, bone, t }; }
            }
        }));
        return { n, wrist, spot };
    }));
}

/** `next`, the people `was` with other builds, every hand back on what it lay on. `still(n)`: that person's build stays. */
function handsBack(was, next, still) {
    const hands = touching(was), arms = next.map(p => p.slice());
    const holds = (a, b) => a.spot && a.spot.n === b.n && a.spot.bone[1] === b.wrist && a.spot.t > .6;
    const moved = ({ n, wrist }) => less(next[n][wrist], was[n][wrist]);
    // Arms on arms: each goes where the other is by then.
    for (let round = 0; round < 4; round++) for (const hand of hands) {
        const { n, wrist, spot } = hand, held = hands.find(other => other !== hand && holds(hand, other) && holds(other, hand));
        if (!spot) continue;
        const way = held ? still(n) !== still(held.n) ? moved(still(n) ? hand : held) : times(plus(moved(hand), moved(held)), .5)
            : less(on(arms[spot.n], spot.bone, spot.t), on(was[spot.n], spot.bone, spot.t));
        const [root, elbow, end] = [next[n][wrist - 2], next[n][wrist - 1], next[n][wrist]], [a, b, hung] = [distance(root, elbow), distance(elbow, end), distance(root, end)];
        let to = plus(was[n][wrist], way);
        const away = distance(root, to);
        // One that hangs down the side swings there; its elbow is not pushed out.
        if (spot.n === n && hung > HANGS * (a + b) && away < hung && away) to = plus(root, times(less(to, root), hung / away));
        if (distance(to, end) < 1e-9) continue;
        // Too short now to get there: as long as that takes, up to what it was.
        const own = distance(was[n][wrist - 2], was[n][wrist - 1]) + distance(was[n][wrist - 1], was[n][wrist]);
        const k = clamp(distance(root, to) / (a + b || 1), 1, Math.max(1, own / (a + b || 1)));
        [arms[n][wrist - 1], arms[n][wrist]] = solve(root, elbow, end, to, wrist === 4 ? 1 : -1, a * k, b * k);
    }
    return arms;
}

/** `pose` with its people in `builds`, one each (none given: that person's stays). All of them stay in the frame. */
export function inBuild(pose, builds) {
    const aspect = ratio(pose), was = pose.people.map(p => flat(p, aspect));
    const now = was.map((_, n) => buildOf(pose, n)), wanted = now.map((build, n) => builds[n] || build), still = n => sameBuild(now[n], wanted[n]);
    const { build: _gone, ...rest } = pose, next = handsBack(was, was.map((p, n) => still(n) ? p : reshaped(p, now[n], wanted[n])), still);
    const out = next.flat().some(q => q && (q[0] < 0 || q[1] < 0 || q[0] > aspect || q[1] > 1));
    const all = out ? settled(next.flat(), aspect) : null;
    const people = next.map((p, n) => all ? all.slice(n * 18, n * 18 + 18) : p.every((q, i) => q === was[n][i]) ? pose.people[n] : framed(p, aspect));
    const kept = wanted.map(({ leg, shoulders, hips }, n) => sameBuild(wanted[n], OWN) ? null : { leg, shoulders, hips });
    return { ...rest, people, ...(kept.some(Boolean) ? { build: kept } : {}) };
}

/** Everybody's bones back in proportion, each in the build they have: { people, changed }. As `opened` is the measure while the people
 *  are the same ones. */
export function evenPeople(pose, opened) {
    const known = opened.people.length === pose.people.length, shape = ratio(opened) / ratio(pose); // the frame may have become the picture's since
    const own = pose.people.map(() => OWN);
    const asOpened = builds => inBuild(opened, builds).people.map(p => p.map(q => q && [q[0] * shape, q[1]]));
    const before = known ? asOpened(pose.people.map((_, n) => buildOf(pose, n))) : [], drawn = known ? asOpened(own) : inBuild(pose, own).people;
    const right = pose.people.map((p, n) => evenOut(p, ratio(pose), before[n], drawn[n]));
    return { people: right.map(({ person }) => person), changed: right.reduce((sum, { changed }) => sum + changed, 0) };
}

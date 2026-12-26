/** The build of the people in a pose (web/modules/pose_build.js) and what keeps it (pose_exchange.js, pose_people.js). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUILDS, LIMITS, buildName, buildOf, evenPeople, inBuild } from '../web/modules/pose_build.js';
import { portablePose } from '../web/modules/pose_exchange.js';
import { limbs, ratio } from '../web/modules/pose_geometry.js';
import { addPerson, removePerson } from '../web/modules/pose_people.js';

const presets = JSON.parse(readFileSync(new URL('../api/data/pose_presets.json', import.meta.url), 'utf8'));
const open = id => { const pose = structuredClone(presets.find(item => item.id === id)); return { hidden: pose.people.map(() => []), view: { width: 832, height: 1216 }, ...pose }; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a} is not ${b}`);
const span = (pose, a, b, n = 0, m = n) => { const p = pose.people[n][a], q = pose.people[m][b]; return Math.hypot((p[0] - q[0]) * ratio(pose), p[1] - q[1]); };
const all = (pose, build) => inBuild(pose, pose.people.map(() => build));
const tall = (pose, n = 0) => { const ys = pose.people[n].filter(Boolean).map(p => p[1]); return Math.max(...ys) - Math.min(...ys); };

// Longer legs, the same height, the feet on their line, the head as large; every bone of the legs points where it did.
const stand = open('relaxed'), before = JSON.stringify(stand), long = all(stand, BUILDS.legs);
assert.equal(JSON.stringify(stand), before, 'a copy');
const share = pose => span(pose, 11, 12) + span(pose, 12, 13), body = pose => span(pose, 1, 8);
near(share(long) / body(long) / (share(stand) / body(stand)), 1.25, .02, 'legs to body');
near(tall(long), tall(stand), .012, 'the height');
near(Math.max(long.people[0][10][1], long.people[0][13][1]), Math.max(stand.people[0][10][1], stand.people[0][13][1]), 1e-9, 'the feet');
near(span(long, 0, 1), span(stand, 0, 1), 1e-9, 'the head');
near(span(long, 2, 5), span(stand, 2, 5), 1e-9, 'the shoulders');
const way = (pose, a, b) => Math.atan2(pose.people[0][b][1] - pose.people[0][a][1], (pose.people[0][b][0] - pose.people[0][a][0]) * ratio(pose));
for (const [a, b] of [[8, 9], [9, 10], [11, 12], [12, 13], [1, 0], [1, 2]]) near(way(long, a, b), way(stand, a, b), 1e-9, `bone ${a}-${b}`);
// Arms that hang go on hanging: the elbow is not pushed out.
for (const [a, b, c] of [[2, 3, 4], [5, 6, 7]]) near(span(long, a, c) / (span(long, a, b) + span(long, b, c)), span(stand, a, c) / (span(stand, a, b) + span(stand, b, c)), .01, 'the arm');
// Shoulders and hips each by itself.
const girl = all(stand, BUILDS.girl);
near(span(girl, 2, 5) / span(stand, 2, 5), .82, 1e-6, 'the shoulders');
near(span(girl, 8, 11) / span(stand, 8, 11), 1.35, 1e-6, 'the hips');
assert.deepEqual([girl.build, buildName(buildOf(girl, 0)), buildName(buildOf(stand, 0)), buildName({ ...BUILDS.girl, leg: 1.1 })], [[BUILDS.girl], 'girl', 'own', null]);
// Somebody small stands on the same ground, four fifths as tall below the neck, with a head larger than that; somebody big only fills more room.
const small = all(stand, BUILDS.small), big = all(stand, BUILDS.big), ground = pose => Math.max(...pose.people.flat().slice(8, 14).map(p => p[1]));
near(ground(small), ground(stand), 1e-9, 'the ground of the small one');
for (const [a, b] of [[1, 8], [2, 5], [8, 9], [9, 10], [2, 3], [3, 4]]) near(span(small, a, b) / span(stand, a, b), .8, .01, `bone ${a}-${b}`);
near(span(small, 16, 17) / span(stand, 16, 17), 1.36, 1e-6, 'the head of the small one');
near(tall(big), tall(stand), .02, 'as tall');
near(span(big, 2, 5) / span(stand, 2, 5), 1.4, 1e-6, 'the shoulders of the big one');
near(span(big, 16, 17) / span(stand, 16, 17), .85, 1e-6, 'the head of the big one');
assert.deepEqual([small, big].map(pose => buildName(buildOf(pose, 0))), ['small', 'big']);
// Two small ones stand as near each other as the two did; one small one beside the other keeps to the ground.
const pairs = open('companions'), both = all(pairs, BUILDS.small), oneSmall = inBuild(pairs, [null, BUILDS.small]), apart = pose => Math.abs(pose.people[0][1][0] - pose.people[1][1][0]);
near(apart(both) / apart(pairs), .8, 1e-6, 'as near');
near(Math.max(oneSmall.people[1][10][1], oneSmall.people[1][13][1]), Math.max(pairs.people[1][10][1], pairs.people[1][13][1]), 1e-9, 'the ground beside');
// A portrait goes on filling its frame: the face where it was, larger, on narrower shoulders.
const face = open('portrait_front'), child = all(face, BUILDS.small);
assert.deepEqual([child.people[0][0], child.people[0][1]].flat().map(n => n.toFixed(6)), [face.people[0][0], face.people[0][1]].flat().map(n => n.toFixed(6)));
near(span(child, 2, 5) / span(face, 2, 5), .8, 1e-6, 'narrower');
near(span(child, 16, 17) / span(face, 16, 17), 1.36, 1e-6, 'a larger face');
// One kept before there were heads and sizes is as it was in those.
const early = { leg: 1.25, shoulders: .82, hips: 1.35 };
assert.deepEqual([buildName(buildOf({ build: [early] }, 0)), inBuild({ ...girl, build: [early] }, [BUILDS.own]).build], ['girl', undefined]);
// One after another they never add up, and "as drawn" is what it was.
const back = all(all(all(all(girl, BUILDS.small), BUILDS.big), BUILDS.legs), BUILDS.own);
assert.equal('build' in back, false);
for (const i of [0, 1, 2, 5, 8, 9, 10, 11, 12, 13]) back.people[0][i].forEach((n, k) => near(n, stand.people[0][i][k], 1e-6, `joint ${i}`));

// What touched still does: hands on hips, on knees, held, on somebody's shoulder.
for (const build of [BUILDS.legs, BUILDS.girl, BUILDS.small, BUILDS.big]) {
    const [hips, was] = [all(open('hands_on_hips'), build), open('hands_on_hips')];
    for (const [hand, hip] of [[4, 8], [7, 11]]) near(span(hips, hand, hip), span(was, hand, hip), .03, 'hand and hip');
    const [knees, sat] = [all(open('cross_legged'), build), open('cross_legged')];
    for (const [hand, knee] of [[4, 9], [7, 12]]) near(span(knees, hand, knee), span(sat, hand, knee), .02, 'hand and knee');
    for (const id of ['holding_hands', 'high_five', 'companions']) {
        const pair = open(id), other = all(pair, build);
        near(span(other, 7, 4, 0, 1), span(pair, 7, 4, 0, 1), .02, id);
        // Only one of them changed: the hands still meet, and the other one's body stays where it was.
        const one = inBuild(pair, [null, build]);
        near(span(one, 7, 4, 0, 1), span(pair, 7, 4, 0, 1), .02, id + ', one of them');
        assert.deepEqual([one.people[0].filter((_, i) => ![6, 7].includes(i)), one.build], [pair.people[0].filter((_, i) => ![6, 7].includes(i)), [null, build]]);
    }
}
// Half a figure keeps its body and head; only what is asked of it changes.
const half = open('portrait_front'), wide = all(half, { leg: 1.4, shoulders: 1, hips: 1 });
half.people[0].forEach((p, i) => p && p.forEach((n, k) => near(wide.people[0][i][k], n, 1e-9, `joint ${i}`)));

// Every built-in pose at the ends of every slider: whole, in its frame, no arm longer than it was drawn.
const [low, high] = [0, 1].map(k => Object.fromEntries(Object.entries(LIMITS).map(([key, ends]) => [key, ends[k]])));
for (const preset of presets) for (const build of [...Object.values(BUILDS), low, high, { leg: 1.5, shoulders: .6, hips: 1.8 }]) {
    const pose = open(preset.id), next = all(pose, build);
    next.people.forEach((person, n) => person.forEach((p, i) => assert.ok(pose.people[n][i] ? p.every(v => v >= 0 && v <= 1) : p === null, `${preset.id} ${n} ${i}: ${p}`)));
    if (build.leg > 1 && build.size !== high.size) next.people.forEach((_, n) => limbs.slice(2, 6).forEach(([a, b]) => {
        if (pose.people[n][a] && pose.people[n][b]) assert.ok(span(next, a, b, n) <= span(pose, a, b, n) + 1e-6, `${preset.id} arm ${a}-${b}`);
    }));
}

// Even out knows a build from a bone pulled too long, also once somebody came in; what was pulled goes back to the build's length.
for (const preset of presets) for (const build of [...Object.values(BUILDS), low, high, { leg: 1, shoulders: 1.5, hips: 1 }]) {
    const pose = open(preset.id), next = all(pose, build);
    assert.equal(evenPeople(next, pose).changed, 0, `${preset.id} stays in its build`);
}
const pulled = structuredClone(girl), more = structuredClone(girl);
pulled.people[0][4] = [.02, .9];
const right = evenPeople(pulled, stand);
assert.ok(right.changed > 0);
near(span({ ...pulled, people: right.people }, 3, 4), span(girl, 3, 4), 1e-6, 'the arm of her build again');
addPerson(more);
assert.equal(evenPeople(more, stand).changed, 0);

// It goes along with the pose: exported, somebody added, somebody taken away.
assert.deepEqual(portablePose(girl).build, [BUILDS.girl]);
assert.equal('build' in portablePose(stand), false);
assert.deepEqual(portablePose({ ...girl, build: [early] }).build, [early]);
for (const build of [[], [null, null], [{ leg: 1 }], [{ leg: 9, shoulders: 1, hips: 1 }], [{ ...early, head: 9 }], [{ ...early, size: 'x' }], 'girl', [3]]) assert.throws(() => portablePose({ ...girl, build }), /poseInvalidJson/);
const two = structuredClone(girl);
addPerson(two);
assert.deepEqual(two.build, [BUILDS.girl, null]);
removePerson(two, 0);
assert.deepEqual(two.build, [null]);
console.log('pose build: ok');

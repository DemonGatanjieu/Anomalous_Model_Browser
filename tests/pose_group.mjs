/** Several joints moved, turned and made larger as the parts of a body they are (web/modules/pose_body.js). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installPage } from './fake_page/dom.mjs';
import { moveBody, moveJoints, partsOf, pivotOf, sizeJoints, turnJoints } from '../web/modules/pose_body.js';
import { bounds } from '../web/modules/pose_people.js';
import { frame, limbs, ratio } from '../web/modules/pose_geometry.js';

const presets = JSON.parse(readFileSync(new URL('../api/data/pose_presets.json', import.meta.url), 'utf8'));
const figure = (id, n = 0) => { const pose = presets.find(item => item.id === id); return [pose.people[n], ratio(pose)]; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a} is not ${b}`);
const span = (p, a, b, r) => Math.hypot((p[a][0] - p[b][0]) * r, p[a][1] - p[b][1]);
const same = (a, b, joints, what) => { for (const i of joints) if (a[i]) [0, 1].forEach(k => near(a[i][k], b[i][k], 1e-5, `${what} joint ${i}`)); };
/** Bones as long as before; the two from the neck to the hips share one waist and change a little. */
const kept = (a, b, r, what) => { for (const [x, y] of limbs) if (a[x] && a[y] && ![8, 11].includes(y)) near(span(b, x, y, r), span(a, x, y, r), 1e-4, `${what} bone ${x}-${y}`); };
const framed = (p, what) => p.forEach(q => q && assert.ok(q.every(n => n >= 0 && n <= 1), `${what}: ${q}`));
const REST = joints => Array.from({ length: 18 }, (_, i) => i).filter(i => !joints.includes(i));
const degrees = (p, a, b, r) => Math.atan2(p[b][1] - p[a][1], (p[b][0] - p[a][0]) * r) * 180 / Math.PI;

const [stand, r] = figure('relaxed'), parts = partsOf(stand);
// The left arm is the one on the left of the picture; mirrored, or seen from behind, it is the figure's other one.
assert.deepEqual(parts.leftArm, [2, 3, 4]);
assert.deepEqual(partsOf(stand, true).leftArm, [5, 6, 7]);
assert.deepEqual(partsOf(stand.map(p => p && [1 - p[0], p[1]])).leftLeg, [11, 12, 13]);
assert.deepEqual([parts.body.length, parts.head.length, parts.upper.length], [18, 5, 12]);

{   // An arm swings about its shoulder as it is: nothing else moves, no bone changes, the hand goes after the pointer.
    const arm = new Set(parts.leftArm), up = moveJoints(stand, arm, [-.12, -.2], r);
    same(stand, up, REST([3, 4]), 'arm');
    kept(stand, up, r, 'arm');
    assert.ok(up[4][1] < stand[4][1] - .05 && up[4][0] < stand[4][0]);
    const elbow = i => degrees(i, 2, 3, r) - degrees(i, 3, 4, r);
    near(elbow(up), elbow(stand), 1e-3, 'the elbow keeps its bend');
    // Held by its elbow, the elbow is what follows.
    const by = moveJoints(stand, arm, [-.1, 0], r, { held: 3 }), wanted = [stand[3][0] - .1, stand[3][1]];
    near(degrees(by, 2, 3, r), Math.atan2(wanted[1] - stand[2][1], (wanted[0] - stand[2][0]) * r) * 180 / Math.PI, 1e-3);
    assert.deepEqual(pivotOf(stand, arm, r), stand[2]);
}
{   // Turned by a right angle about the shoulder; larger from there.
    const arm = new Set(parts.rightArm), turned = turnJoints(stand, arm, -Math.PI / 2, r);
    near(((degrees(stand, 5, 7, r) - degrees(turned, 5, 7, r)) + 360) % 360, 90, 1e-3);
    kept(stand, turned, r, 'turned arm');
    const small = sizeJoints(stand, arm, .5, [0, 0], r);
    near(span(small, 5, 6, r), span(stand, 5, 6, r) / 2, 1e-5);
    near(span(small, 6, 7, r), span(stand, 6, 7, r) / 2, 1e-5);
    same(stand, small, REST([6, 7]), 'small arm');
}
{   // Both hands go the same way, elbows following, like one hand does alone.
    const both = moveJoints(stand, new Set([4, 7]), [0, -.1], r);
    near(both[4][1], stand[4][1] - .1, 1e-5);
    near(both[7][1], stand[7][1] - .1, 1e-5);
    same(both, moveBody(moveBody(stand, 4, [stand[4][0], stand[4][1] - .1], r), 7, [stand[7][0], stand[7][1] - .1], r), REST([]), 'each');
    same(stand, both, REST([3, 4, 6, 7]), 'hands');
}
{   // The upper body bends at the waist, arms and head with it, whether or not the arms are chosen too.
    for (const chosen of [parts.upper, [1, 2, 5], [2, 5]]) {
        const bent = moveJoints(stand, new Set(chosen), [.1, 0], r);
        same(stand, bent, [8, 9, 10, 11, 12, 13], 'legs');
        kept(stand, bent, r, 'bent');
        assert.ok(bent[1][0] > stand[1][0] + .05 && bent[0][0] > stand[0][0] + .05 && bent[4][0] !== stand[4][0], String(chosen));
    }
}
{   // The torso with its hips: the body goes and the feet stay; both hips alone crouch once, not twice.
    const torso = moveJoints(stand, new Set([1, 2, 5, 8, 11]), [0, .1], r);
    near(torso[1][1], stand[1][1] + .1, 1e-5);
    same(stand, torso, [10, 13], 'feet');
    const crouch = moveJoints(stand, new Set([8, 11]), [0, .1], r);
    near(crouch[8][1], stand[8][1] + .1, 1e-5);
    near(crouch[1][1], stand[1][1] + .1, 1e-5);
    same(stand, crouch, [10, 13], 'feet');
}
{   // Both legs swing, each about its own hip; the head turns no further than a neck.
    const apart = turnJoints(stand, new Set([...parts.leftLeg, ...parts.rightLeg]), .2, r);
    same(stand, apart, REST([9, 10, 12, 13]), 'legs');
    kept(stand, apart, r, 'legs');
    const head = turnJoints(stand, new Set(parts.head), 3, r);
    kept(stand, head, r, 'head');
    const tilt = Math.abs(degrees(head, 1, 0, r) - degrees(stand, 1, 0, r));
    assert.ok(tilt > 20 && tilt < 70, `${tilt}`);
}
{   // The whole figure: moved as it is, turned to lie down (made to fit the frame), larger about a corner.
    const all = new Set(parts.body), [left, top, right, bottom] = bounds(stand);
    const beside = moveJoints(stand, all, [.05, 0], r);
    near(bounds(beside)[0], left + .05, 1e-4);
    const lying = turnJoints(stand, all, Math.PI / 2, r), flat = bounds(lying);
    framed(lying, 'lying');
    assert.ok((flat[2] - flat[0]) * r > (flat[3] - flat[1]) * 2, 'it lies');
    const k = span(lying, 8, 9, r) / span(stand, 8, 9, r);
    assert.ok(k <= 1 + 1e-9 && k > .5);
    for (const [a, b] of limbs) near(span(lying, a, b, r), span(stand, a, b, r) * k, 1e-4, 'in proportion');
    near((flat[1] + flat[3]) / 2, (top + bottom) / 2, .06, 'where it was');
    near(bounds(sizeJoints(stand, all, .5, [right, bottom], r))[3], bottom, 1e-4);
    near(turnJoints(turnJoints(stand, all, .1, r), all, -.1, r)[4][0], stand[4][0], 1e-4, 'and back');
}
{   // Pulled freely, the chosen ones alone go, bones as long as that takes.
    const loose = moveJoints(stand, new Set([3, 7]), [-.05, .02], r, { free: true });
    same(stand, loose, REST([3, 7]), 'loose');
    for (const i of [3, 7]) near(loose[i][0], stand[i][0] - .05, 1e-6);
    const one = moveJoints(stand, new Set([3]), [-.05, .02], r, { free: true });
    same(stand, one, REST([3]), 'one');
    const round = turnJoints(stand, new Set([3, 4]), Math.PI, r, true);
    near(round[3][0], stand[4][0], 1e-5);
}

// Every part of every built-in figure, any way and any far: in the frame, complete, and bones no longer than they were.
for (const pose of presets) for (const person of pose.people) {
    const aspect = ratio(pose);
    for (const [name, joints] of Object.entries(partsOf(person))) {
        const chosen = new Set(joints.filter(i => person[i]));
        if (!chosen.size) continue;
        const tries = [];
        for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3;
            for (const far of [.05, .6]) tries.push(moveJoints(person, chosen, [Math.cos(a) * far, Math.sin(a) * far], aspect));
            tries.push(turnJoints(person, chosen, a - Math.PI, aspect));
        }
        for (const next of [...tries, sizeJoints(person, chosen, 9, [0, 0], aspect), sizeJoints(person, chosen, .01, [1, 1], aspect)]) {
            framed(next, `${pose.id} ${name}`);
            next.forEach((p, i) => assert.equal(Boolean(p), Boolean(person[i]), `${pose.id} ${name} ${i}`));
        }
        if (name !== 'body') for (const next of tries) for (const [a, b] of [[2, 3], [3, 4], [5, 6], [6, 7], [8, 9], [9, 10], [11, 12], [12, 13]])
            if (person[a] && person[b]) assert.ok(span(next, a, b, aspect) <= span(person, a, b, aspect) + 1e-4, `${pose.id} ${name} stretched ${a}-${b}`);
    }
}
// Joints that are not there are no reason to fail: a shoulder missing, nothing below the chest.
const half = stand.map((p, i) => [2, 8, 9, 10, 11, 12, 13].includes(i) ? null : p);
const carried = moveJoints(half, new Set([2, 3, 4]), [.05, 0], r);
near(carried[3][0], half[3][0] + .05, 1e-6);
near(carried[4][0], half[4][0] + .05, 1e-6);
framed(turnJoints(half, new Set([1, 2, 5]), 1, r), 'half');
console.log('pose group: ok');

// The box on the stage: round the joints with room, in the picture however large they are, its knob always to be had.
{
    installPage();
    const { groupShape, handleAt, inShape, turnedShape } = await import('../web/modules/ui_pose_group.js');
    const pose = { ...presets.find(item => item.id === 'wave'), view: { width: 832, height: 1216, scale: 1, flip: false, offset_x: 0, offset_y: 0 } };
    const person = pose.people[0], box = frame(pose), pixel = 2, inPicture = ([x, y]) => x > 0 && x < 832 && y > 0 && y < 1216;
    for (const chosen of [[2, 3, 4], [0, 14, 15, 16, 17], [8, 9, 10], person.map((_, i) => i)]) {
        const own = new Set(chosen), shape = groupShape(person, own, box, pose.view, pivotOf(person, own, ratio(pose)), pixel);
        assert.ok([...shape.corners, shape.knob].every(inPicture));
        assert.ok(chosen.filter(i => person[i]).every(i => inShape(shape, box.project(person[i]))));
        const near = at => ([x, y]) => Math.hypot(x - at[0], y - at[1]) / pixel;
        assert.equal(handleAt(shape, near(shape.knob), Infinity), 'turn');
        shape.corners.forEach((corner, i) => assert.equal(handleAt(shape, near(corner), Infinity), i));
        assert.equal(handleAt(shape, near(shape.corners[0]), 0), null, 'a joint right under the pointer comes first');
        const round = turnedShape(shape, Math.PI * 2);
        assert.ok(Math.hypot(round.knob[0] - shape.knob[0], round.knob[1] - shape.knob[1]) < 1e-6);
    }
    assert.equal(groupShape(person.map(() => null), new Set([1, 2]), box, pose.view, [0, 0], pixel), null);
}
console.log('pose group box ok');

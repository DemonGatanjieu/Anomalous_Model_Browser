/** Dragging a joint as a body moves, and setting pulled bones right (web/modules/pose_body.js). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evenOut, moveBody } from '../web/modules/pose_body.js';
import { limbs, movePoint, ratio } from '../web/modules/pose_geometry.js';

const presets = JSON.parse(readFileSync(new URL('../api/data/pose_presets.json', import.meta.url), 'utf8'));
const figure = (id, n = 0) => { const pose = presets.find(item => item.id === id); return [pose.people[n], ratio(pose)]; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a} is not ${b}`);
const span = (p, a, b, r) => p[a] && p[b] ? Math.hypot((p[a][0] - p[b][0]) * r, p[a][1] - p[b][1]) : 0;
const by = (person, joint, dx, dy, r) => [person[joint][0] + dx / r, person[joint][1] + dy];
const ARMS_AND_LEGS = [[2, 3], [3, 4], [5, 6], [6, 7], [8, 9], [9, 10], [11, 12], [12, 13]];
const lengthsKept = (before, after, r, bones = ARMS_AND_LEGS) => { for (const [a, b] of bones) near(span(after, a, b, r), span(before, a, b, r), 1e-6, `bone ${a}-${b}`); };

// Every joint of every built-in figure, pulled eight ways, near and far: a body in its frame comes out.
for (const pose of presets) for (const person of pose.people) {
    const r = ratio(pose);
    person.forEach((point, joint) => {
        if (!point) return;
        moveBody(person, joint, point, r).forEach((p, i) => p && p.forEach((n, k) => near(n, person[i][k], 1e-6, `${pose.id} ${joint} at rest`)));
        for (let k = 0; k < 8; k++) for (const far of [.02, .3, 2]) {
            const next = moveBody(person, joint, by(person, joint, Math.cos(k * Math.PI / 4) * far, Math.sin(k * Math.PI / 4) * far, r), r);
            next.forEach((p, i) => assert.ok(person[i] ? p.every(n => n >= 0 && n <= 1) : p === null, `${pose.id} ${joint}: joint ${i} is ${p}`));
            for (const [a, b] of limbs) {
                const was = span(person, a, b, r), other = Math.max(...limbs.filter(([c, d]) => same(a, b, c, d)).map(([c, d]) => span(person, c, d, r)));
                // The waist is one point between the hips, so its two bones share a bend; shoulders widen as a body turns.
                const most = a === 1 && [2, 5].includes(b) ? Math.max(other, .3) : a === 1 && [8, 11].includes(b) ? was * 1.25 : other;
                assert.ok(span(next, a, b, r) <= most + 1e-6, `${pose.id}: ${joint} stretched ${a}-${b}`);
            }
        }
    });
    assert.equal(evenOut(person, r).changed, 0, `${pose.id} is in proportion`);
}
function same(a, b, c, d) {
    const side = i => ({ 5: 2, 6: 3, 7: 4, 11: 8, 12: 9, 13: 10, 15: 14, 17: 16 })[i] ?? i;
    return side(a) === side(c) && side(b) === side(d);
}

const [stand, r] = figure('relaxed');
{   // The hips crouch: the whole body goes down, the feet stay, the knees bend.
    const low = moveBody(stand, 8, by(stand, 8, 0, .15, r), r);
    lengthsKept(stand, low, r);
    for (const foot of [10, 13]) near(span([low[foot], stand[foot]], 0, 1, r), 0, 1e-6, 'a foot');
    near(low[1][1] - stand[1][1], .15, 1e-6, 'the neck');
    assert.ok(span(low, 8, 10, r) < span(stand, 8, 10, r) - .1, 'bent');
}
{   // The neck bends the waist: arms and head turn with it, legs stay.
    const bent = moveBody(stand, 1, by(stand, 1, .2, .05, r), r);
    lengthsKept(stand, bent, r, [...ARMS_AND_LEGS, [1, 2], [1, 5], [1, 0]]);
    for (const i of [8, 9, 10, 11, 12, 13]) assert.deepEqual(bent[i], stand[i]);
    assert.ok(bent[0][0] > stand[0][0] + .1);
}
{   // The head is one piece and stops where a neck does, from its nose or an ear.
    for (const joint of [0, 17]) {
        const face = [[1, 0], [0, 14], [0, 15], [14, 16], [15, 17], [16, 17]];
        const over = moveBody(stand, joint, by(stand, 1, .4, .2, r), r);
        lengthsKept(stand, over, r, face);
        const tilt = Math.atan2((over[0][0] - over[1][0]) * r, over[1][1] - over[0][1]) * 180 / Math.PI;
        assert.ok(tilt > 40 && tilt < 50, `${tilt} degrees`);
    }
}
{   // A shoulder towards the neck turns the body: both narrow, and widen again; up and down they tilt a little.
    const turned = moveBody(stand, 2, [stand[2][0] + .06, stand[2][1]], r);
    for (const s of [2, 5]) assert.ok(span(turned, 1, s, r) < span(stand, 1, s, r) * .5);
    lengthsKept(stand, turned, r);
    const back = moveBody(turned, 2, [0, turned[2][1]], r);
    near(span(back, 1, 2, r), span(stand, 1, 2, r), .03, 'as wide as a body');
    const shrug = moveBody(stand, 2, by(stand, 2, 0, -.5, r), r);
    assert.ok(shrug[2][1] > stand[0][1], 'below the face');
}
{   // An elbow goes round its shoulder; a foreshortened arm may be pulled out as long as the other one, no longer.
    const raised = moveBody(stand, 3, by(stand, 3, -.3, -.2, r), r);
    near(span(raised, 2, 3, r), span(stand, 5, 6, r), 1e-6, 'the upper arm');
    lengthsKept(stand, raised, r, [[3, 4], [5, 6], [6, 7]]);
    const short = movePoint(stand, 4, stand[3].map((n, k) => n + (stand[4][k] - n) * .3));
    near(span(short, 3, 4, r), span(stand, 3, 4, r) * .3, 1e-6);
    assert.deepEqual(short.filter((p, i) => i !== 4), stand.filter((p, i) => i !== 4), 'a point pulled freely moves alone');
    const out = moveBody(short, 4, [0, .3], r);
    near(span(out, 3, 4, r), span(stand, 6, 7, r), 1e-6, 'the forearm');
    near(span(moveBody(short, 4, by(short, 4, .01, 0, r), r), 3, 4, r), span(short, 3, 4, r), 1e-6, 'within reach it stays');
}
{   // A knee folded up on the chest with the foot out to the side: it comes down when pulled, the foot staying about where it is.
    const joints = { 0: [330, 314], 1: [334, 367], 2: [290, 379], 5: [380, 372], 8: [323, 572], 9: [224, 671], 10: [271, 846], 11: [380, 572], 12: [389, 433], 13: [537, 351] };
    const wide = 729 / 1065, folded = Array.from({ length: 18 }, (_, i) => joints[i] ? [joints[i][0] / 729, joints[i][1] / 1065] : null);
    const at = (x, y) => [x / 729, y / 1065], down = moveBody(folded, 12, at(505, 508), wide);
    lengthsKept(folded, down, wide, [[8, 9], [9, 10], [12, 13]]);
    near(down[12][1] * 1065, 508, 2, 'the knee');
    assert.ok(Math.hypot((down[13][0] - folded[13][0]) * 729, (down[13][1] - folded[13][1]) * 1065) < 15, 'the foot stays');
    // Pulled by the foot, up high, the knee leaves the chest; below the hips it stays on its side of the leg.
    const high = moveBody(folded, 13, at(600, 450), wide), low = moveBody(folded, 13, at(540, 800), wide);
    lengthsKept(folded, high, wide, [[11, 12], [12, 13]]);
    near(high[13][0] * 729, 600, 1e-6, 'the foot');
    assert.ok(high[12][1] * 1065 > 540, 'out of the way of the body');
    near(low[13][1] * 1065, 800, 1e-6, 'the foot');
    assert.ok(low[12][0] * 729 > 480 && low[12][1] * 1065 > 572, 'the knee is below the hip');
    // An elbow pulled out: the hand as near to where it was as the forearm lets it.
    const elbow = moveBody(stand, 3, by(stand, 3, -.08, -.04, r), r);
    lengthsKept(stand, elbow, r, [[3, 4], [5, 6], [6, 7]]);
    near(span([elbow[4], stand[4]], 0, 1, r), Math.abs(span([elbow[3], stand[4]], 0, 1, r) - span(stand, 3, 4, r)), 1e-6, 'the hand');
}
{   // A foot in the air goes along with the body, a half figure moves as one.
    const [leap, wide] = figure('jump'), low = moveBody(leap, 8, by(leap, 8, 0, .05, wide), wide);
    const [air, ground] = leap[10][1] < leap[13][1] ? [10, 13] : [13, 10];
    near(low[ground][1], leap[ground][1], 1e-6);
    near(low[air][1], leap[air][1] + .05, 1e-6);
    const half = stand.map((p, i) => i > 7 && i < 14 ? null : p);
    const moved = moveBody(half, 1, by(half, 1, .05, .05, r), r);
    half.forEach((p, i) => p && near(moved[i][1] - p[1], .05, 1e-6));
}
{   // Pulled out of shape, then set right: every bone as long as it was opened, the pose as it is, in the frame.
    const all = [[1, 2], [1, 5], ...ARMS_AND_LEGS, [1, 0], [1, 8], [1, 11]];
    let wild = movePoint(stand, 3, [.02, .1]);
    wild = movePoint(wild, 10, [.1, 1]);
    wild = movePoint(wild, 6, stand[5].map(n => n + .01));
    const { person, changed } = evenOut(wild, r, stand);
    assert.ok(changed >= 5, String(changed));
    for (const [a, b] of all) near(span(person, a, b, r), span(stand, a, b, r), span(stand, a, b, r) * .04 + 1e-6, `bone ${a}-${b}`);
    assert.ok(person.every(p => p.every(n => n >= 0 && n <= 1)));
    const way = (p, a, b) => Math.atan2(p[b][1] - p[a][1], (p[b][0] - p[a][0]) * r);
    near(way(person, 2, 3), way(wild, 2, 3), 1e-6, 'the upper arm still points there');
    assert.equal(evenOut(person, r, stand).changed, 0, 'once is enough');
    // Opened that way already: what is too long comes back to the other side's length.
    const alone = evenOut(movePoint(stand, 3, [.02, .75]), r);
    near(span(alone.person, 2, 3, r), span(stand, 5, 6, r), 1e-6);
    // A person made smaller keeps the size; a turned body stays turned.
    const small = stand.map(p => [.3 + p[0] * .5, .2 + p[1] * .5]);
    assert.equal(evenOut(small, r, stand).changed, 0);
    assert.equal(evenOut(moveBody(stand, 2, [stand[2][0] + .06, stand[2][1]], r), r, stand).changed, 0);
}
console.log('pose body: ok');

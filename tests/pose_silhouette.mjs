/** The grey figure around a skeleton (web/modules/pose_silhouette.js): on every built-in pose, whole and in the frame's scale. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bodyShapes } from '../web/modules/pose_silhouette.js';

const presets = JSON.parse(readFileSync(new URL('../api/data/pose_presets.json', import.meta.url), 'utf8'));
const placed = (person, w = 832, h = 1216) => person.map(point => point && [point[0] * w, point[1] * h]);
const numbers = d => (d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) || []).map(Number);

for (const pose of presets) for (const person of pose.people) {
    const shapes = bodyShapes(placed(person), []);
    assert.ok(shapes.length >= 5, `${pose.id}: a head, a trunk and limbs`);
    for (const { part, d } of shapes) {
        assert.ok(part && /^M/.test(d), `${pose.id} ${part}: ${d}`);
        assert.ok(numbers(d).every(Number.isFinite), `${pose.id} ${part}: ${d}`);
    }
    // Twice the size is the same figure, twice the size.
    const twice = bodyShapes(placed(person, 1664, 2432), []);
    assert.deepEqual(twice.map(shape => shape.part), shapes.map(shape => shape.part));
}

// A hidden joint takes its limb with it; nothing but a nose makes no body, and no one makes nothing.
const [stand] = presets.find(item => item.id === 'relaxed').people;
const whole = bodyShapes(placed(stand), []), noHand = bodyShapes(placed(stand), [4]);
const ink = shapes => shapes.reduce((sum, { d }) => sum + numbers(d).length, 0);
assert.ok(ink(noHand) < ink(whole), 'the forearm goes with its wrist');
assert.ok(bodyShapes(stand.map((point, at) => at === 0 ? [400, 200] : null), []).length <= 1);
assert.deepEqual(bodyShapes(stand.map(() => null), []), []);
console.log('pose silhouette ok');

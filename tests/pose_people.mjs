/** People of one pose as whole figures (web/modules/pose_people.js), and the picture behind a pose (control_photos.js). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addPerson, bounds, corners, dragPerson, movePerson, personAt, removePerson, scalePerson } from '../web/modules/pose_people.js';
import { frame, ratio } from '../web/modules/pose_geometry.js';
import { photoOf, rememberPhoto, sharePhoto } from '../web/modules/control_photos.js';

const presets = JSON.parse(readFileSync(new URL('../api/data/pose_presets.json', import.meta.url), 'utf8'));
const open = id => {
    const pose = structuredClone(presets.find(item => item.id === id));
    return { ...pose, hidden: pose.people.map(() => []), view: { width: 1216, height: 832, scale: 1, flip: false, offset_x: 0, offset_y: 0 } };
};
const near = (a, b, by = 1e-3) => assert.ok(Math.abs(a - b) <= by, a + ' is not ' + b);
const inFrame = pose => pose.people.flat().filter(Boolean).every(point => point.every(n => n >= 0 && n <= 1));

// Up to eight, each where there is room, as tall as the one beside it and on the same ground.
for (const id of ['wave', 'companions', 'crouch']) {
    const pose = open(id), before = pose.people.length, first = JSON.stringify(pose.people);
    const index = addPerson(pose, 0);
    assert.equal(index, before);
    assert.equal(JSON.stringify(pose.people.slice(0, before)), first, 'the others stay');
    near(bounds(pose.people[index])[3], bounds(pose.people[0])[3]);
    const middle = person => { const [l, , r] = bounds(person); return (l + r) / 2; };
    assert.ok(Math.min(...pose.people.slice(0, before).map(p => Math.abs(middle(p) - middle(pose.people[index])))) > .12, id);
    while (pose.people.length < 8) addPerson(pose, 0);
    assert.equal(addPerson(pose, 3), 3, 'a ninth is not added');
    assert.deepEqual([pose.people.length, pose.hidden.length, inFrame(pose)], [8, 8, true]);
}

const pose = open('companions');
pose.hidden[1] = [4];
const kept = pose.people[1];
removePerson(pose, 0);
assert.deepEqual([pose.people, pose.hidden], [[kept], [[4]]]);
removePerson(pose, 0);
assert.equal(pose.people.length, 1, 'one person always stays');

// Moving keeps the shape and stops at the edge; scaling keeps proportions about the opposite corner.
const size = person => { const [l, t, r, b] = bounds(person); return [r - l, b - t]; };
const [figure] = open('companions').people;
const moved = movePerson(figure, 5, -5);
near(bounds(moved)[2], 1);
near(bounds(moved)[1], 0);
size(moved).forEach((n, k) => near(n, size(figure)[k]));
const anchor = corners(bounds(figure))[0];
const half = scalePerson(figure, .5, anchor);
size(half).forEach((n, k) => near(n, size(figure)[k] / 2));
near(bounds(half)[0], anchor[0]);
assert.ok(bounds(scalePerson(figure, 99, anchor)).every(n => n >= 0 && n <= 1));
assert.ok(size(scalePerson(figure, 0, anchor))[1] >= .079, 'never to nothing');
const gap = scalePerson([...figure.slice(0, 17), null], .5, anchor);
assert.equal(gap[17], null);

// Drags: inside moves by the pointer, a corner follows it.
const two = open('companions');
const [l, t, r, b] = bounds(two.people[1]);
near(bounds(dragPerson(two, { person: 1 }, [.6, .5], [.65, .45]))[0], l + .05);
const pulled = bounds(dragPerson(two, { person: 1, corner: 0 }, [l, t], [l + (r - l) * .25, t + (b - t) * .25]));
near(pulled[0], l + (r - l) * .25);
near(pulled[3], b);
assert.equal(dragPerson(two, { person: 1, corner: 2 }, [l, t], [r, b]), two.people[1], 'grabbed at its own anchor');

// What a press takes: the chosen one's corner, then the nearest joint's person, then the box it is in.
const at = spot => [spot, point => Math.hypot((point[0] - spot[0]) * 900, (point[1] - spot[1]) * 600)];
assert.deepEqual(personAt(two, 1, ...at([r, b])), { person: 1, corner: 2 });
assert.deepEqual(personAt(two, 0, ...at(two.people[1][1])), { person: 1 });
assert.deepEqual(personAt(two, 0, ...at([.65, .37])), { person: 1 });
assert.equal(personAt(two, 0, ...at([.02, .02])), null);

// Mirrored, a drag to the right on screen is to the left in the pose.
const flipped = { ...two, view: { ...two.view, flip: true } };
const [x1] = frame(flipped).unproject([400, 300]), [x2] = frame(flipped).unproject([500, 300]);
assert.ok(x2 < x1 && ratio(flipped) === 1.5);

// The picture behind a pose: in memory, handed to a copy, its own address let go with the last one using it.
const gone = [];
URL.revokeObjectURL = url => gone.push(url);
rememberPhoto('a', 'blob:1', { still: true });
sharePhoto('a', 'b');
assert.deepEqual(photoOf('b'), { url: 'blob:1', still: true });
rememberPhoto('a', '/view?x');
assert.deepEqual([photoOf('a'), gone], [{ url: '/view?x', still: false }, []]);
rememberPhoto('b', '/view?y');
assert.deepEqual(gone, ['blob:1']);
for (let i = 0; i < 30; i++) rememberPhoto('n' + i, '/view?' + i);
assert.deepEqual([photoOf('a'), photoOf('n29')?.url], [null, '/view?29']);
console.log('pose people and photos: ok');

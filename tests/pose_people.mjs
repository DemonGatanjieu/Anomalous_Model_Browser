/** People of one pose as whole figures (web/modules/pose_people.js), and the picture behind a pose (control_photos.js). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addPerson, bounds, corners, inPicture, movePerson, personAt, pulled, reframed, removePerson, scalePerson } from '../web/modules/pose_people.js';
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

// Made smaller, a figure may still reach all over its picture. Within its own frame nothing else changes; past it the picture is the
// frame, and everybody looks as they did.
for (const flip of [false, true]) {
    const pose = open('companions'), small = { ...pose, view: { ...pose.view, scale: .6, flip, offset_x: .1 } };
    const shown = p => p.people.map(person => person.map(q => q && frame(p).project(q)));
    const pull = to => inPicture(small, p => { p.people[0] = p.people[0].map((q, i) => i === 4 ? frame(p).unproject(to) : q); });
    const before = JSON.stringify(small), [x, y] = shown(small)[0][4], little = pull([x + 3, y - 3]), far = pull([1200, 20]);
    assert.equal(JSON.stringify(small), before, 'a copy');
    assert.deepEqual([little.view, little.ratio, little.people[1]], [small.view, small.ratio, small.people[1]]);
    assert.deepEqual([far.view.scale, far.view.offset_x, far.view.flip, inFrame(far)], [1, 0, flip, true]);
    for (const [next, to] of [[little, [x + 3, y - 3]], [far, [1200, 20]]]) shown(next).forEach((person, n) => person.forEach((q, i) =>
        q && q.forEach((v, k) => near(v, n === 0 && i === 4 ? to[k] : shown(small)[n][i][k], 1e-6))));
    // Larger than the picture, or somebody outside it: the frame stays.
    const large = { ...pose, view: { ...pose.view, scale: 1.4 } };
    assert.deepEqual(inPicture(large, () => {}), large);
}

// The same people in a picture of another shape: as they stood, no wider or thinner, whole.
for (const [width, height] of [[1216, 832], [512, 1536], [832, 1216]]) {
    const wave = { ...structuredClone(presets.find(item => item.id === 'wave')), view: {} }, next = reframed(wave, width, height);
    const shape = (person, by) => { const [l, t, r, b] = bounds(person); return (r - l) * by / (b - t); };
    near(shape(next.people[0], width / height), shape(wave.people[0], ratio(wave)), .01);
    assert.ok(inFrame(next));
    assert.deepEqual([next.ratio, next.view.width, next.view.height], [width / height, width, height]);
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

// A corner follows the pointer, the opposite one staying.
const two = open('companions');
const [l, t, r, b] = bounds(two.people[1]);
const factor = pulled([r, b], [l, t], [l + (r - l) * .25, t + (b - t) * .25], ratio(two));
near(factor, .75);
const smaller = bounds(scalePerson(two.people[1], factor, [r, b]));
near(smaller[0], l + (r - l) * .25);
near(smaller[3], b);
assert.equal(pulled([l, t], [l, t], [r, b], 1), 1, 'grabbed at its own anchor');

// Whose a press is: the nearest joint's, then the box it is in.
const at = spot => [spot, point => Math.hypot((point[0] - spot[0]) * 900, (point[1] - spot[1]) * 600)];
assert.equal(personAt(two, 0, ...at(two.people[1][1])), 1);
assert.equal(personAt(two, 0, ...at([.65, .37])), 1);
assert.equal(personAt(two, 1, ...at([.02, .02])), null);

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

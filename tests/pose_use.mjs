import assert from 'node:assert/strict';
import { besideWorkflow, poseToSwap, posesInUse, usePlan } from '../web/modules/pose_use.js';

const picture = n => `amb_pose_${String(n).repeat(32)}.png`;
const load = (id, image, { fed = false, feeds = true, mode = 0 } = {}) => ({
    id, type: 'LoadImage', mode, pos: [id * 100, 50], size: [300, 400],
    widgets: [{ name: 'image', value: image }],
    inputs: fed ? [{ name: 'image', link: 9 }] : [],
    outputs: [{ name: 'IMAGE', links: feeds ? [1] : [] }],
});
const g = { _nodes: [load(1, picture(1)), load(2, picture(2) + ' [input]'), load(3, 'photo.png'),
    load(4, picture(4), { feeds: false }), load(5, picture(5), { fed: true }), load(6, picture(6), { mode: 4 })] };
assert.deepEqual(posesInUse(g).map(n => n.id), [2, 1]);
assert.equal(poseToSwap(g).node.id, 2);
assert.equal(poseToSwap(g).count, 2);
assert.equal(poseToSwap(g, new Set(['1'])).node.id, 1);
assert.equal(poseToSwap(g, new Set(['1'])).picked, true);
assert.equal(poseToSwap(g, new Set(['3'])).node.id, 2);
assert.equal(poseToSwap(g).picture, picture(2));
assert.equal(poseToSwap({ _nodes: [load(3, 'photo.png')] }), null);

const xl = { key: 'a', family: 'SDXL' };
const control = (mode, choice = xl, family = 'SDXL') => ({ mode, choice, family });
const swap = poseToSwap(g);
assert.equal(usePlan({ swap, target: {}, control: control('module') }), 'swap');
assert.equal(usePlan({ swap: null, target: {}, control: control('loading') }), 'loading');
assert.equal(usePlan({ swap: null, target: {}, control: control('module') }), 'wire');
assert.equal(usePlan({ swap: null, target: { problem: 'several' }, control: control('module') }), 'module');
assert.equal(usePlan({ swap: null, target: {}, control: control('module'), wireProblem: 'blocked' }), 'module');
assert.equal(usePlan({ swap: null, target: {}, control: control('module', xl, 'SD 1.5') }), 'module');
assert.equal(usePlan({ swap: null, target: {}, control: control('image', null) }), 'image');
assert.equal(usePlan({ swap: null, target: {}, control: control('missing', null) }), 'image');

assert.deepEqual(besideWorkflow({ _nodes: [] }), [80, 80]);
assert.deepEqual(besideWorkflow(g), [600 + 300 + 80, 50]);
console.log('Pose use plan: pictures in use, swap target, wire, beside and image passed.');

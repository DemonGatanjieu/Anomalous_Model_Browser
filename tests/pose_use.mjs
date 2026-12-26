import assert from 'node:assert/strict';
import { besideWorkflow, posePlacedIn, poseToSwap, posesInUse, swapAt, usePlan } from '../web/modules/pose_use.js';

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

// A skeleton taken back from one node goes into that one, wired or not, as long as it still holds one.
const holds = nodes => ({ _nodes: nodes, getNodeById: id => nodes.find(node => node.id === id) || null });
const loose = load(7, picture(7), { feeds: false }), linked = load(8, picture(8), { fed: true }), photo = load(9, 'photo.png');
const canvas = holds([loose, linked, photo]);
assert.deepEqual([loose, linked, photo].map(posePlacedIn), [true, false, false]);
assert.equal(swapAt(canvas, loose).node, loose);
assert.equal(swapAt(canvas, loose).picture, picture(7));
assert.equal(swapAt(canvas, linked), null);
assert.equal(swapAt(canvas, photo), null);
assert.equal(swapAt(holds([]), loose), null, 'deleted since');
assert.equal(swapAt(holds([load(7, picture(7))]), loose), null, 'another canvas');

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

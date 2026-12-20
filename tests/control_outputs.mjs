import assert from 'node:assert/strict';
import { isPicture, loadedPicture, readerKind, readyResult, sourceOf } from '../web/modules/control_outputs.js';

/** A little graph: `wires` are [from, slot's type, to]. */
function graph(nodes, wires) {
    const g = { id: 'sub', links: new Map(), getNodeById: id => nodes.find(node => node.id === id) };
    for (const node of nodes) Object.assign(node, { graph: g, inputs: [], outputs: node.outputs || [{ type: 'IMAGE', links: [] }] });
    wires.forEach(([from, to], i) => {
        g.links.set(i, { origin_id: from, target_id: to });
        g.getNodeById(from).outputs[0].links.push(i);
        g.getNodeById(to).inputs.push({ name: 'image', type: 'IMAGE', link: i });
    });
    return nodes;
}
const load = value => ({ id: 1, type: 'LoadImage', widgets: [{ name: 'image', value }] });

for (const type of ['DWPreprocessor', 'OpenposePreprocessor']) assert.equal(readerKind({ type }), 'pose');
const image = { outputs: [{ type: 'IMAGE' }] };
for (const type of ['DepthAnythingV2Preprocessor', 'MiDaS-DepthMapPreprocessor', 'Zoe-DepthMapPreprocessor', 'Metric3D-DepthMapPreprocessor', 'MarigoldDepthEstimation'])
    assert.equal(readerKind({ type, ...image }), 'depth', type);
for (const type of ['ControlNetLoader', 'LoadImage', 'KSampler', 'DownloadAndLoadDepthAnythingV2Model', 'CannyEdgePreprocessor', ''])
    assert.equal(readerKind({ type, ...image }), null, type);

// A skeleton comes from the node's own report; its preview is a picture to fall back on.
let [photo, pose, view] = graph([load('cat.png [output]'), { id: 2, type: 'DWPreprocessor' }, { id: 3, type: 'PreviewImage' }], [[1, 2], [2, 3]]);
assert.equal(readyResult(pose, {}), null, 'not run yet');
assert.deepEqual(readyResult(pose, { 2: { openpose_json: ['{"people":[]}'] }, 3: { images: [{ filename: 'a.png', subfolder: 's', type: 'temp' }] } }),
    { kind: 'pose', openpose_json: '{"people":[]}', image: { type: 'temp', image: 's/a.png' }, source: { type: 'output', image: 'cat.png' } });
assert.deepEqual(sourceOf(view), { type: 'output', image: 'cat.png' });
// Inside a subgraph the result sits under the subgraph's id.
assert.equal(readyResult(pose, { 'sub:2': { openpose_json: ['x'] } }).openpose_json, 'x');

// A depth node reports nothing itself: the picture is its preview's, and a muted preview holds none.
let depth;
[photo, depth, view] = graph([load('cat.jpg'), { id: 2, type: 'DepthAnythingV2Preprocessor' }, { id: 3, type: 'PreviewImage' }], [[1, 2], [2, 3]]);
const ran = { 3: { images: [{ filename: 'd.png', subfolder: '', type: 'temp' }] } };
assert.deepEqual(readyResult(depth, ran), { kind: 'depth', image: { type: 'temp', image: 'd.png' }, source: { type: 'input', image: 'cat.jpg' } });
view.mode = 2;
assert.equal(readyResult(depth, ran), null);
assert.equal(readyResult(view, ran), null);

assert.deepEqual(loadedPicture(load('a\\b.webp [temp]')), { type: 'temp', image: 'a/b.webp' });
assert.equal(loadedPicture(load('clip.mp4')), null);
assert.equal(loadedPicture({ ...load('a.png'), inputs: [{ name: 'image', link: 4 }] }), null);
assert.equal(isPicture('A.JPEG') && !isPicture('a.gif'), true);
console.log('Control outputs: pose reports, depth previews, subgraphs and source pictures passed.');

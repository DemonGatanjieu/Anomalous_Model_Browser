// The size a pose follows on the canvas (pose_wiring.js poseCanvasSize, canvas_roles.js latentSource): read
// past reroutes, wired numbers, size lists, upscales and second passes; the pass a pose in use steers; and
// nothing when the canvas does not say one size.
import assert from 'node:assert/strict';
import { latentSize, latentSource } from '../web/modules/canvas_roles.js';
import { poseCanvasSize } from '../web/modules/pose_wiring.js';

class Graph {
    constructor() { this._nodes = []; this.links = {}; this.serial = 0; }
    getNodeById(id) { return this._nodes.find(n => String(n.id) === String(id)); }
    getLink(id) { return this.links[id]; }
    node(type, inputs = [], outputs = [], widgets = {}) {
        const n = { id: this._nodes.length + 1, type, mode: 0,
            inputs: inputs.map(([name, kind]) => ({ name, type: kind, link: null })),
            outputs: outputs.map(([name, kind]) => ({ name, type: kind, links: [] })),
            widgets: Object.entries(widgets).map(([name, value]) => ({ name, value })) };
        this._nodes.push(n);
        return n;
    }
    wire(from, slot, to, input) {
        const id = ++this.serial, target = to.inputs.findIndex(item => item.name === input);
        this.links[id] = { id, origin_id: from.id, origin_slot: slot, target_id: to.id, target_slot: target };
        from.outputs[slot].links.push(id);
        to.inputs[target].link = id;
    }
}

const LATENT = [['LATENT', 'LATENT']];
const sampler = g => g.node('KSampler', [['model', 'MODEL'], ['positive', 'CONDITIONING'], ['negative', 'CONDITIONING'],
    ['latent_image', 'LATENT']], LATENT, { seed: 1, steps: 20, cfg: 7 });
const empty = (g, width, height) => g.node('EmptyLatentImage', [], LATENT, { width, height, batch_size: 1 });
const upscaleBy = (g, scale_by) => g.node('LatentUpscaleBy', [['samples', 'LATENT']], LATENT, { upscale_method: 'nearest-exact', scale_by });

/** An empty picture → first pass → upscale by 1.5 → second pass. */
function twoPasses() {
    const g = new Graph();
    const start = empty(g, 832, 1216), first = sampler(g), up = upscaleBy(g, 1.5), second = sampler(g);
    g.wire(start, 0, first, 'latent_image');
    g.wire(first, 0, up, 'samples');
    g.wire(up, 0, second, 'latent_image');
    return { g, start, first, up, second };
}

// One sampler: its empty picture's size.
{
    const g = new Graph();
    const s = sampler(g);
    g.wire(empty(g, 1024, 1536), 0, s, 'latent_image');
    assert.deepEqual(latentSource(g, s), { width: 1024, height: 1536, passes: 0 });
    assert.deepEqual(poseCanvasSize(g), { width: 1024, height: 1536 });
    assert.deepEqual(poseCanvasSize(null), {});
}

// Past a reroute, with width and height wired from number nodes, and from a size list.
{
    const g = new Graph();
    const s = sampler(g), start = empty(g, 512, 512), dot = g.node('Reroute', [['', '*']], [['', '*']]);
    start.inputs.push({ name: 'width', type: 'INT', link: null, widget: { name: 'width' } },
        { name: 'height', type: 'INT', link: null, widget: { name: 'height' } });
    const wide = g.node('PrimitiveNode', [], [['INT', 'INT']], { value: 1216, control_after_generate: 'fixed' });
    const tall = g.node('PrimitiveInt', [], [['INT', 'INT']], { value: 832 });
    g.wire(wide, 0, start, 'width');
    g.wire(tall, 0, start, 'height');
    g.wire(start, 0, dot, '');
    g.wire(dot, 0, s, 'latent_image');
    assert.deepEqual(poseCanvasSize(g), { width: 1216, height: 832 }, 'the wired numbers, not the boxes under them');
    const h = new Graph(), t = sampler(h);
    h.wire(h.node('SDXLEmptyLatentSizePicker', [], LATENT, { resolution: '896x1152 (0.78)', batch_size: 1 }), 0, t, 'latent_image');
    assert.deepEqual(poseCanvasSize(h), { width: 896, height: 1152 });
}

// Two passes: the first pass decides the picture; the second works on it, scaled.
{
    const { g, first, up, second } = twoPasses();
    assert.deepEqual(latentSource(g, second), { width: 1248, height: 1824, passes: 1 });
    assert.deepEqual(latentSize(g, second), { width: 1248, height: 1824 });
    assert.deepEqual(poseCanvasSize(g), { width: 832, height: 1216 });
    up.mode = 4; // bypassed: the latent passes unscaled
    assert.deepEqual(latentSource(g, second), { width: 832, height: 1216, passes: 1 });
    up.mode = 2; // muted: nothing reaches the second pass
    assert.deepEqual(latentSource(g, second), {});
    assert.deepEqual(latentSource(g, first), { width: 832, height: 1216, passes: 0 });
}

// An upscale to a size sets it; one with a single side set says nothing.
{
    const g = new Graph();
    const start = empty(g, 832, 1216), first = sampler(g), second = sampler(g);
    const up = g.node('LatentUpscale', [['samples', 'LATENT']], LATENT, { upscale_method: 'nearest-exact', width: 1024, height: 1536, crop: 'disabled' });
    g.wire(start, 0, first, 'latent_image');
    g.wire(first, 0, up, 'samples');
    g.wire(up, 0, second, 'latent_image');
    assert.deepEqual(latentSource(g, second), { width: 1024, height: 1536, passes: 0 });
    up.widgets.find(w => w.name === 'height').value = 0;
    assert.deepEqual(latentSource(g, second), {});
    assert.deepEqual(poseCanvasSize(g), { width: 832, height: 1216 }, 'the pass that can be read');
}

// The pose in use: the size of the pass it steers.
{
    const { g, first, second } = twoPasses();
    const image = g.node('LoadImage', [], [['IMAGE', 'IMAGE'], ['MASK', 'MASK']], { image: 'amb_pose_x.png' });
    const apply = g.node('ControlNetApplyAdvanced', [['positive', 'CONDITIONING'], ['negative', 'CONDITIONING'], ['image', 'IMAGE']],
        [['positive', 'CONDITIONING'], ['negative', 'CONDITIONING']]);
    g.wire(image, 0, apply, 'image');
    g.wire(apply, 0, second, 'positive');
    g.wire(apply, 1, second, 'negative');
    assert.deepEqual(poseCanvasSize(g, image), { width: 1248, height: 1824 }, 'a second-pass control');
    g.wire(apply, 0, first, 'positive');
    assert.deepEqual(poseCanvasSize(g, image), { width: 832, height: 1216 }, 'steering both: the first pass');
    const loose = g.node('LoadImage', [], [['IMAGE', 'IMAGE'], ['MASK', 'MASK']], { image: 'amb_pose_y.png' });
    assert.deepEqual(poseCanvasSize(g, loose), { width: 832, height: 1216 }, 'a picture feeding nothing: the canvas');
}

// Two separate first passes of different sizes: no one size to follow.
{
    const { g } = twoPasses();
    const other = sampler(g);
    g.wire(empty(g, 1024, 1024), 0, other, 'latent_image');
    assert.deepEqual(poseCanvasSize(g), {});
    other.mode = 4;
    assert.deepEqual(poseCanvasSize(g), { width: 832, height: 1216 }, 'a bypassed sampler is no pass');
}

console.log('pose_canvas_size: ok');

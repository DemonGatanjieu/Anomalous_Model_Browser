// The current-node panel's picture size and video length (ui_node_size.js, canvas_size.js, video_length.js):
// width and height turned round and set to a common shape on an image and a video size node, each value on its
// box's step (counted from its minimum, ComfyUI's step2 and legacy ×10 step read as its front end reads them) and
// within its range; one Ctrl+Z step per choice and Undo; a video's frames in seconds at the frame rate found
// downstream, said plainly when none is found, its common lengths on the 4n + 1 step and a way back onto that step;
// in a workflow's details only that video's frames in seconds; and nothing at all on a node with neither (a sampler) or with a wired size, nor video words on a picture.
// The real modules and texts are loaded; only the page and the canvas are stand-ins.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls } from './fake_page/dom.mjs';

installPage({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
const { translate: t } = await import('../web/modules/locales.js');
const { RATIOS, inRatio, limitsOf, snap, sizeOf, stepOf, turned } = await import('../web/modules/canvas_size.js');
const { framesFor, framesIn, lengthText, offStep, videoAround } = await import('../web/modules/video_length.js');
const { videoTag } = await import('../web/modules/workflow_summary.js');
const { renderNodeSize } = await import('../web/modules/ui_node_size.js');

const num = (name, value, options) => ({ name, value, type: 'number', options });
const IMAGE_SIDE = { min: 16, max: 16384, step: 80 }; // EmptyLatentImage: step 8 written the legacy way
const VIDEO_SIDE = { min: 32, max: 16384, step2: 32 }; // Wan22ImageToVideoLatent
const LENGTH = { min: 1, max: 16384, step2: 4 };

/** A canvas of `nodes` ({ id, type, widgets, inputs, outputs }) joined by `links` [id, from, to]. */
function canvas(nodes, links = []) {
    const byId = new Map(nodes.map(node => [node.id, node]));
    const linkMap = new Map(links.map(([id, from, to]) => [id, { id, origin_id: from, target_id: to, origin_slot: 0, target_slot: 0 }]));
    for (const [id, from, to] of links) {
        const source = byId.get(from);
        source.outputs = source.outputs || [{ links: [] }];
        source.outputs[0].links.push(id);
        const target = byId.get(to);
        target.inputs = [...(target.inputs || []), { name: `in${id}`, link: id }];
    }
    const steps = [];
    const graph = { getNodeById: id => byId.get(id) || null, getLink: id => linkMap.get(id), links: linkMap,
        beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
    for (const node of nodes) {
        node.graph = graph;
        node.widgets_values = node.widgets.map(widget => widget.value);
    }
    const tracker = { captureCanvasState: () => steps.push(nodes.map(node => node.widgets.map(widget => widget.value))) };
    const app = { graph, canvas: { setDirty() {} }, extensionManager: { workflow: { activeWorkflow: { changeTracker: tracker } } } };
    return { app, graph, steps };
}

const values = node => node.widgets.map(widget => widget.value);
const onStep = (value, widget) => assert.equal(snap(value, widget), value, `${value} on ${widget.name}'s step`);
function panel(app, node, signal) {
    const host = document.createElement('div');
    host.id = 'anomalous-assistant-node-content';
    document.body.appendChild(host);
    renderNodeSize(app, node, host, signal);
    return host;
}
const click = button => fire(button, 'click');

// Steps as the front end reads them, values snapped from the minimum and kept within the range.
{
    assert.equal(stepOf({ options: { step: 80 } }), 8);
    assert.equal(stepOf({ options: { step2: 32, step: 320 } }), 32);
    assert.equal(stepOf({ options: { step: 4 } }), 4);
    assert.equal(stepOf({ options: {} }), 1);
    const length = num('length', 49, LENGTH);
    assert.deepEqual(limitsOf(length), { min: 1, max: 16381, step: 4 });
    assert.deepEqual([48, 50, 51, 0, 99999].map(value => snap(value, length)), [49, 49, 53, 1, 16381]);
    const side = num('width', 512, IMAGE_SIDE);
    assert.deepEqual([1023, 1029, 3, 20000].map(value => snap(value, side)), [1024, 1032, 16, 16384]);
}

// Turned round on an image and a video node; a side whose range is smaller is kept within it.
{
    const image = { id: 1, type: 'EmptyLatentImage', widgets: [num('width', 832, IMAGE_SIDE), num('height', 1216, IMAGE_SIDE), num('batch_size', 1, { min: 1, max: 4096 })] };
    assert.deepEqual(turned(sizeOf(image)), { width: 1216, height: 832 });
    const video = { id: 2, type: 'Wan22ImageToVideoLatent', widgets: [num('width', 1280, VIDEO_SIDE), num('height', 704, VIDEO_SIDE), num('length', 49, LENGTH)] };
    assert.deepEqual(turned(sizeOf(video)), { width: 704, height: 1280 });
    const narrow = { id: 3, type: 'Narrow', widgets: [num('width', 512, { min: 64, max: 1024, step2: 64 }), num('height', 2000, { min: 16, max: 4096, step2: 8 })] };
    assert.deepEqual(turned(sizeOf(narrow)), { width: 1024, height: 512 });
}

// Common shapes: about as many pixels, on the training sizes when the steps allow, always valid for the boxes.
{
    const side = value => num('width', value, IMAGE_SIDE);
    const sdxl = { width: { value: 832, widget: side(832) }, height: { value: 1216, widget: side(1216) } };
    assert.deepEqual(RATIOS.map(ratio => inRatio(sdxl, ratio)).map(({ width, height }) => `${width}x${height}`),
        ['1024x1024', '896x1152', '1152x896', '768x1344', '1344x768']);
    const wanSide = value => num('width', value, VIDEO_SIDE);
    const wan = { width: { value: 832, widget: wanSide(832) }, height: { value: 480, widget: wanSide(480) } };
    for (const ratio of RATIOS) {
        const { width, height } = inRatio(wan, ratio);
        onStep(width, wan.width.widget);
        onStep(height, wan.height.widget);
    }
    assert.deepEqual(inRatio(wan, [16, 9]), { width: 832, height: 480 });
    const tight = { width: { value: 1024, widget: num('width', 1024, { min: 512, max: 1024, step2: 64 }) }, height: { value: 1024, widget: num('height', 1024, { min: 512, max: 1024, step2: 64 }) } };
    for (const ratio of RATIOS) {
        const { width, height } = inRatio(tight, ratio);
        assert.ok(width >= 512 && width <= 1024 && height >= 512 && height <= 1024, `${ratio}: ${width}x${height} in range`);
    }
}

// Frames in seconds: with a frame rate, without one (said, not guessed), a rate alone, neither (a picture).
{
    assert.equal(lengthText({ frames: 49, fps: 24 }), '约 2.0 秒（49 帧 · 24fps）');
    assert.equal(lengthText({ frames: 81, fps: 16 }), '约 5.1 秒（81 帧 · 16fps）');
    assert.equal(lengthText({ frames: 81 }), '81 帧 · 没读到帧率，不换算秒数');
    assert.equal(lengthText({ fps: 30 }), '30fps');
    assert.equal(lengthText({}), '');
    assert.equal(videoTag(null), '');
    // A workflow's details: its video's rate for that video's frames only; another node's frames stay frames.
    assert.equal(framesIn(81, { frames: 81, fps: 16 }), '约 5.1 秒（81 帧 · 16fps）');
    assert.equal(framesIn(25, { frames: 81, fps: 16 }), '25 帧 · 没读到帧率，不换算秒数');
    assert.equal(framesIn(81, null), '81 帧 · 没读到帧率，不换算秒数');
    const box = { value: 49, widget: num('length', 49, LENGTH) };
    assert.deepEqual([2, 3, 5].map(seconds => framesFor(seconds, 16, box).frames), [33, 49, 81]);
    assert.deepEqual([2, 3, 5].map(seconds => framesFor(seconds, 24, box).frames), [49, 73, 121]);
    assert.ok([2, 3, 5].every(seconds => framesFor(seconds, 24, box).frames % 4 === 1), 'every length is 4n + 1');
    assert.equal(offStep(box), null);
    assert.deepEqual(offStep({ value: 50, widget: box.widget }), [49, 53]);
    assert.deepEqual(offStep({ value: 16383, widget: box.widget }), [16381]);
}

// The frame rate a video node's frames reach, a few nodes down; none; frames found from a node with only a rate.
{
    const latent = { id: 1, type: 'Wan22ImageToVideoLatent', widgets: [num('width', 832, VIDEO_SIDE), num('height', 480, VIDEO_SIDE), num('length', 81, LENGTH)] };
    const sampler = { id: 2, type: 'KSampler', widgets: [num('steps', 20, { min: 1, max: 100 })] };
    const decode = { id: 3, type: 'VAEDecode', widgets: [] };
    const create = { id: 4, type: 'CreateVideo', title: '合成视频', widgets: [num('fps', 16, { min: 1, max: 120 })] };
    const { graph } = canvas([latent, sampler, decode, create], [[10, 1, 2], [11, 2, 3], [12, 3, 4]]);
    const video = videoAround(graph, latent);
    assert.deepEqual([video.frames, video.fps, video.rateNode], [81, 16, create]);
    assert.deepEqual([videoAround(graph, create).frames, videoAround(graph, create).fps], [81, 16]);
    assert.equal(videoAround(graph, sampler), null);
    const alone = { id: 9, type: 'Wan22ImageToVideoLatent', widgets: [num('width', 832, VIDEO_SIDE), num('height', 480, VIDEO_SIDE), num('length', 81, LENGTH)] };
    const lone = canvas([alone]).graph;
    assert.deepEqual([videoAround(lone, alone).frames, videoAround(lone, alone).fps], [81, undefined]);
}

// The panel on an image size node: swap, a shape, one Ctrl+Z step each, Undo; no video section.
{
    const node = { id: 5, type: 'EmptyLatentImage', title: 'Empty Latent Image', widgets: [num('width', 832, IMAGE_SIDE), num('height', 1216, IMAGE_SIDE), num('batch_size', 1, { min: 1, max: 4096 })] };
    const { app, steps } = canvas([node]);
    const host = panel(app, node);
    assert.equal(host.querySelectorAll('.anomalous-node-size').length, 1);
    assert.equal(host.querySelector('.anomalous-node-size.is-video'), null, 'a picture has no video section');
    assert.equal(host.querySelector('.anomalous-node-size-now').textContent, '832 × 1216');
    click(buttonNamed(host, `⇄ ${t('nodeSizeTurn')}`));
    assert.deepEqual(values(node), [1216, 832, 1]);
    assert.deepEqual(node.widgets_values, [1216, 832, 1]);
    assert.equal(steps.length, 1, 'one Ctrl+Z step');
    assert.equal(host.querySelector('.anomalous-node-size-now').textContent, '1216 × 832');
    click(buttonNamed(host, t('materialUndo')));
    assert.deepEqual(values(node), [832, 1216, 1]);
    assert.equal(steps.length, 2, 'Undo is a Ctrl+Z step too');
    assert.equal(host.querySelector('.anomalous-node-size-now').textContent, '832 × 1216');
    click(buttonNamed(host, '16:9'));
    assert.deepEqual(values(node), [1344, 768, 1]);
    assert.equal(steps.length, 3);
    assert.equal(host.querySelector('.anomalous-node-size-chip.is-active').textContent, '16:9');
    click(buttonNamed(host, '16:9'));
    assert.equal(steps.length, 3, 'the size it has already writes nothing');
    node.widgets[0].value = 1000;
    click(buttonNamed(host, t('materialUndo')));
    assert.equal(host.querySelector('.anomalous-material-application-result').textContent.includes(t('materialUndoChanged')), true, 'a value changed since is not undone over');
    assert.equal(node.widgets[0].value, 1000);
}

// A square: nothing to swap. A wired size: said, and no buttons. A sampler: nothing.
{
    const square = { id: 6, type: 'EmptySD3LatentImage', widgets: [num('width', 1024, { min: 16, max: 16384, step: 160 }), num('height', 1024, { min: 16, max: 16384, step: 160 }), num('batch_size', 1, {})] };
    let { app } = canvas([square]);
    assert.equal(buttonNamed(panel(app, square), `⇄ ${t('nodeSizeTurn')}`).disabled, true);
    const wiredNode = { id: 7, type: 'EmptyLatentImage', widgets: [num('width', 512, IMAGE_SIDE), num('height', 512, IMAGE_SIDE)], inputs: [{ name: 'width', widget: { name: 'width' }, link: 3 }] };
    ({ app } = canvas([wiredNode]));
    const host = panel(app, wiredNode);
    assert.equal(host.querySelectorAll('button').length, 0);
    assert.equal(host.querySelector('.anomalous-node-size-note').textContent, t('nodeSizeWired'));
    const sampler = { id: 8, type: 'KSampler', widgets: [num('seed', 1, {}), num('steps', 20, {}), num('cfg', 7, {})] };
    ({ app } = canvas([sampler]));
    assert.equal(panel(app, sampler).children.length, 0);
}

// The panel on a video size node: size and length, the rate's source, lengths on 4n + 1, a fix for frames off it.
{
    const latent = { id: 1, type: 'Wan22ImageToVideoLatent', widgets: [num('width', 832, VIDEO_SIDE), num('height', 480, VIDEO_SIDE), num('length', 50, LENGTH)] };
    const decode = { id: 3, type: 'VAEDecode', widgets: [] };
    const create = { id: 4, type: 'CreateVideo', title: '合成视频', widgets: [num('fps', 16, { min: 1, max: 120 })] };
    const { app, steps } = canvas([latent, decode, create], [[11, 1, 3], [12, 3, 4]]);
    const life = new AbortController();
    const host = panel(app, latent, life.signal);
    const video = host.querySelector('.anomalous-node-size.is-video');
    assert.equal(video.querySelector('.anomalous-node-size-now').textContent, '约 3.1 秒（50 帧 · 16fps）');
    assert.ok(video.textContent.includes(t('nodeVideoRateFrom', { name: '合成视频' })));
    assert.ok(video.querySelector('.is-warning').textContent.includes('每 4 帧一档'));
    click(buttonNamed(video, t('nodeVideoUse', { frames: 49 })));
    assert.equal(latent.widgets[2].value, 49);
    assert.equal(video.querySelector('.is-warning'), null);
    assert.deepEqual(video.querySelectorAll('.anomalous-node-size-chip').map(chip => chip.textContent), ['2 秒 · 33 帧', '3 秒 · 49 帧', '5 秒 · 81 帧']);
    assert.equal(video.querySelector('.anomalous-node-size-chip.is-active').textContent, '3 秒 · 49 帧');
    click(buttonNamed(video, '5 秒 · 81 帧'));
    assert.equal(latent.widgets[2].value, 81);
    assert.equal(video.querySelector('.anomalous-node-size-now').textContent, '约 5.1 秒（81 帧 · 16fps）');
    click(buttonNamed(host.querySelector('.anomalous-node-size.is-picture'), `⇄ ${t('nodeSizeTurn')}`));
    assert.deepEqual(values(latent), [480, 832, 81]);
    assert.equal(steps.length, 3);
    assert.equal(host.querySelectorAll('.anomalous-material-application-result').length, 1);
    create.widgets[0].value = 24;
    latent.widgets[2].value = 50;
    await new Promise(resolve => setTimeout(resolve, 260));
    life.abort();
    assert.ok(video.textContent.includes('24fps'));
    assert.ok(video.querySelector('.is-warning'));
    assert.ok(buttonNamed(video, '2 秒 · 49 帧'));
}

// No frame rate on the canvas: the frames said as frames, no lengths offered in seconds.
{
    const latent = { id: 1, type: 'EmptyHunyuanLatentVideo', widgets: [num('width', 848, { min: 16, max: 16384, step2: 16 }), num('height', 480, { min: 16, max: 16384, step2: 16 }), num('length', 25, LENGTH)] };
    const { app } = canvas([latent]);
    const video = panel(app, latent).querySelector('.anomalous-node-size.is-video');
    assert.equal(video.querySelector('.anomalous-node-size-now').textContent, '25 帧 · 没读到帧率，不换算秒数');
    assert.equal(video.querySelectorAll('button').length, 0);
}

assert.deepEqual(nativeCalls, []);
console.log('node_size ok');

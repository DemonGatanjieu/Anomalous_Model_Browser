// node tests/workflow_templates.mjs — graph shapes the official ComfyUI templates showed recipe_flow.js missing,
// each as a general rule (never a template by name): a reroute passing a model on is not its loader, a
// hand-written list of sigmas is its steps, a latent upsampler enlarges, a base that starts from a loaded
// picture edits it (or draws after one wired into its prompts, a control's picture aside), a video from a
// picture, a sound, a 3D model by what the saves take in, viewers and logic nodes are no finishing step;
// plain node names (node_labels.js); model values in the node list by AMB's names, on the switch.
import assert from 'node:assert/strict';

// a DOM double just big enough for the node list (ui_recipe_parameters.js) and the model names on it
const made = [];
class Element {
    constructor(tag) {
        Object.assign(this, { tagName: tag, children: [], dataset: {}, className: '', textContent: '', title: '', parentElement: null, isConnected: true });
        this.classList = { add: name => { this.className += ` ${name}`; }, remove() {}, toggle() {}, contains: name => this.className.split(' ').includes(name) };
        made.push(this);
    }
    appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
    append(...children) { children.forEach(child => (typeof child === 'object' ? this.appendChild(child) : null)); }
    prepend(child) { child.parentElement = this; this.children.unshift(child); }
    remove() {}
    setAttribute() {}
    removeAttribute(name) { if (name === 'title') this.title = ''; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get childElementCount() { return this.children.length; }
    all() { return [this, ...this.children.flatMap(child => child.all())]; }
    querySelector(selector) { return this.all().slice(1).find(item => item.className.split(' ').includes(selector.slice(1))) || null; }
}
const listeners = {};
globalThis.document = { createElement: tag => new Element(tag), createTextNode: text => ({ textContent: text }), querySelectorAll: () => made.filter(item => item.dataset.ambModelValue) };
globalThis.window = { addEventListener: (name, fn) => (listeners[name] ||= []).push(fn), removeEventListener() {}, dispatchEvent: event => (listeners[event.type] || []).forEach(fn => fn(event)) };
globalThis.localStorage = { store: {}, getItem(key) { return this.store[key] ?? null; }, setItem(key, value) { this.store[key] = value; } };
globalThis.Event = class { constructor(type) { this.type = type; } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ models: [{ subfolder: 'Anima', filename: 'base.safetensors', name: 'Anime Base', version_name: 'v3.0' }] }) });

const { readFlow } = await import('../web/modules/recipe_flow.js');
const { flowSummary, stageJob, stageTag } = await import('../web/modules/workflow_summary.js');
const { nodeLabel, nodeName, partName } = await import('../web/modules/node_labels.js');
const { promptMenus, renderRawNodesLazy } = await import('../web/modules/ui_recipe_parameters.js');
const { setShowsFileNames } = await import('../web/modules/model_names.js');

const NAMES = {
    KSampler: ['seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
    ManualSigmas: ['sigmas'], KSamplerSelect: ['sampler_name'], CFGGuider: ['cfg'], LatentUpscaleBy: ['upscale_method', 'scale_by'],
    UNETLoader: ['unet_name', 'weight_dtype'], CFGNorm: ['strength'], ControlNetApplyAdvanced: ['strength', 'start_percent', 'end_percent'],
};
const names = type => NAMES[type] || [];
function builder() {
    const nodes = [];
    const links = [];
    const node = (id, type, values = [], feeds = {}, extra = {}) => {
        const inputs = Object.entries(feeds).map(([name, from]) => {
            links.push([links.length + 1, from, 0, id, 0, extra.types?.[name] || '*']);
            return { name, link: links.length, type: extra.types?.[name] };
        });
        nodes.push({ id, type, widgets_values: values, inputs, mode: 0, ...(extra.outputs ? { outputs: extra.outputs.map(type => ({ type })) } : {}) });
    };
    return { node, graph: () => ({ nodes, links }) };
}

// 1. A reroute carrying the model is no loader; a hand-written list of sigmas ("1., …, 0") is its steps; a latent upsampler enlarges.
{
    const { node, graph } = builder();
    node(1, 'UNETLoader', ['ltx/dev.safetensors', 'default'], {}, { outputs: ['MODEL'] });
    node(2, 'Reroute', [], { '': 1 }, { outputs: ['MODEL'] });
    node(3, 'CFGNorm', [1], { model: 2 });
    node(4, 'CFGGuider', [1], { model: 3, positive: 9, negative: 9 });
    node(5, 'ManualSigmas', ['1., 0.99375, 0.725, 0.421875, 0.0']);
    node(6, 'SamplerCustomAdvanced', [], { guider: 4, sigmas: 5, latent_image: 8 });
    node(7, 'LTXVLatentUpsampler', [], { samples: 6 });
    node(8, 'EmptyLatentImage', [512, 512, 1]);
    node(9, 'CLIPTextEncode', ['a lake']);
    node(10, 'ManualSigmas', ['0.85, 0.725, 0.4219, 0.0']);
    node(11, 'SamplerCustomAdvanced', [], { guider: 4, sigmas: 10, latent_image: 7 });
    for (const read of [names, () => []]) { // with ComfyUI's widget names, and without (the list is still a list)
        const flow = readFlow(graph(), read);
        assert.deepEqual(flow.stages.map(stage => [stage.kind, stage.model, stage.steps]),
            [['base', 'ltx/dev.safetensors', 4], ['upscale', 'ltx/dev.safetensors', 3]]);
    }
}

// 2. What a base starts from: a loaded picture in its latent edits it; one wired into its prompts draws after it;
//    a control's picture changes neither; a video from a picture; a sound; a 3D model (by what the saves take in).
function base({ latent = 'empty', prompt = '', save = ['SaveImage', 'IMAGE'], decode = 'VAEDecode' } = {}) {
    const { node, graph } = builder();
    node(1, 'CheckpointLoaderSimple', ['sdxl/base.safetensors']);
    node(2, 'LoadImage', ['in.png', 'image'], {}, { outputs: ['IMAGE', 'MASK'] });
    node(3, 'VAEEncode', [], { pixels: 2 }, { types: { pixels: 'IMAGE' } });
    node(4, 'EmptyLatentImage', [512, 512, 1]);
    node(5, 'CLIPTextEncode', ['a cat'], { clip: 1 });
    node(6, 'ReferenceLatent', [], { conditioning: 5, latent: 3 });
    node(7, 'ControlNetApplyAdvanced', [0.6, 0, 1], { positive: 5, negative: 5, image: 2 });
    node(8, 'WanImageToVideo', [480, 832, 81, 1], { start_image: 2 }, { types: { start_image: 'IMAGE' } });
    node(9, 'LoadAudio', ['song.wav'], {}, { outputs: ['AUDIO'] });
    node(10, 'VAEEncodeAudio', [], { audio: 9 }, { types: { audio: 'AUDIO' } });
    const latentOf = { empty: 4, picture: 3, video: 8, audio: 10 }[latent];
    const promptOf = { '': 5, reference: 6, control: 7 }[prompt];
    node(11, 'KSampler', [1, 'fixed', 20, 5, 'euler', 'normal', latent === 'empty' ? 1 : 0.6], { model: 1, positive: promptOf, negative: 5, latent_image: latentOf });
    node(12, decode, [], { samples: 11 });
    node(13, save[0], [], { [save[1].toLowerCase()]: 12 }, { types: { [save[1].toLowerCase()]: save[1] } });
    return readFlow(graph(), names);
}
const job = flow => stageJob(flow.stages[0], flow);
assert.equal(job(base()), '出底图');
assert.equal(job(base({ latent: 'picture' })), '改图');
assert.equal(job(base({ prompt: 'reference' })), '按图生成');
assert.equal(job(base({ prompt: 'control' })), '出底图', 'a control picture does not make it an edit');
assert.deepEqual([base({ latent: 'picture' }).stages[0].input, base({ prompt: 'reference' }).stages[0].reference], ['picture', 'picture']);
const video = base({ latent: 'video', save: ['SaveVideo', 'VIDEO'] });
assert.equal(video.media, 'video');
assert.equal(job(video), '图生视频');
const sound = base({ save: ['SaveAudio', 'AUDIO'], decode: 'VAEDecodeAudio' });
assert.equal(sound.media, 'audio');
assert.equal(flowSummary(sound), '出音频（base · 20 步）。输出音频。');
assert.equal(job(base({ latent: 'audio', save: ['SaveAudio', 'AUDIO'], decode: 'VAEDecodeAudio' })), '改音频');
const model3d = base({ prompt: 'reference', save: ['SaveGLB', 'MESH'], decode: 'VAEDecodeHunyuan3D' });
assert.equal(model3d.media, '3d');
assert.equal(flowSummary(model3d), '图生 3D（base · 20 步）。输出 3D 模型。');
globalThis.anomalous_browser_lang = 'en';
assert.equal(job(base({ latent: 'picture' })), 'Edit the picture');
assert.equal(flowSummary(sound), 'Make the sound (base · 20 steps). Sound.');
delete globalThis.anomalous_browser_lang;

// 3. After the samplers: a viewer (no outputs), a switch, a batch step or a compare is no finishing step; a sharpen is,
//    by its plain name in the summary and on its box, its type kept; a node its user titled keeps the title.
{
    const { node, graph } = builder();
    node(1, 'CheckpointLoaderSimple', ['sdxl/base.safetensors']);
    node(2, 'EmptyLatentImage', [512, 512, 1]);
    node(3, 'CLIPTextEncode', ['a cat'], { clip: 1 });
    node(4, 'KSampler', [1, 'fixed', 20, 5, 'euler', 'normal', 1], { model: 1, positive: 3, negative: 3, latent_image: 2 });
    node(5, 'VAEDecode', [], { samples: 4 }, { outputs: ['IMAGE'] });
    node(6, 'ImageCompare', [], { image_a: 5 }, { outputs: [] });
    node(7, 'ComfySwitchNode', [true], { on_true: 5 }, { outputs: ['IMAGE'] });
    node(8, 'RebatchImages', [1], { images: 7 }, { outputs: ['IMAGE'] });
    node(9, 'ImageSharpen', [1, 0.5, 0.5], { image: 8 }, { outputs: ['IMAGE'] });
    node(10, 'SaveImage', ['out'], { images: 9 });
    const workflow = graph();
    const flow = readFlow(workflow, names);
    assert.deepEqual(flow.parts.filter(part => part.kind === 'post').map(part => [part.name, partName(part, flow)]), [['ImageSharpen', '画面锐化']]);
    assert.equal(flowSummary(flow), '出底图（base · 20 步）。之后 画面锐化，存 1 处。');
    workflow.nodes.find(item => item.id === 9).title = 'My sharpen';
    const titled = readFlow(workflow, names);
    assert.equal(partName(titled.parts.find(part => part.kind === 'post'), titled), 'My sharpen');
    assert.deepEqual([nodeLabel('DualCLIPLoader'), nodeLabel('MyCustomNode'), nodeName({ type: 'KSamplerSelect' }), nodeName({ type: 'X', title: 'Mine' })],
        ['两个文本编码器', '', '采样算法', 'Mine']);
    assert.equal(stageTag(flow.stages[0]), '20步');
}

// 4. The node list (a picked stage's, every node's): a common node titled by its plain name with its type pale after
//    it, a model value by AMB's name and version, its file on the "Show file names" switch; a struck-out old one too.
{
    const parent = new Element('div');
    const own = new Map([['1', { widgets_values: ['Anima\\old.safetensors', 'default'] }]]);
    renderRawNodesLazy(parent, { workflow: { nodes: [{ id: 1, type: 'UNETLoader', widgets_values: ['Anima\\base.safetensors', 'default'] }], links: [] }, params: {} }, { own });
    const all = parent.all();
    const title = all.find(item => item.className.includes('anomalous-wfd-node-title'));
    assert.equal(title.textContent, '扩散模型');
    assert.equal(title.title, 'UNETLoader');
    assert.ok(all.some(item => item.tagName === 'small' && item.textContent === 'UNETLoader'), 'the type stays, pale after the plain name');
    const value = all.find(item => item.dataset.ambModelValue === 'Anima\\base.safetensors');
    assert.ok(value, 'the model value is named by model_names.js');
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(value.textContent, 'Anime Base · v3.0');
    assert.equal(value.title, 'Anima\\base.safetensors');
    const struck = all.find(item => item.tagName === 's');
    assert.equal(struck.dataset.ambModelValue, 'Anima\\old.safetensors');
    setShowsFileNames(true);
    assert.equal(value.textContent, 'Anima\\base.safetensors');
    setShowsFileNames(false);
    assert.equal(value.textContent, 'Anime Base · v3.0');
}
// Values go by plain names with their own in the tooltip, a prompt by its role (a menu), a seed by what becomes of it.
{
    const summary = (id, type, names) => ({ id, type, title: type, widgets: names.map((name, index) => ({ name, index })) });
    const source = after => ({
        workflow: { links: [], nodes: [
            { id: 1, type: 'CLIPTextEncode', widgets_values: ['a fox by a lake'] },
            { id: 2, type: 'KSampler', widgets_values: [77, after, 30, 4.5] }] },
        params: { nodes: [{ ...summary(1, 'CLIPTextEncode', ['text']), role: 'positive' }, summary(2, 'KSampler', ['seed', 'control_after_generate', 'steps', 'odd_value'])] },
    });
    const cells = (after) => {
        const parent = new Element('div');
        renderRawNodesLazy(parent, source(after), { prompts: promptMenus({}, source(after), source(after)) });
        return parent.all().filter(item => item.className.startsWith('anomalous-wfd-value ') || item.className === 'anomalous-wfd-value')
            .map(item => [item.children[0].children[0], item.children[1].textContent]);
    };
    const shown = cells('randomize');
    assert.equal(shown[0][0].tagName, 'select', 'the role of a prompt is set on its name');
    assert.equal(shown[0][0].children[0].textContent, '正面提示词 · 自动识别');
    assert.ok(made.some(item => item.className === 'anomalous-pm-press'), 'its meaning may be asked for');
    assert.deepEqual(shown.slice(1).map(([name, text]) => [name.textContent, name.title, text]),
        [['种子', 'seed', '每次随机换'], ['步数', 'steps', '30'], ['odd_value', '', '4.5']], 'what follows a run is said with the seed');
    assert.equal(cells('fixed')[1][1], '固定 77');
}
// Load Image's upload button is saved like a value ("image"): it is no row, under its own name or its caption.
for (const saved of ['upload', '选择文件上传']) {
    globalThis.LiteGraph = { createNode: type => (type === 'LoadImage' ? { widgets: [{ name: 'image' }, { name: 'upload', label: '选择文件上传' }] } : null) };
    const parent = new Element('div');
    renderRawNodesLazy(parent, { workflow: { nodes: [{ id: 1, type: 'LoadImage', widgets_values: ['fox.png', 'image'] }], links: [] },
        params: { nodes: [{ id: 1, type: 'LoadImage', title: 'LoadImage', widgets: [{ name: 'image', index: 0 }, { name: saved, index: 1 }] }] } });
    delete globalThis.LiteGraph;
    assert.deepEqual(parent.all().filter(item => item.className === 'anomalous-wfd-value-text').map(item => item.textContent), ['fox.png']);
}
// The overview assigns a shared prompt and model to their first use. Each picked stage retains both.
{
    const { groupParameters, parameterNodeOrder } = await import('../web/modules/ui_recipe_parameter_utils.js');
    const { node, graph } = builder();
    node(1, 'UNETLoader', ['base.safetensors']);
    node(2, 'CLIPTextEncode', ['mist']);
    node(3, 'KSampler', [1], { model: 1, positive: 2 });
    node(4, 'KSampler', [2], { model: 1, positive: 2, latent_image: 3 });
    node(5, 'SaveImage', ['out'], { images: 4 });
    const workflow = graph();
    const { stages } = readFlow(workflow, names);
    const entries = parameterNodeOrder({ workflow });
    const ids = group => group.entries.map(entry => String(entry.summary.id));
    assert.deepEqual(groupParameters(entries, stages).map(ids), [['1', '2', '3'], ['4'], ['5']]);
    assert.deepEqual([...stages[1].parameterNodes].sort(), ['1', '2', '4']);
    assert.deepEqual(groupParameters(entries, []).map(ids), [['1', '2', '3', '4', '5']]);
}

console.log('workflow_templates ok');

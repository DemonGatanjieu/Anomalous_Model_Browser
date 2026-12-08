// node tests/reading_view.mjs — a workflow's reading view without DOM (web/modules/reading_view.js): the draft
// written from a classic two-stage workflow and from a modern split-sampler video one (steps bound to their
// stages, the models fed, key values with the marked focus values first, a picture), key values read live
// as a preset sets them, the models' state on this computer, steps whose stage is gone, what the editor
// offers, text made plain, and the view tidied for saving.
import assert from 'node:assert/strict';
import { readFlow } from '../web/modules/recipe_flow.js';
import { shownFlow } from '../web/modules/ui_recipe_flow.js';
import {
    LIMITS, draftReadingView, lackingReferences, liveValue, modelChoices, modelState, paramChoices, paramLabel, plain, referenceFor,
    shownValue, stepTarget, stepTargets, tidyReadingView,
} from '../web/modules/reading_view.js';

const NAMES = {
    CheckpointLoaderSimple: ['ckpt_name'], LoraLoader: ['lora_name', 'strength_model', 'strength_clip'],
    CLIPTextEncode: ['text'], EmptyLatentImage: ['width', 'height', 'batch_size'],
    KSampler: ['seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
    LatentUpscaleBy: ['upscale_method', 'scale_by'], SaveImage: ['filename_prefix'], ColorMatch: ['method', 'strength', 'multithread'],
    UNETLoader: ['unet_name', 'weight_dtype'], BasicScheduler: ['scheduler', 'steps', 'denoise'], SplitSigmas: ['step'],
    CFGGuider: ['cfg'], EmptyHunyuanLatentVideo: ['width', 'height', 'length', 'batch_size'], CreateVideo: ['fps'],
    SaveVideo: ['filename_prefix', 'format', 'codec'],
};
const names = type => NAMES[type] || [];

function builder() {
    const nodes = [];
    const links = [];
    const node = (id, type, values = [], feeds = {}, extra = {}) => {
        const inputs = Object.entries(feeds).map(([name, from]) => {
            const [origin, slot] = Array.isArray(from) ? from : [from, 0];
            links.push([links.length + 1, origin, slot, id, 0, '*']);
            return { name, link: links.length };
        });
        nodes.push({ id, type, widgets_values: values, inputs, mode: 0, ...(extra.outputs ? { outputs: extra.outputs } : {}) });
    };
    return { node, graph: () => JSON.parse(JSON.stringify({ nodes, links })) };
}

// A classic two-stage picture: base, then a 1.5x enlargement redrawn at 0.45, colours matched.
function classic({ steps = 28, denoise = 0.45 } = {}) {
    const { node, graph } = builder();
    node(1, 'CheckpointLoaderSimple', ['sdxl/base.safetensors']);
    node(2, 'LoraLoader', ['style/ink.safetensors', 0.7, 0.7], { model: 1, clip: 1 });
    node(3, 'CLIPTextEncode', ['a fox in the snow, soft light, a very long prompt that is no key value at all'], { clip: 2 });
    node(4, 'EmptyLatentImage', [832, 1216, 1]);
    node(5, 'KSampler', [7, 'fixed', steps, 6, 'euler', 'normal', 1], { model: 2, positive: 3, negative: 3, latent_image: 4 });
    node(6, 'LatentUpscaleBy', ['bislerp', 1.5], { samples: 5 });
    node(7, 'KSampler', [7, 'fixed', 20, 6, 'euler', 'normal', denoise], { model: 2, positive: 3, negative: 3, latent_image: 6 });
    node(8, 'VAEDecode', [], { samples: 7 });
    node(9, 'ColorMatch', ['mkl', 1, true], { image_ref: 8, image_target: 8 });
    node(10, 'SaveImage', ['fox'], { images: 9 });
    return graph();
}

// A modern split-sampler video: one schedule split by SplitSigmas, a high and a low model, 81 frames at 16 fps.
function video() {
    const { node, graph } = builder();
    node(1, 'UNETLoader', ['wan/high.safetensors', 'default']);
    node(2, 'UNETLoader', ['wan/low.safetensors', 'default']);
    node(3, 'BasicScheduler', ['simple', 20, 1], { model: 1 });
    node(4, 'SplitSigmas', [8], { sigmas: 3 });
    node(5, 'CFGGuider', [3.5], { model: 1 });
    node(6, 'CFGGuider', [3.5], { model: 2 });
    node(7, 'EmptyHunyuanLatentVideo', [832, 480, 81, 1]);
    node(8, 'SamplerCustomAdvanced', [], { guider: 5, sigmas: [4, 0], latent_image: 7 });
    node(9, 'SamplerCustomAdvanced', [], { guider: 6, sigmas: [4, 1], latent_image: 8 });
    node(10, 'VAEDecode', [], { samples: 9 });
    node(11, 'CreateVideo', [16], { images: 10 }, { outputs: [{ type: 'VIDEO' }] });
    node(12, 'SaveVideo', ['video/wan', 'auto', 'auto'], { video: 11 });
    return graph();
}

const types = view => view.blocks.map(block => block.type);
const block = (view, type) => view.blocks.find(item => item.type === type);

// 1. The classic workflow's draft: every block, steps bound to the samplers, the finishing step to the colour match.
{
    const recipe = {
        name: 'Snow fox', notes: '', workflow: classic(),
        source_image: { type: 'output', filename: 'fox_0001.png', subfolder: 'renders' },
        params: { focusParams: [{ node: '7', type: 'KSampler', widget: 'denoise', note: 'Lower keeps the face.' }] },
    };
    const flow = readFlow(recipe.workflow, names);
    const draft = draftReadingView({ recipe, flow, names, images: [{ filename: 'other.png', subfolder: '' }] });
    assert.deepEqual(types(draft), ['idea', 'flow', 'models', 'params', 'pictures']);
    assert.equal(block(draft, 'idea').title, 'Snow fox');
    assert.match(block(draft, 'idea').text, /base · 28 步/, 'no notes: what the flow does, said by the summary');
    const steps = block(draft, 'flow').steps;
    assert.deepEqual(steps.map(step => step.stage), ['5', '7', '9'], 'each stage bound to its sampler, the finish to the colour match');
    assert.deepEqual(steps.map(step => step.title), ['出底图', '放大重画', '收尾']);
    assert.equal(steps[1].text, '×1.5 · 重绘 0.45');
    assert.ok(steps.every(step => stepTarget(flow, step.stage)), 'every bound step finds its stage or part');
    assert.deepEqual(block(draft, 'models').items, [
        { node: '1', value: 'sdxl/base.safetensors', why: '' }, { node: '2', value: 'style/ink.safetensors', why: '' },
    ]);
    const params = block(draft, 'params').items;
    assert.deepEqual(params[0], { node: '7', widget: 'denoise', note: 'Lower keeps the face.' }, 'the marked focus value first, with its note');
    assert.deepEqual(params.map(item => `${item.node}.${item.widget}`), ['7.denoise', '5.steps', '5.cfg', '5.sampler_name', '6.scale_by', '7.steps']);
    assert.ok(params.length <= LIMITS.params);
    assert.deepEqual(block(draft, 'pictures').items, [{ filename: 'fox_0001.png', subfolder: 'renders', caption: '' }], 'the picture it was kept from');
    assert.equal(paramLabel(flow, '5', 'steps'), '① 步数');
    assert.equal(paramLabel(flow, '6', 'scale_by'), '② 放大倍数');
    assert.equal(paramLabel(flow, '9', 'method'), '颜色对齐 · method');
}

// 2. The modern split video: the split's parts, steps from the scheduler, CFG from the guider, frames and frame rate.
{
    const recipe = { name: 'Wan clip', notes: 'Two experts, one schedule.', workflow: video() };
    const flow = readFlow(recipe.workflow, names);
    const draft = draftReadingView({ recipe, flow, names });
    assert.equal(block(draft, 'idea').text, 'Two experts, one schedule.', 'notes win over the summary');
    assert.deepEqual(block(draft, 'flow').steps, [
        { title: '出视频', text: 'high · 0–8步', stage: '8' },
        { title: '接着画', text: 'low · 8–20步', stage: '9' },
    ], 'the model said where it changes, each step bound');
    assert.deepEqual(block(draft, 'models').items.map(item => item.value), ['wan/high.safetensors', 'wan/low.safetensors']);
    assert.deepEqual(block(draft, 'params').items.map(item => `${item.node}.${item.widget}`), ['3.steps', '5.cfg', '7.length', '11.fps']);
    assert.equal(block(draft, 'pictures'), undefined, 'no picture made yet: no pictures block');
    assert.deepEqual(stepTargets(flow).map(target => target.id), ['8', '9']);
}

// 3. Key values read live: the workflow's own, then a preset's; a value whose node went is said gone.
{
    const recipe = { name: 'Snow fox', workflow: classic() };
    const preset = { filename: 'p.json', data: { workflow: classic({ steps: 40, denoise: 0.3 }) } };
    const own = shownFlow({ recipe }, null);
    const withPreset = shownFlow({ recipe }, preset);
    assert.equal(liveValue(own.flow, '5', 'steps', names), 28);
    assert.equal(liveValue(withPreset.flow, '5', 'steps', names), 40, 'the preset shown sets it');
    assert.equal(liveValue(withPreset.flow, '7', 'denoise', names), 0.3);
    assert.equal(liveValue(withPreset.own, '7', 'denoise', names), 0.45, 'and the workflow\'s own stays to compare with');
    assert.equal(liveValue(own.flow, '99', 'steps', names), undefined, 'a node no longer there');
    assert.equal(liveValue(own.flow, '5', 'nothing', names), undefined);
    assert.equal(stepTarget(own.flow, '99'), null, 'a step bound to a stage that went is no link');
    assert.deepEqual([shownValue(0.4500001), shownValue(true), shownValue('euler')], ['0.45', '开', 'euler']);
}

// 4. The models: found by node and value (else value), and whether this computer has them.
{
    const references = [
        { node_id: 1, saved_value: 'sdxl/base.safetensors', currentAvailability: 'available' },
        { node_id: 2, saved_value: 'style/ink.safetensors', currentAvailability: 'missing' },
        { node_id: 30, saved_value: 'style/ink.safetensors', currentAvailability: 'available' },
    ];
    assert.equal(modelState(referenceFor(references, { node: '1', value: 'sdxl/base.safetensors' })), 'available');
    assert.equal(modelState(referenceFor(references, { node: '2', value: 'style/ink.safetensors' })), 'missing', 'the same node first');
    assert.equal(referenceFor(references, { node: '', value: 'style/ink.safetensors' }).node_id, 2, 'else the first with that value');
    assert.equal(modelState(referenceFor(references, { node: '1', value: 'gone.safetensors' })), 'unknown');
    assert.equal(modelState({ saved_value: 'x' }), 'unknown', 'not looked up yet');
    const flow = readFlow(classic(), names);
    // a model the references lack (named by an AI) is asked about once, by the folder kind known for sure, else in every folder
    const lacking = lackingReferences([
        { node: '1', value: 'sdxl/base.safetensors' }, { node: '2', value: 'style/ink.safetensors' },
        { node: '1', value: 'other/ckpt.safetensors' }, { node: '9', value: 'gone/unet.safetensors' },
    ], references.slice(0, 1), flow);
    assert.deepEqual(lacking.map(item => [item.saved_value, item.category]), [
        ['style/ink.safetensors', 'lora'], ['other/ckpt.safetensors', 'checkpoint'], ['gone/unet.safetensors', ''],
    ]);
    assert.deepEqual(modelChoices(flow, [{ node_id: 40, saved_value: 'vae/x.safetensors', category: 'vae' }]).map(item => item.value),
        ['sdxl/base.safetensors', 'style/ink.safetensors', 'vae/x.safetensors'], 'the flow\'s models, then any other the workflow names');
    const offered = paramChoices(flow, names);
    assert.ok(offered.some(item => item.node === '5' && item.widget === 'steps'));
    assert.ok(!offered.some(item => item.widget === 'ckpt_name' || item.widget === 'text'), 'no model files or long prompts as key values');
}

// 5. Text made plain, and the view tidied for saving: empty steps and items go, then empty blocks.
{
    const dirty = plain('<script>alert(1)</script> &lt; javascript:x onerror=y‮\u0007', 200);
    assert.ok(!/<\/?[a-z]/i.test(dirty) && !/javascript\s*:/i.test(dirty) && !/onerror\s*=/i.test(dirty) && !/&lt;/.test(dirty) && !/[‮\u0007]/.test(dirty), dirty);
    assert.equal(plain('steps < 30\nand more', 40), 'steps < 30 and more', 'a plain "<" stays; one line where lines are not kept');
    assert.equal(plain('a\nb', 40, true), 'a\nb');
    assert.equal(plain('x'.repeat(90), LIMITS.title).length, LIMITS.title);
    const tidy = tidyReadingView({ version: 1, blocks: [
        { type: 'idea', title: ' ', text: '' },
        { type: 'flow', title: '', steps: [{ title: '', text: 'no title', stage: '5' }, { title: 'Base', text: '', stage: '5' }] },
        { type: 'models', title: '', items: [] },
        { type: 'params', title: 'Key', items: [{ node: '5', widget: 'steps', note: '<b>more</b>' }, { node: '', widget: 'x' }] },
        { type: 'html', items: [1] },
    ] });
    assert.deepEqual(tidy, { version: 1, blocks: [
        { type: 'flow', title: '', steps: [{ title: 'Base', text: '', stage: '5' }] },
        { type: 'params', title: 'Key', items: [{ node: '5', widget: 'steps', note: '‹b>more‹/b>' }] },
    ] });
    assert.equal(tidyReadingView({ version: 1, blocks: [{ type: 'idea', title: '', text: '' }] }), null, 'nothing left: the reading view goes');
}

console.log('reading_view ok');

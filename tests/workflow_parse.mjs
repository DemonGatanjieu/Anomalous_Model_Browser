// node tests/workflow_parse.mjs — modern workflows read by recipe_flow.js: split samplers (guider, scheduler,
// sampler pick, SplitSigmas, Flux guidance), Power Lora Loader rows, videos, subgraphs (and what is not
// read), ComfyUI switches, values wired in from elsewhere; the boxes' one-line values and the summary
// (workflow_summary.js); a picked stage's nodes (ui_recipe_flow.js pickedIn).
import assert from 'node:assert/strict';
import { changedNodes, readFlow } from '../web/modules/recipe_flow.js';
import { flattenWorkflow } from '../web/modules/workflow_graph.js';
import { flowSummary, partTag, stageTag, videoTag } from '../web/modules/workflow_summary.js';
import { partChanged, pickedIn, roleOf, shownFlow } from '../web/modules/ui_recipe_flow.js';
import { readCanvasNodeContext } from '../web/modules/node_context.js';

const NAMES = {
    KSampler: ['seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
    KSamplerAdvanced: ['add_noise', 'noise_seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'start_at_step', 'end_at_step', 'return_with_leftover_noise'],
    BasicScheduler: ['scheduler', 'steps', 'denoise'], CFGGuider: ['cfg'], FluxGuidance: ['guidance'], KSamplerSelect: ['sampler_name'],
    SplitSigmas: ['step'], LoraLoaderModelOnly: ['lora_name', 'strength_model'], UNETLoader: ['unet_name', 'weight_dtype'],
    EmptyHunyuanLatentVideo: ['width', 'height', 'length', 'batch_size'], CreateVideo: ['fps'], LatentUpscaleBy: ['upscale_method', 'scale_by'],
    ControlNetApplyAdvanced: ['strength', 'start_percent', 'end_percent'],
};
const names = type => NAMES[type] || [];

/** A tiny graph builder: node(id, type, values, {input: from | [from, slot]}, extra). */
function builder() {
    const nodes = [];
    const links = [];
    const node = (id, type, values = [], feeds = {}, extra = {}) => {
        const inputs = Object.entries(feeds).map(([name, from]) => {
            const [origin, slot] = Array.isArray(from) ? from : [from, 0];
            links.push([links.length + 1, origin, slot, id, 0, extra.types?.[name] || '*']);
            return { name, link: links.length, type: extra.types?.[name], ...(extra.widgets?.includes(name) ? { widget: { name } } : {}) };
        });
        const made = { id, type, widgets_values: values, inputs, mode: extra.mode ?? 0, ...(extra.outputs ? { outputs: extra.outputs } : {}) };
        nodes.push(made);
        return made;
    };
    return { node, graph: () => ({ nodes, links }) };
}

// 1. Flux-style split sampler: model and LoRA through the guider, steps from the scheduler, guidance in the prompt.
{
    const { node, graph } = builder();
    node(1, 'UNETLoader', ['Flux/flux1-dev.safetensors', 'default']);
    node(2, 'LoraLoaderModelOnly', ['Flux/detail.safetensors', 0.8], { model: 1 });
    node(3, 'CLIPTextEncode', ['a fox'], {});
    node(4, 'FluxGuidance', [3.5], { conditioning: 3 });
    node(5, 'CFGGuider', [1], { model: 2, positive: 4, negative: 3 });
    node(6, 'BasicScheduler', ['simple', 28, 1], { model: 2 });
    node(7, 'KSamplerSelect', ['euler']);
    node(8, 'RandomNoise', [5, 'fixed']);
    node(9, 'EmptySD3LatentImage', [1024, 1024, 1]);
    node(10, 'SamplerCustomAdvanced', [], { noise: 8, guider: 5, sampler: 7, sigmas: 6, latent_image: 9 });
    node(11, 'VAEDecode', [], { samples: 10 });
    node(12, 'SaveImage', ['fox'], { images: 11 });
    const flow = readFlow(graph(), names);
    const [stage] = flow.stages;
    assert.deepEqual([stage.kind, stage.state, stage.model, stage.steps, stage.cfg, stage.guidance, stage.samplerName, stage.denoise],
        ['base', 'run', 'Flux/flux1-dev.safetensors', 28, 1, 3.5, 'euler', 1], 'a split sampler read through its guider, scheduler, sampler pick and guidance');
    assert.ok(stage.nodes.has('6') && stage.nodes.has('4') && !stage.nodes.has('3'), 'its scheduler and guidance are the stage\'s, its prompt is not');
    assert.deepEqual(flow.parts.find(part => part.kind === 'lora'), { kind: 'lora', ids: ['2'], file: 'Flux/detail.safetensors', name: 'detail', strength: 0.8, stages: [1], on: true });
    assert.equal(stageTag(stage), '28步');
    assert.equal(flowSummary(flow), '出底图（flux1-dev · 28 步）。用 LoRA detail 0.8，存 1 处。');
}

// 2. Two split samplers on one schedule split by SplitSigmas: the high part first, then the low part.
{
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
    const flow = readFlow(graph(), names);
    assert.deepEqual(flow.stages.map(stage => [stage.kind, stage.model, stage.window]),
        [['base', 'wan/high.safetensors', [0, 8]], ['continue', 'wan/low.safetensors', [8, 20]]], 'SplitSigmas: which side each sampler takes');
    assert.deepEqual(flow.video, { saves: 1, frames: 81, fps: 16, seconds: 5.1 });
    assert.equal(flow.parts.filter(part => part.kind === 'post').length, 0, 'making the video is no finishing step');
    assert.deepEqual([stageTag(flow.stages[0]), videoTag(flow.video)], ['0–8步', '81帧 · 16fps']);
    assert.equal(flowSummary(flow), '① 出视频（high · 第 0–8 步） → ② 接着画（low · 第 8–20 步）。输出视频 · 81帧 · 16fps · 约 5.1 秒。');
}

// 3. Power Lora Loader: only rows that are on, each at its strength; a bypassed loader adds none.
{
    const { node, graph } = builder();
    node(1, 'CheckpointLoaderSimple', ['sdxl/base.safetensors']);
    const power = node(2, 'Power Lora Loader (rgthree)', [{}, { type: 'PowerLoraLoaderHeaderWidget' },
        { on: true, lora: 'style/ink.safetensors', strength: 0.65 }, { on: false, lora: 'style/off.safetensors', strength: 1 },
        { on: true, lora: 'char/amy.safetensors', strength: 1 }, {}, ''], { model: 1, clip: 1 });
    node(3, 'EmptyLatentImage', [1024, 1024, 1]);
    node(4, 'CLIPTextEncode', ['amy'], { clip: 2 });
    node(5, 'KSampler', [1, 'fixed', 30, 6, 'dpmpp_2m', 'karras', 1], { model: 2, positive: 4, negative: 4, latent_image: 3 });
    const loras = flow => flow.parts.filter(part => part.kind === 'lora').map(part => [part.name, part.strength, part.ids]);
    const flow = readFlow(graph(), names);
    assert.deepEqual(loras(flow), [['ink', 0.65, ['2']], ['amy', 1, ['2']]], 'rows that are on, at their strengths');
    assert.deepEqual(flow.parts.filter(part => part.kind === 'lora').map(partTag), ['0.65', '1']);
    assert.equal(flowSummary(flow), '出底图（base · 30 步）。用 LoRA ink 0.65、LoRA amy 1。', 'no save node: no save claimed');
    power.mode = 4;
    assert.deepEqual(loras(readFlow(graph(), names)), [], 'a bypassed loader passes the model through without its LoRAs');
}

// 4. Subgraphs: a box's own values reach the inner nodes; values that do not line up are not taken; a box
// whose subgraph is missing stays closed; a bypassed box turns its inner nodes off; changes inside are found.
function boxed({ values = ['inner/model.safetensors', 24], mode = 0, definitions = true } = {}) {
    const sub = {
        id: 'sub-1', name: 'Text to image',
        inputs: [{ name: 'unet_name', type: 'COMBO' }, { name: 'steps', type: 'INT' }],
        outputs: [{ name: 'IMAGE', type: 'IMAGE' }],
        nodes: [
            { id: 1, type: 'UNETLoader', widgets_values: ['inner/old.safetensors', 'default'], inputs: [{ name: 'unet_name', link: 11, widget: { name: 'unet_name' } }] },
            { id: 2, type: 'EmptyLatentImage', widgets_values: [512, 512, 1], inputs: [] },
            { id: 3, type: 'KSampler', widgets_values: [1, 'fixed', 9, 5, 'euler', 'normal', 1],
                inputs: [{ name: 'model', link: 13, type: 'MODEL' }, { name: 'latent_image', link: 14, type: 'LATENT' }, { name: 'steps', link: 12, widget: { name: 'steps' } }] },
            { id: 4, type: 'VAEDecode', widgets_values: [], inputs: [{ name: 'samples', link: 15 }] },
        ],
        links: [
            { id: 11, origin_id: -10, origin_slot: 0, target_id: 1, target_slot: 0, type: 'COMBO' },
            { id: 12, origin_id: -10, origin_slot: 1, target_id: 3, target_slot: 2, type: 'INT' },
            { id: 13, origin_id: 1, origin_slot: 0, target_id: 3, target_slot: 0, type: 'MODEL' },
            { id: 14, origin_id: 2, origin_slot: 0, target_id: 3, target_slot: 1, type: 'LATENT' },
            { id: 15, origin_id: 3, origin_slot: 0, target_id: 4, target_slot: 0, type: 'LATENT' },
            { id: 16, origin_id: 4, origin_slot: 0, target_id: -20, target_slot: 0, type: 'IMAGE' },
        ],
    };
    return {
        nodes: [
            { id: 5, type: 'sub-1', mode, widgets_values: values, inputs: [{ name: 'unet_name', widget: { name: 'unet_name' }, link: null }, { name: 'steps', widget: { name: 'steps' }, link: null }] },
            { id: 6, type: 'SaveImage', widgets_values: ['out'], inputs: [{ name: 'images', link: 1 }] },
        ],
        links: [[1, 5, 0, 6, 0, 'IMAGE']],
        ...(definitions ? { definitions: { subgraphs: [sub] } } : {}),
    };
}
{
    const flow = readFlow(boxed(), names);
    assert.deepEqual(flow.stages.map(stage => [stage.sampler, stage.model, stage.steps, stage.state]), [['5:3', 'inner/model.safetensors', 24, 'run']],
        'the sampler inside, fed the box\'s own model and steps');
    assert.equal(flow.nodes.get('5:3').root, '5');
    assert.deepEqual(flow.nodes.get('5:3').place, ['Text to image']);
    assert.ok(flow.stages[0].nodes.has('5:1') && flow.stages[0].nodes.has('5:2'), 'a picked stage inside a subgraph lists the inner nodes it rests on');
    const loose = readFlow(boxed({ values: [] }), names).stages[0];
    assert.deepEqual([loose.model, loose.steps], ['inner/old.safetensors', 9], 'values that do not line up are not taken: the inner ones count');
    assert.deepEqual(readFlow(boxed({ definitions: false }), names).stages, [], 'a box whose subgraph is not in the file stays closed: no stage made up');
    assert.equal(readFlow(boxed({ mode: 4 }), names).stages[0].state, 'off', 'a bypassed box turns its sampler off');
    assert.deepEqual([...changedNodes(boxed(), boxed({ values: ['inner/model.safetensors', 30] }))], ['5:in1'], 'a change of the box\'s value is found');
    assert.equal(flattenWorkflow(boxed({ definitions: false })).nodes.length, 2, 'nothing to open, nothing changed');
}

// 5. ComfyUI switches and values wired in from elsewhere.
function switched(on) {
    const { node, graph } = builder();
    node(1, 'UNETLoader', ['qwen/image.safetensors', 'default'], {}, { outputs: [{ type: 'MODEL' }] });
    node(2, 'LoraLoaderModelOnly', ['qwen/lightning-8step.safetensors', 1], { model: 1 }, { types: { model: 'MODEL' } });
    node(3, 'ComfySwitchNode', [on], { on_false: 1, on_true: 2, ...(on === 'wired' ? { switch: 9 } : {}) }, { types: { on_false: 'MODEL', on_true: 'MODEL' }, widgets: ['switch'] });
    node(4, 'EmptyLatentImage', [1328, 1328, 1]);
    node(9, 'SimpleMath+', ['a > 1']);
    node(10, 'PrimitiveInt', [8, 'fixed']);
    node(5, 'KSampler', [1, 'fixed', 20, 2.5, 'euler', 'simple', 1], { model: 3, latent_image: 4, steps: 10 }, { widgets: ['steps'], types: { model: 'MODEL', latent_image: 'LATENT' } });
    return graph();
}
{
    const lightning = readFlow(switched(true), names);
    assert.deepEqual([lightning.stages[0].model, lightning.stages[0].steps, lightning.parts.filter(part => part.kind === 'lora').length],
        ['qwen/image.safetensors', 8, 1], 'a switch set to its true side: through the LoRA; steps from the Primitive wired in');
    assert.equal(readFlow(switched(false), names).parts.filter(part => part.kind === 'lora').length, 0, 'set to false: not through the LoRA');
    const unknown = readFlow(switched('wired'), names);
    assert.deepEqual([unknown.stages[0].model, unknown.parts.filter(part => part.kind === 'lora').length], ['qwen/image.safetensors', 0],
        'a switch set from elsewhere: the one loader above, no LoRA claimed');
    // Current node reads the same chain (api/node_context.py too: tests/test_node_context.py)
    const facts = (workflow) => {
        const context = readCanvasNodeContext({ serialize: () => workflow }, workflow.nodes.find(item => item.id === 5));
        return [context.model, context.loras, context.fastLora];
    };
    assert.deepEqual(facts(switched(true)), ['qwen/image.safetensors', ['qwen/lightning-8step.safetensors'], true]);
    assert.deepEqual(facts(switched(false)), ['qwen/image.safetensors', [], false]);
    assert.deepEqual(facts(switched('wired')), ['qwen/image.safetensors', [], false]);
}
{
    const { node, graph } = builder();
    node(1, 'CheckpointLoaderSimple', ['sd15/a.safetensors']);
    node(2, 'EmptyLatentImage', [512, 512, 1]);
    node(3, 'SimpleMath+', ['a*2']);
    node(4, 'KSamplerAdvanced', ['enable', 1, 'fixed', 20, 7, 'euler', 'normal', 30, 10, 'disable'], { model: 1, latent_image: 2, end_at_step: 3 }, { widgets: ['end_at_step'] });
    const [stage] = readFlow(graph(), names).stages;
    assert.deepEqual([stage.state, stage.window, stage.unknownSplit, stageTag(stage)], ['run', null, true, ''],
        'a split end wired in from a sum: not known, so not "skipped" and no steps claimed');
}

{
    // a switch inside a subgraph set by a Primitive whose own value comes from the box (Wan 2.2's 4-step choice)
    const sub = {
        id: 'sub-2', name: 'Image to video',
        inputs: [{ name: 'value', type: 'BOOLEAN' }], outputs: [],
        nodes: [
            { id: 1, type: 'UNETLoader', widgets_values: ['wan/high.safetensors', 'default'], outputs: [{ type: 'MODEL' }], inputs: [] },
            { id: 2, type: 'LoraLoaderModelOnly', widgets_values: ['wan/4steps.safetensors', 1], inputs: [{ name: 'model', link: 21, type: 'MODEL' }] },
            { id: 3, type: 'PrimitiveBoolean', widgets_values: [false], inputs: [{ name: 'value', link: 22, widget: { name: 'value' } }] },
            { id: 4, type: 'ComfySwitchNode', widgets_values: [false], inputs: [{ name: 'on_false', link: 23, type: 'MODEL' }, { name: 'on_true', link: 24, type: 'MODEL' }, { name: 'switch', link: 25, widget: { name: 'switch' } }] },
            { id: 5, type: 'EmptyLatentImage', widgets_values: [640, 640, 1], inputs: [] },
            { id: 6, type: 'KSampler', widgets_values: [1, 'fixed', 20, 3.5, 'euler', 'simple', 1], inputs: [{ name: 'model', link: 26, type: 'MODEL' }, { name: 'latent_image', link: 27, type: 'LATENT' }] },
        ],
        links: [
            { id: 21, origin_id: 1, origin_slot: 0, target_id: 2, target_slot: 0, type: 'MODEL' },
            { id: 22, origin_id: -10, origin_slot: 0, target_id: 3, target_slot: 0, type: 'BOOLEAN' },
            { id: 23, origin_id: 1, origin_slot: 0, target_id: 4, target_slot: 0, type: 'MODEL' },
            { id: 24, origin_id: 2, origin_slot: 0, target_id: 4, target_slot: 1, type: 'MODEL' },
            { id: 25, origin_id: 3, origin_slot: 0, target_id: 4, target_slot: 2, type: 'BOOLEAN' },
            { id: 26, origin_id: 4, origin_slot: 0, target_id: 6, target_slot: 0, type: 'MODEL' },
            { id: 27, origin_id: 5, origin_slot: 0, target_id: 6, target_slot: 1, type: 'LATENT' },
        ],
    };
    const loras = on => readFlow({ nodes: [{ id: 9, type: 'sub-2', mode: 0, widgets_values: [on], inputs: [{ name: 'value', widget: { name: 'value' }, link: null }] }],
        links: [], definitions: { subgraphs: [sub] } }, names).parts.filter(part => part.kind === 'lora').length;
    assert.deepEqual([loras(true), loras(false)], [1, 0], 'the box\'s own choice reaches the switch through the Primitive inside');
}

// 6. The summary of a classic enlargement with a control and a finishing step, in both languages; nothing to say without a stage that runs.
function classic(denoise = 0.45) {
    const { node, graph } = builder();
    node(1, 'CheckpointLoaderSimple', ['sdxl/anime.safetensors']);
    node(2, 'CLIPTextEncode', ['girl'], { clip: 1 });
    node(3, 'ControlNetLoader', ['tile.safetensors']);
    node(4, 'ControlNetApplyAdvanced', [0.7, 0, 1], { positive: 2, negative: 2, control_net: 3, image: 1 });
    node(5, 'EmptyLatentImage', [832, 1216, 1]);
    node(6, 'KSampler', [1, 'fixed', 35, 6, 'euler', 'normal', 1], { model: 1, positive: 2, negative: 2, latent_image: 5 });
    node(7, 'LatentUpscaleBy', ['bislerp', 1.5], { samples: 6 });
    node(8, 'KSampler', [1, 'fixed', 20, 6, 'euler', 'normal', denoise], { model: 1, positive: 4, negative: 4, latent_image: 7 });
    node(9, 'VAEDecode', [], { samples: 8 });
    node(10, 'ColorMatch', ['mkl'], { image_target: 9 });
    node(11, 'SaveImage', ['out'], { images: 10 });
    return graph();
}
{
    const flow = readFlow(classic(), names);
    assert.deepEqual(flow.stages.map(stageTag), ['35步', '×1.5 · 重绘 0.45']);
    assert.equal(flowSummary(flow, file => `«${file.split('/').pop()}»`),
        '① 出底图（«anime.safetensors» · 35 步） → ② 放大重画（×1.5 · 重绘 0.45）。用 «tile.safetensors» 控制 0.7，之后 ColorMatch，存 1 处。');
    globalThis.anomalous_browser_lang = 'en';
    assert.equal(flowSummary(flow), '① Base picture (anime · 35 steps) → ② Enlarge and redraw (×1.5 · redraw 0.45). With tile control 0.7, then ColorMatch, 1 saved.');
    delete globalThis.anomalous_browser_lang;
    flow.stages.forEach((stage) => { stage.state = 'off'; });
    assert.equal(flowSummary(flow), '', 'no stage runs: no summary');
}

// 7. Picking a box in the flow: a stage brings its sampler and what it rests on (not the prompts), a part its
// own nodes; with a preset shown, its changes against the workflow's own.
{
    const own = classic();
    const ctx = { recipe: { workflow: own } };
    const { flow, changed } = shownFlow(ctx, { data: { workflow: classic(0.6) } });
    const stage = pickedIn(flow, '8');
    assert.deepEqual([stage.n, roleOf(stage, flow)], [2, '② 放大重画']);
    assert.ok(['8', '7', '1', '4', '3'].every(id => stage.nodes.has(id)) && !stage.nodes.has('2') && !stage.nodes.has('6'),
        'the enlargement stage: its sampler, enlargement, model, control and its loader; not the prompt or the first sampler');
    assert.deepEqual([pickedIn(flow, '4')?.kind, pickedIn(flow, '10')?.kind, pickedIn(flow, null), pickedIn(flow, '99')], ['control', 'post', null, null]);
    assert.deepEqual([...changed], ['8'], 'the preset changed the second sampler only');
    assert.equal(shownFlow(ctx, null).flow, shownFlow(ctx, null).flow, 'a workflow is read once while its details draw it again');
}
{
    // a preset that turns one Power Lora row off and strengthens another: only that row is orange, a row it adds is too
    const power = rows => ({ nodes: [{ id: 1, type: 'CheckpointLoaderSimple', widgets_values: ['sdxl/base.safetensors'], inputs: [] },
        { id: 2, type: 'Power Lora Loader (rgthree)', widgets_values: rows, inputs: [{ name: 'model', link: 1 }] },
        { id: 3, type: 'KSampler', widgets_values: [1, 'fixed', 30, 6, 'euler', 'normal', 1], inputs: [{ name: 'model', link: 2 }] }],
    links: [[1, 1, 0, 2, 0, 'MODEL'], [2, 2, 0, 3, 0, 'MODEL']] });
    const row = (lora, strength, on = true) => ({ on, lora, strength });
    const own = readFlow(power([row('a.safetensors', 1), row('b.safetensors', 0.5), row('c.safetensors', 1, false)]), names);
    const shown = readFlow(power([row('a.safetensors', 1), row('b.safetensors', 0.8), row('c.safetensors', 1)]), names);
    assert.deepEqual(shown.parts.map(part => [part.name, partChanged(part, shown, own, new Set(['2']))]), [['base', false], ['a', false], ['b', true], ['c', true]]);
    const left = readFlow(power([row('a.safetensors', 1), row('b.safetensors', 0.5, false)]), names);
    assert.equal(partChanged(left.parts[1], left, own, new Set(['2'])), false, 'the one row left on, as it was: not orange');
}
console.log('workflow_parse ok');

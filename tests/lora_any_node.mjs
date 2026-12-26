// LoRAs told by the box that names them, in whatever pack's node (lora_canvas.js): stacks (rgthree, Comfyroll, Easy-Use,
// Efficiency) with their own switches and counts, an all-in-one loader, a box named otherwise whose list is ComfyUI's
// LoRA list; what is no main model (a stack, a control on the model); which go with a prompt when the way is a stack, a
// pipe or cannot be followed; and a LoRA named only in a box not read as one, or in a text, is still on the canvas.
import assert from 'node:assert/strict';
import { canvasLoras, canvasMainModels, isLoraNamed, modelsFor, workflowLoras } from '../web/modules/lora_canvas.js';

const FILES = ['a.safetensors', 'Style\\b.safetensors', 'c.safetensors'];
globalThis.LiteGraph = { registered_node_types: {
    LoraLoader: { nodeData: { input: { required: { lora_name: [FILES] } } } },
    CLIPTextEncode: { nodeData: { input: { required: { text: ['STRING', { multiline: true }] } } } },
} };

function canvas() {
    const nodes = [];
    const links = new Map();
    const graph = { id: 'g', _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null };
    const add = (type, inputs, outputs, widgets = {}, more = {}) => {
        const node = { id: nodes.length + 1, type, graph, mode: 0, inputs: inputs.map(name => ({ name })), outputs: outputs.map(kind => ({ type: kind, links: [] })),
            widgets: Object.entries(widgets).map(([name, value]) => ({ name, value })), ...more };
        nodes.push(node);
        return node;
    };
    const connect = (from, to, input, slot = 0) => {
        const id = links.size + 1;
        links.set(id, { target_id: to.id, target_slot: to.inputs.findIndex(item => item.name === input) });
        from.outputs[slot].links.push(id);
    };
    return { graph, add, connect };
}
const said = graph => canvasLoras(graph).map(({ name, row, state }) => `${name} ${row} ${state}`);

// ---- the boxes ----
{
    const { graph, add } = canvas();
    add('Lora Loader Stack (rgthree)', ['model', 'clip'], ['MODEL', 'CLIP'], { lora_01: 'a.safetensors', strength_01: 1, lora_02: 'None', strength_02: 1, lora_03: 'c.safetensors', strength_03: 1 });
    assert.deepEqual(said(graph), ['a.safetensors 0 on', 'c.safetensors 2 on']);
    assert.deepEqual(canvasMainModels(graph), [], 'a stack on the model is no main model');
}
{
    const { graph, add } = canvas();
    add('CR LoRA Stack', ['lora_stack'], ['LORA_STACK', 'STRING'], { switch_1: 'On', lora_name_1: 'a.safetensors', switch_2: 'Off', lora_name_2: 'c.safetensors', switch_3: 'On', lora_name_3: 'None' });
    assert.deepEqual(said(graph), ['a.safetensors 0 on', 'c.safetensors 1 off']);
}
{
    const { graph, add } = canvas();
    const widgets = { toggle: true, mode: 'simple', num_loras: 2, lora_1_name: 'a.safetensors', lora_1_strength: 1, lora_2_name: 'c.safetensors', lora_2_strength: 1, lora_3_name: 'Style\\b.safetensors' };
    const stack = add('easy loraStack', [], ['LORA_STACK'], widgets);
    assert.deepEqual(said(graph), ['a.safetensors 0 on', 'c.safetensors 1 on'], 'rows past the count are not shown there, nor here');
    stack.widgets[0].value = false;
    assert.deepEqual(said(graph), ['a.safetensors 0 off', 'c.safetensors 1 off']);
    add('LoRA Stacker', [], ['LORA_STACK'], { input_mode: 'simple', lora_count: 1, lora_name_1: 'a.safetensors', lora_wt_1: 1, lora_name_2: 'c.safetensors' }, { mode: 4 });
    assert.deepEqual(said(graph).slice(2), ['a.safetensors 0 bypassed']);
}
{
    const { graph, add } = canvas();
    add('easy fullLoader', ['model_override'], ['PIPE_LINE', 'MODEL', 'VAE'], { ckpt_name: 'big.safetensors', vae_name: 'Baked VAE', lora_name: 'a.safetensors', lora_model_strength: 1 });
    add('AnimaLLLiteApply_sdscripts', ['model', 'image'], ['MODEL'], { lllite_name: 'tile.safetensors' });
    assert.deepEqual(said(graph), ['a.safetensors null on']);
    assert.deepEqual(canvasMainModels(graph).map(entry => entry.name), ['big.safetensors'], 'the loader of a model, not what changes one');
}
{
    const { graph, add } = canvas();
    const odd = add('Someone\'s Style Picker', ['model'], ['MODEL'], { style: 'c.safetensors' });
    assert.deepEqual(said(graph), [], 'a file in a box that says nothing of LoRAs');
    odd.widgets[0].options = { values: ['None', ...FILES] };
    assert.deepEqual(said(graph), ['c.safetensors null on'], 'known by its list');
    odd.widgets[0].options = { values: ['x.safetensors', 'y.safetensors', 'z.safetensors', 'c2.safetensors'] };
    assert.deepEqual(said(graph), [], 'another folder\'s list');
}

// ---- which go with a prompt ----
/** Two passes on one prompt, the second without the LoRA `make` puts on the first; a third line of its own. */
function passes(make) {
    const c = canvas();
    const [one, two, own] = ['one', 'two', 'own'].map(name => c.add('UNETLoader', [], ['MODEL'], { unet_name: `${name}.safetensors` }));
    const [ks1, ks2, ks3] = [1, 2, 3].map(() => c.add('KSamplerAdvanced', ['model', 'positive', 'negative'], ['LATENT']));
    const [prompt, other] = [1, 2].map(() => c.add('CLIPTextEncode', ['clip'], ['CONDITIONING'], { text: 'girl' }));
    c.connect(two, ks2, 'model');
    c.connect(prompt, ks1, 'positive');
    c.connect(prompt, ks2, 'positive');
    c.connect(own, ks3, 'model');
    c.connect(other, ks3, 'positive');
    make(c, one, ks1);
    return { ...c, near: modelsFor(c.graph, prompt).map(entry => entry.name), others: modelsFor(c.graph, other).map(entry => entry.name) };
}
{
    const { near, others } = passes((c, model, sampler) => {
        const lora = c.add('LoraLoader', ['model', 'clip'], ['MODEL', 'CLIP'], { lora_name: 'a.safetensors' });
        c.connect(model, lora, 'model');
        c.connect(lora, sampler, 'model');
    });
    assert.deepEqual(near, ['one.safetensors', 'two.safetensors', 'a.safetensors'], 'used in the first pass only: it goes with the prompt');
    assert.deepEqual(others, ['own.safetensors']);
}
{
    const { near, others } = passes((c, model, sampler) => {
        const stack = c.add('CR LoRA Stack', [], ['LORA_STACK'], { switch_1: 'On', lora_name_1: 'a.safetensors' });
        const apply = c.add('CR Apply LoRA Stack', ['model', 'clip', 'lora_stack'], ['MODEL', 'CLIP']);
        c.connect(model, apply, 'model');
        c.connect(stack, apply, 'lora_stack');
        c.connect(apply, sampler, 'model');
    });
    assert.deepEqual([near, others], [['one.safetensors', 'two.safetensors', 'a.safetensors'], ['own.safetensors']], 'through the node that applies the stack');
}
{
    const { near } = passes((c, model, sampler) => {
        c.connect(model, sampler, 'model');
        const lora = c.add('LoraLoaderModelOnly', ['model'], ['MODEL'], { lora_name: 'a.safetensors' });
        c.connect(lora, c.add('SetNode', ['*'], ['*']), '*');
        c.add('LoraLoaderModelOnly', ['model'], ['MODEL'], { lora_name: 'c.safetensors' });
        const resting = c.add('KSampler', ['model', 'positive', 'negative'], ['LATENT'], {}, { mode: 2 });
        c.connect(c.add('LoraLoaderModelOnly', ['model'], ['MODEL'], { lora_name: 'Style\\b.safetensors' }), resting, 'model');
    });
    assert.deepEqual(near, ['one.safetensors', 'two.safetensors', 'a.safetensors'], 'a way that cannot be followed counts, one wired to nothing or only to a muted node does not');
}

// ---- anywhere in the workflow ----
{
    const { graph, add } = canvas();
    const inner = canvas();
    inner.graph.rootGraph = graph;
    graph.subgraphs = new Map([['s', inner.graph]]);
    inner.add('LoraLoader', ['model'], ['MODEL'], { lora_name: 'a.safetensors' });
    assert.deepEqual([workflowLoras(graph), workflowLoras(inner.graph)], [['a.safetensors'], ['a.safetensors']], 'inside a subgraph is on the canvas');
    assert.equal(isLoraNamed(graph, 'Style\\b.safetensors'), false);
    const text = add('ImpactWildcardEncode', [], [], { wildcard_text: 'girl, b, <lora:b:0.8>' });
    assert.equal(isLoraNamed(inner.graph, 'Style\\b.safetensors'), true, 'written in a text');
    text.widgets[0].value = 'girl, b';
    assert.equal(isLoraNamed(graph, 'Style\\b.safetensors'), false, 'a word is not the file');
    add('Some Loader', [], [], { slot: { on: true, file: 'Style/b.safetensors' } });
    assert.equal(isLoraNamed(graph, 'Style\\b.safetensors'), true, 'in a box that holds more than a name');
}
console.log('lora_any_node: ok');

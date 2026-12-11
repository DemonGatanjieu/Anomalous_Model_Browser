// A LoRA's words: the word pack (old data too), prompt edits that never double a word and take out
// only whole entries, the positive prompt found by the links (one, none, several), the writes as one
// Ctrl+Z step with an undo, muted / bypassed / switched-off LoRAs, and nodes that are no LoRA left alone.
import assert from 'node:assert/strict';
import { addWords, removeWords, splitWords, swapWords, wordIn, wordPack } from '../web/modules/lora_words.js';
import { chooseTarget, canvasLoras, isLoraLoader, promptTargets, soleTarget } from '../web/modules/lora_canvas.js';
import { applyLoraChange, previewWords, weightEntries, wordsStillUsed } from '../web/modules/lora_sync.js';

const multiline = ['STRING', { multiline: true }];
globalThis.LiteGraph = { registered_node_types: {
    CLIPTextEncode: { nodeData: { input: { required: { text: multiline, clip: ['CLIP'] } } } },
    KSampler: { nodeData: { input: { required: { seed: ['INT'] } } } },
} };

// ---- the word pack ----
assert.deepEqual(splitWords('a, b，c;\n a , '), ['a', 'b', 'c']);
assert.deepEqual(wordPack({}), { words: [], source: '', weight: null }, 'old data: nothing');
assert.deepEqual(wordPack({ trainedWords: ['lab3d, 3D render', 'lab3d'] }), { words: ['lab3d', '3D render'], source: 'trained', weight: null },
    'a model saved before word packs: its trigger words');
assert.deepEqual(wordPack({ trainedWords: ['x'], ai_note: '画水彩\n触发词：wc, soft' }).words, ['wc', 'soft']);
assert.deepEqual(wordPack({ trainedWords: ['x'], prompt_words: 'mine, more', prompt_weight: 0.7 }), { words: ['mine', 'more'], source: 'user', weight: 0.7 });
assert.equal(wordPack({ prompt_weight: 'no' }).weight, null);

// ---- prompt edits ----
assert.equal(wordIn('a lab3d style', 'lab3d'), true);
assert.equal(wordIn('lab3dx', 'lab3d'), false);
assert.deepEqual(addWords('', ['a', 'b']), { text: 'a, b', added: ['a', 'b'] });
assert.deepEqual(addWords('girl, LAB3D, ', ['lab3d', 'soft']), { text: 'girl, LAB3D, soft', added: ['soft'] }, 'no word twice');
assert.equal(addWords('girl\n', ['soft']).text, 'girl, soft\n');
assert.equal(addWords('girl, soft', ['soft']).text, 'girl, soft');
assert.equal(removeWords('a, lab3d, b', ['lab3d']).text, 'a, b');
assert.equal(removeWords('lab3d, a', ['lab3d']).text, 'a');
assert.equal(removeWords('a, lab3d', ['lab3d']).text, 'a');
assert.equal(removeWords('a, (lab3d:0.8), b', ['lab3d']).text, 'a, b', 'a weighted entry');
assert.equal(removeWords('a,\nlab3d,\nb', ['lab3d']).text, 'a,\nb', 'an entry on its own line');
assert.equal(removeWords('a, lab3d style, b', ['lab3d']).text, 'a, lab3d style, b', 'never inside a longer entry');
assert.deepEqual(swapWords('girl, old, shared', { add: ['new', 'shared'], remove: ['old', 'shared'], keep: [] }),
    { text: 'girl, shared, new', added: ['new'], removed: ['old'] }, 'a word the new LoRA has stays');
assert.equal(swapWords('girl, old, other', { remove: ['old', 'other'], keep: ['other'] }).text, 'girl, other', 'a word a LoRA still on uses stays');

// ---- a canvas ----
function canvas() {
    const nodes = [];
    const links = new Map();
    let nextLink = 1;
    const steps = [];
    const graph = {
        _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null,
        beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {},
    };
    const app = { graph, canvas: { setDirty() {} },
        extensionManager: { workflow: { activeWorkflow: { changeTracker: { captureCanvasState: () => steps.push('step') } } } } };
    const add = (id, type, { inputs = [], outputs = [], widgets = [] } = {}) => {
        const node = { id, type, graph, mode: 0, inputs: inputs.map(name => ({ name, link: null })),
            outputs: outputs.map(type => ({ type, links: [] })), widgets };
        node.widgets_values = widgets.map(widget => widget.value);
        nodes.push(node);
        return node;
    };
    const connect = (from, slot, to, inputName) => {
        const id = nextLink++;
        links.set(id, { origin_id: from.id, target_id: to.id, target_slot: to.inputs.findIndex(input => input.name === inputName) });
        from.outputs[slot].links.push(id);
    };
    const makeLora = (id, name, strength = 1) => add(id, 'LoraLoader', { inputs: ['model', 'clip'], outputs: ['MODEL', 'CLIP'],
        widgets: [{ name: 'lora_name', value: name, options: { values: [name, 'a.safetensors', 'b.safetensors', 'c.safetensors'] } },
            { name: 'strength_model', value: strength }, { name: 'strength_clip', value: strength }] });
    const encoder = (id, text) => add(id, 'CLIPTextEncode', { inputs: ['clip'], outputs: ['CONDITIONING'], widgets: [{ name: 'text', value: text }] });
    const sampler = id => add(id, 'KSampler', { inputs: ['model', 'positive', 'negative', 'latent_image'], outputs: ['LATENT'], widgets: [{ name: 'seed', value: 1 }] });
    return { graph, app, steps, add, connect, makeLora, encoder, sampler };
}

/** checkpoint → LoRA a → KSampler, positive and negative prompts. */
function simple() {
    const c = canvas();
    const ckpt = c.add(1, 'CheckpointLoaderSimple', { outputs: ['MODEL', 'CLIP', 'VAE'] });
    const lora = c.makeLora(2, 'a.safetensors');
    const pos = c.encoder(3, 'girl, old');
    const neg = c.encoder(4, 'blurry');
    const ks = c.sampler(5);
    c.connect(ckpt, 0, lora, 'model');
    c.connect(lora, 0, ks, 'model');
    c.connect(pos, 0, ks, 'positive');
    c.connect(neg, 0, ks, 'negative');
    return { ...c, ckpt, lora, pos, neg, ks };
}

{
    const { graph, lora, pos, ckpt } = simple();
    assert.equal(isLoraLoader(lora), true);
    assert.equal(isLoraLoader(ckpt), false, 'a checkpoint loader is no LoRA');
    const targets = promptTargets(graph, lora);
    assert.equal(targets.length, 1, 'the positive one only');
    assert.equal(targets[0].node, pos);
    assert.equal(soleTarget(graph, lora).target.node, pos);
}
{
    // A second pass sharing the positive prompt: still one box.
    const c = simple();
    const ks2 = c.sampler(6);
    c.connect(c.lora, 0, ks2, 'model');
    c.connect(c.pos, 0, ks2, 'positive');
    assert.equal(soleTarget(c.graph, c.lora).target.node, c.pos);
    // Its own positive prompt: two boxes, nothing chosen unless Prompt Studio edits one of them.
    const pos2 = c.encoder(7, 'second');
    c.connect(pos2, 0, ks2, 'positive');
    const { target, reason } = soleTarget(c.graph, c.lora);
    assert.equal(target.node, c.pos);
    assert.equal(reason, undefined);
    // A prompt that is positive only for another, unrelated sampler must not be offered.
    const outside = c.sampler(9);
    c.connect(c.neg, 0, outside, 'positive');
    assert.ok(!promptTargets(c.graph, c.lora).some(item => item.node === c.neg));
    c.graph.id = 'workflow-a';
    const cache = new Map();
    globalThis.localStorage = { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) };
    const choice = soleTarget(c.graph, c.lora, pos2).target;
    chooseTarget(c.lora, choice);
    assert.equal(soleTarget(c.graph, c.lora).target.node, pos2);
    assert.equal(soleTarget(c.graph, c.lora, pos2).target.node, pos2, 'the box the studio edits settles it');
    const reloaded = { ...c.lora };
    assert.equal(soleTarget(c.graph, reloaded).target.node, pos2);
    assert.equal(soleTarget({ ...c.graph, id: 'workflow-b' }, { ...c.lora }).target.node, c.pos);
    delete globalThis.localStorage;
}
{
    // A LoRA wired to nothing: no box, nothing written.
    const c = canvas();
    const lone = c.makeLora(9, 'a.safetensors');
    c.encoder(3, 'girl');
    assert.equal(soleTarget(c.graph, lone).reason, 'none');
    const preview = previewWords(c.graph, lone, { add: ['x'] });
    assert.equal(preview.target, null);
}
{
    // Muted, bypassed, a Power Lora row switched off.
    const c = simple();
    const muted = c.makeLora(10, 'b.safetensors');
    muted.mode = 2;
    const bypassed = c.makeLora(11, 'c.safetensors');
    bypassed.mode = 4;
    c.add(12, 'Power Lora Loader (rgthree)', { widgets: [
        { name: 'lora_1', value: { on: true, lora: 'p1.safetensors', strength: 1 } },
        { name: 'lora_2', value: { on: false, lora: 'p2.safetensors', strength: 1 } }] });
    const states = canvasLoras(c.graph).map(entry => `${entry.name}:${entry.state}`);
    assert.deepEqual(states, ['a.safetensors:on', 'b.safetensors:muted', 'c.safetensors:bypassed', 'p1.safetensors:on', 'p2.safetensors:off']);
    const packs = new Map([['a.safetensors', { pack: { words: ['aa', 'shared'] } }], ['b.safetensors', { pack: { words: ['bb', 'shared'] } }],
        ['p1.safetensors', { pack: { words: ['pp'] } }]]);
    assert.deepEqual(wordsStillUsed(c.graph, packs), ['aa', 'shared', 'pp'], 'only LoRAs that are on');
    assert.deepEqual(wordsStillUsed(c.graph, packs, [{ node: c.lora, row: null }]), ['pp']);
    // Cleaning up the muted LoRA's words keeps the one LoRA a (still on) uses too.
    c.pos.widgets[0].value = 'girl, bb, shared';
    const done = applyLoraChange(c.app, { target: soleTarget(c.graph, c.lora).target, remove: ['bb', 'shared'], keep: wordsStillUsed(c.graph, packs) });
    assert.equal(c.pos.widgets[0].value, 'girl, shared');
    assert.deepEqual(done.removed, ['bb']);
}
{
    // Swap a LoRA: new words in, old ones out, the recommended strength, one Ctrl+Z step, one undo.
    const c = simple();
    const target = soleTarget(c.graph, c.lora).target;
    assert.deepEqual(weightEntries(c.lora, 0.7).map(entry => entry.index), [1, 2]);
    assert.deepEqual(weightEntries(c.lora, 1), [], 'already that strength');
    assert.deepEqual(weightEntries(c.ks, 0.7), [], 'no LoRA: nothing');
    const preview = previewWords(c.graph, c.lora, { add: ['new', 'girl'], remove: ['old'] });
    assert.deepEqual([preview.added, preview.removed], [['new'], ['old']]);
    const done = applyLoraChange(c.app, { target, add: ['new', 'girl'], remove: ['old'], weights: [{ node: c.lora, value: 0.7 }] });
    assert.equal(c.pos.widgets[0].value, 'girl, new');
    assert.deepEqual(c.lora.widgets.map(widget => widget.value), ['a.safetensors', 0.7, 0.7]);
    assert.deepEqual(c.lora.widgets_values, ['a.safetensors', 0.7, 0.7]);
    assert.equal(c.neg.widgets[0].value, 'blurry', 'the negative prompt is never touched');
    assert.deepEqual(c.steps, ['step'], 'one Ctrl+Z step');
    // Applying again changes nothing: no word twice.
    const again = applyLoraChange(c.app, { target, add: ['new'] });
    assert.equal(again.changed, false);
    assert.equal(c.pos.widgets[0].value, 'girl, new');
    done.undo();
    assert.equal(c.pos.widgets[0].value, 'girl, old');
    assert.deepEqual(c.lora.widgets.map(widget => widget.value), ['a.safetensors', 1, 1]);
    assert.deepEqual(c.steps, ['step', 'step'], 'the undo is a step too');
}
{
    // A write that fails leaves the prompt as it was.
    const c = simple();
    const target = soleTarget(c.graph, c.lora).target;
    c.lora.widgets[1].callback = () => { throw new Error('host hook failed'); };
    assert.throws(() => applyLoraChange(c.app, { target, add: ['new'], weights: [{ node: c.lora, value: 0.5 }] }), /host hook/);
    assert.equal(c.pos.widgets[0].value, 'girl, old');
    assert.deepEqual(c.lora.widgets.map(widget => widget.value), ['a.safetensors', 1, 1]);
    assert.deepEqual(c.steps, []);
}
{
    // A box edited after the preview is edited as it is then.
    const c = simple();
    const target = soleTarget(c.graph, c.lora).target;
    c.pos.widgets[0].value = 'cat, old, new';
    const done = applyLoraChange(c.app, { target, add: ['new'], remove: ['old'] });
    assert.equal(c.pos.widgets[0].value, 'cat, new');
    assert.deepEqual(done.added, []);
}
console.log('lora_words: ok');

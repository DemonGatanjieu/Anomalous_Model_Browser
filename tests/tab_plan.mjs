// What Tab puts beside a node (web/modules/tab_plan.js, and tab_combos.js for the user's own combos): the wires come off the
// canvas, a missing source is made once, where several would do nothing is guessed, and no plan touches the graph.
import assert from 'node:assert/strict';
import { goTogether, isWhole, planCombo, planWhole } from '../web/modules/tab_combos.js';
import { isSampler, planJoin, planLora, planMissing, planStart, plansNext, samplerOf, savedValues, takesClip } from '../web/modules/tab_plan.js';
import { planLoraInsertion } from '../web/modules/graph_splice.js';

const SPECS = {
    CheckpointLoaderSimple: { out: ['MODEL', 'CLIP', 'VAE'], widgets: [['ckpt_name', ['a.safetensors', 'b.safetensors']]] },
    UNETLoader: { out: ['MODEL'], widgets: [['unet_name', ['moss.safetensors', 'other.safetensors']]] },
    CLIPLoader: { out: ['CLIP'] }, VAELoader: { out: ['VAE'], widgets: [['vae_name', ['one.safetensors', 'two.safetensors']]] },
    LoraLoader: { in: [['model', 'MODEL'], ['clip', 'CLIP']], out: ['MODEL', 'CLIP'] },
    LoraLoaderModelOnly: { in: [['model', 'MODEL']], out: ['MODEL'] }, Sharpen: { in: [['image', 'IMAGE']], out: ['IMAGE'] },
    CLIPTextEncode: { in: [['clip', 'CLIP']], out: ['CONDITIONING'] },
    EmptyLatentImage: { out: ['LATENT'], widgets: [['width', 512], ['height', 512]] },
    KSampler: { in: [['model', 'MODEL'], ['positive', 'CONDITIONING'], ['negative', 'CONDITIONING'], ['latent_image', 'LATENT']], out: ['LATENT'] },
    VAEDecode: { in: [['samples', 'LATENT'], ['vae', 'VAE']], out: ['IMAGE'] },
    SaveImage: { in: [['images', 'IMAGE']], out: ['IMAGE'], ends: true }, PreviewImage: { in: [['images', 'IMAGE']], out: [], ends: true },
};
const made = type => !SPECS[type] ? null : {
    constructor: { nodeData: { output_node: SPECS[type].ends, input: { required: Object.fromEntries((SPECS[type].in || []).map(([name, kind]) => [name, [kind]])) } } },
    id: -1, type, title: type, mode: 0, pos: [0, 0], size: [200, 100],
    inputs: (SPECS[type].in || []).map(([name, kind]) => ({ name, type: kind, link: null })),
    outputs: (SPECS[type].out || []).map(kind => ({ name: kind, type: kind, links: [] })),
    widgets: (SPECS[type].widgets || []).map(([name, value]) => (Array.isArray(value)
        ? { name, type: 'combo', value: value[0], options: { values: value } } : { name, type: 'number', value, options: {} })),
};
class Graph {
    constructor() { this._nodes = []; this.links = {}; this.serial = 0; }
    getNodeById(id) { return this._nodes.find(node => node.id === id) || null; }
    getLink(id) { return this.links[id]; }
    add(type, pos = [this._nodes.length * 300, 0]) {
        const node = Object.assign(made(type), { id: this._nodes.length + 1, graph: this, pos });
        this._nodes.push(node);
        return node;
    }
    wire(from, slot, to, name) {
        const id = ++this.serial, target = to.inputs.findIndex(input => input.name === name);
        this.links[id] = { id, origin_id: from.id, origin_slot: slot, target_id: to.id, target_slot: target };
        from.outputs[slot].links.push(id);
        to.inputs[target].link = id;
    }
}
const DATA = {
    after: { LATENT: [{ node: 'VAEDecode', inputs: ['samples'], own: 3 }, { node: 'KSampler', inputs: ['latent_image'], own: 0 }] },
    needs: {
        KSampler: { model: [{ node: 'UNETLoader', type: 'MODEL' }], positive: [{ node: 'CLIPTextEncode', type: 'CONDITIONING' }],
            negative: [{ node: 'CLIPTextEncode', type: 'CONDITIONING' }], latent_image: [{ node: 'EmptyLatentImage', type: 'LATENT' }] },
        CLIPTextEncode: { clip: [{ node: 'CLIPLoader', type: 'CLIP' }] },
        VAEDecode: { vae: [{ node: 'VAELoader', type: 'VAE' }] },
    },
    set: { UNETLoader: ['other.safetensors'], VAELoader: ['gone.safetensors'], EmptyLatentImage: [832, 1216] },
};
const said = plan => plan.wires.map(({ from, slot, to, target }) => `${from.type}${from.graph ? '#' + from.id : ''}.${slot}>${to.type}.${to.inputs[target].name}`).sort();
const types = plan => Object.values(plan.nodes).map(node => node.type).sort();
const frozen = g => JSON.stringify(g._nodes.map(node => [node.id, node.pos, node.inputs, node.outputs, node.widgets])) + JSON.stringify(g.links);

/** A picture workflow up to its sampler, from one checkpoint. */
function started() {
    const g = new Graph();
    const loader = g.add('CheckpointLoaderSimple'), lora = g.add('LoraLoader'), good = g.add('CLIPTextEncode'), bad = g.add('CLIPTextEncode', [600, 300]);
    const latent = g.add('EmptyLatentImage', [600, 600]), sampler = g.add('KSampler', [900, 0]);
    g.wire(loader, 0, lora, 'model'); g.wire(loader, 1, lora, 'clip');
    g.wire(lora, 1, good, 'clip'); g.wire(lora, 1, bad, 'clip');
    g.wire(lora, 0, sampler, 'model'); g.wire(good, 0, sampler, 'positive'); g.wire(bad, 0, sampler, 'negative'); g.wire(latent, 0, sampler, 'latent_image');
    return { g, loader, lora, good, bad, latent, sampler };
}

// A sampler alone: all it needs is made, one CLIP loader for both prompts, the loaders set as the user last had them.
{
    const g = new Graph(), sampler = g.add('KSampler', [2000, 100]), before = frozen(g);
    const plan = planMissing(g, sampler, DATA, made);
    assert.deepEqual(types(plan), ['CLIPLoader', 'CLIPTextEncode', 'CLIPTextEncode', 'EmptyLatentImage', 'UNETLoader']);
    assert.deepEqual(said(plan), ['CLIPLoader.0>CLIPTextEncode.clip', 'CLIPLoader.0>CLIPTextEncode.clip', 'CLIPTextEncode.0>KSampler.negative',
        'CLIPTextEncode.0>KSampler.positive', 'EmptyLatentImage.0>KSampler.latent_image', 'UNETLoader.0>KSampler.model']);
    const valueOf = type => Object.entries(plan.nodes).filter(([, node]) => node.type === type).flatMap(([key]) => plan.values[key].map(([, value]) => value));
    assert.deepEqual(valueOf('UNETLoader'), ['other.safetensors']);
    assert.deepEqual(valueOf('EmptyLatentImage'), [832, 1216]);
    assert.ok(Object.values(plan.spots).every(([x]) => x + 200 < sampler.pos[0]), 'before the node, not over it');
    assert.equal(plan.focus, sampler);
    assert.equal(frozen(g), before, 'nothing on the canvas changed');
}

// The VAE of the checkpoint on the canvas, through no question; the wire comes from the sampler; it stands to the right.
{
    const { g, sampler } = started(), before = frozen(g);
    const [decode, second] = plansNext(g, sampler, DATA, made);
    assert.deepEqual([decode.type, decode.own, second.type], ['VAEDecode', 3, 'KSampler']);
    const plan = decode.plan();
    assert.deepEqual(types(plan), ['VAEDecode']);
    assert.deepEqual(said(plan), ['CheckpointLoaderSimple#1.2>VAEDecode.vae', 'KSampler#6.0>VAEDecode.samples']);
    assert.ok(Object.values(plan.spots)[0][0] > sampler.pos[0] + 200);
    // A second sampler takes the model behind the LoRA and the same prompts, each at its own input.
    assert.deepEqual(said(second.plan()), ['CLIPTextEncode#3.0>KSampler.positive', 'CLIPTextEncode#4.0>KSampler.negative', 'KSampler#6.0>KSampler.latent_image', 'LoraLoader#2.0>KSampler.model']);
    assert.equal(frozen(g), before);
}

// No VAE on the canvas: a loader is made, lower than the wire to the decode; a file that is gone is not written in.
{
    const g = new Graph(), sampler = g.add('KSampler');
    const plan = plansNext(g, sampler, DATA, made)[0].plan();
    assert.deepEqual(types(plan), ['VAEDecode', 'VAELoader']);
    const spot = type => plan.spots[Object.keys(plan.nodes).find(key => plan.nodes[key].type === type)];
    assert.ok(spot('VAELoader')[1] > spot('VAEDecode')[1] + 100 && spot('VAELoader')[0] < spot('VAEDecode')[0]);
    assert.deepEqual(Object.values(plan.values).flat(), []);
}

// Two VAEs that both may be meant: the input stays open and is named.
{
    const g = new Graph(), sampler = g.add('KSampler');
    g.add('VAELoader'); g.add('VAELoader');
    const plan = plansNext(g, sampler, DATA, made)[0].plan();
    assert.deepEqual(types(plan), ['VAEDecode']);
    assert.deepEqual(plan.open.map(item => item.input), ['vae']);
}

// An output that already goes on: what it feeds is not offered again, the rest only when the user does it.
{
    const { g, sampler } = started(), decode = g.add('VAEDecode');
    g.wire(sampler, 0, decode, 'samples');
    assert.deepEqual(plansNext(g, sampler, DATA, made), []);
    const mine = { ...DATA, after: { LATENT: [DATA.after.LATENT[0], { ...DATA.after.LATENT[1], own: 1 }] } };
    assert.deepEqual(plansNext(g, sampler, mine, made).map(row => [row.type, row.busy]), [['KSampler', true]]);
}

// A sampler put on by hand among nodes already there: two prompts nothing took yet pair by title, then by height.
{
    const g = new Graph(), loader = g.add('CheckpointLoaderSimple'), one = g.add('CLIPTextEncode', [300, 0]), two = g.add('CLIPTextEncode', [300, 300]), sampler = g.add('KSampler');
    g.wire(loader, 1, one, 'clip'); g.wire(loader, 1, two, 'clip');
    assert.deepEqual(said(planMissing(g, sampler, DATA, made)).filter(line => line.includes('CLIPText')), ['CLIPTextEncode#2.0>KSampler.positive', 'CLIPTextEncode#3.0>KSampler.negative']);
    one.title = '负面提示词';
    assert.deepEqual(said(planMissing(g, sampler, DATA, made)).filter(line => line.includes('CLIPText')), ['CLIPTextEncode#2.0>KSampler.negative', 'CLIPTextEncode#3.0>KSampler.positive']);
    assert.ok(said(planMissing(g, sampler, DATA, made)).includes('CheckpointLoaderSimple#1.0>KSampler.model'));
}

// A decode waits for the sampler's picture: joined, with its VAE, and nothing new made.
{
    const { g, sampler } = started(), decode = g.add('VAEDecode');
    const plan = planJoin(g, sampler, DATA, made);
    assert.deepEqual([types(plan), said(plan)], [[], ['CheckpointLoaderSimple#1.2>VAEDecode.vae', 'KSampler#6.0>VAEDecode.samples']]);
    assert.equal(plan.focus, decode);
    g.add('VAEDecode');
    assert.equal(planJoin(g, sampler, DATA, made), null, 'two wait: not ours to pick');
}

// A muted node is no source; nothing missing gives no plan; a type ComfyUI lacks gives none either.
{
    const { g, sampler, loader } = started();
    assert.equal(planMissing(g, sampler, DATA, made), null);
    loader.mode = 4;
    assert.deepEqual(types(plansNext(g, sampler, DATA, made)[0].plan()), ['VAEDecode', 'VAELoader']);
    assert.equal(plansNext(g, sampler, { after: { LATENT: [{ node: 'Gone', inputs: ['x'], own: 1 }] } }, made)[0].plan(), null);
}

// The LoRA's place before the sampler: between what is there, those wires replaced.
{
    const { g, sampler, lora } = started(), before = frozen(g);
    const plan = planLora(g, sampler, planLoraInsertion(g, sampler, 'before'), made);
    assert.ok(said(plan).includes(`LoraLoader#${lora.id}.0>LoraLoader.model`) && said(plan).includes('LoraLoader.0>KSampler.model'));
    assert.ok(plan.wires.filter(wire => !wire.from.graph).every(wire => wire.replace));
    assert.equal(frozen(g), before);
}

// The sampler a node belongs to, and values that no longer fit.
{
    const { g, sampler, good, latent, loader } = started(), decode = g.add('VAEDecode'), save = g.add('SaveImage');
    g.wire(sampler, 0, decode, 'samples'); g.wire(decode, 0, save, 'images');
    assert.ok(isSampler(sampler) && !isSampler(decode));
    assert.deepEqual([sampler, save, good, latent, loader].map(node => samplerOf(g, node).side), ['at', 'after', 'before', '', '']);
    assert.deepEqual(savedValues(made('VAELoader'), ['two.safetensors']).map(([, value]) => value), ['two.safetensors']);
    assert.deepEqual([savedValues(made('VAELoader'), ['gone']), savedValues(made('EmptyLatentImage'), [1]), savedValues(made('VAELoader'), undefined)], [[], [], []]);
}

/** A combo as it is kept, with its nodes off the canvas: `nodes` { key: type }, `links` "a.0>b.model", `open` "a.model", `texts` { key: role }. */
function combo(nodes, links, open = [], texts = {}) {
    const off = Object.fromEntries(Object.entries(nodes).map(([key, type]) => [key, made(type)]));
    const socket = (at) => { const [key, name] = at.split('.'); return [off[key], off[key].inputs.findIndex(input => input.name === name), name, key]; };
    const structure = {
        open: open.map((at) => { const [node, index, name, key] = socket(at); return { node: key, name, type: node.inputs[index].type }; }),
        slots: Object.entries(texts).map(([node, role]) => ({ node, kind: 'text', role })),
    };
    const wires = links.map((link) => { const [from, to] = link.split('>'), [key, slot] = from.split('.'), [node, target] = socket(to); return { from: off[key], slot: Number(slot), to: node, target }; });
    return [structure, { nodes: off, wires, spots: Object.fromEntries(Object.keys(nodes).map((key, at) => [key, [at * 250, 0]])) }];
}
const replaced = plan => plan.wires.filter(wire => wire.replace).map(({ to, target }) => `${to.type}#${to.id}.${to.inputs[target].name}`).sort();
const loras = () => combo({ a: 'LoraLoaderModelOnly', b: 'LoraLoaderModelOnly', c: 'LoraLoaderModelOnly' }, ['a.0>b.model', 'b.0>c.model'], ['a.model']);

// Three LoRAs kept as a combo go into the model's line, whole and in their own order: after the loader, or before the sampler.
{
    const g = new Graph(), loader = g.add('UNETLoader'), sampler = g.add('KSampler', [900, 0]);
    g.wire(loader, 0, sampler, 'model');
    const before = frozen(g);
    for (const at of [loader, sampler]) {
        const [structure, group] = loras(), plan = planCombo(g, at, structure, group);
        assert.deepEqual(said(plan), ['LoraLoaderModelOnly.0>KSampler.model', 'LoraLoaderModelOnly.0>LoraLoaderModelOnly.model', 'LoraLoaderModelOnly.0>LoraLoaderModelOnly.model',
            'UNETLoader#1.0>LoraLoaderModelOnly.model']);
        assert.deepEqual(replaced(plan), ['KSampler#2.model']);
        assert.ok(plan.wires.some(wire => wire.from === loader && wire.to === group.nodes.a) && plan.wires.some(wire => wire.from === group.nodes.c && wire.to === sampler));
        assert.deepEqual([plan.focus, plan.values], [group.nodes.c, {}]);
        assert.deepEqual([plan.spots.b[0] - plan.spots.a[0], plan.spots.c[1] - plan.spots.a[1]], [250, 0], 'laid out as it was kept');
    }
    assert.equal(frozen(g), before);
}

// After the LoRA that is there; with a CLIP the prompts go through it too, without one they stay where they are.
{
    const { g, lora, sampler } = started();
    const [structure, group] = loras();
    assert.deepEqual(replaced(planCombo(g, lora, structure, group)), [`KSampler#${sampler.id}.model`]);
    const [both, two] = combo({ a: 'LoraLoader', b: 'LoraLoader' }, ['a.0>b.model', 'a.1>b.clip'], ['a.model', 'a.clip']), plan = planCombo(g, lora, both, two);
    assert.deepEqual(replaced(plan), ['CLIPTextEncode#3.clip', 'CLIPTextEncode#4.clip', `KSampler#${sampler.id}.model`]);
    assert.ok(['0>LoraLoader.model', '1>LoraLoader.clip'].every(wire => said(plan).includes(`LoraLoader#${lora.id}.${wire}`)));
}

// A piece for pictures goes between the decode and the save, from either side; one that ends in a save is a branch of its own.
{
    const g = new Graph(), decode = g.add('VAEDecode'), save = g.add('SaveImage');
    g.wire(decode, 0, save, 'images');
    for (const at of [decode, save]) {
        const plan = planCombo(g, at, ...combo({ a: 'Sharpen', b: 'Sharpen' }, ['a.0>b.image'], ['a.image']));
        assert.deepEqual([said(plan), replaced(plan)], [['Sharpen.0>SaveImage.images', 'Sharpen.0>Sharpen.image', 'VAEDecode#1.0>Sharpen.image'], ['SaveImage#2.images']]);
    }
    const kept = () => combo({ a: 'Sharpen', b: 'SaveImage' }, ['a.0>b.images'], ['a.image']);
    const branch = planCombo(g, decode, ...kept());
    assert.deepEqual([replaced(branch), branch.focus.type], [[], 'SaveImage']);
    assert.equal(planCombo(g, save, ...kept()), null, 'nothing would come back to the save');
    assert.equal(planCombo(g, decode, ...loras()), null, 'a picture is no model');
}

// What a combo of a sampler still needs comes off the canvas; what is not there stays open and is named.
{
    const { g, loader } = started();
    const plan = planCombo(g, loader, ...combo({ s: 'KSampler' }, [], ['s.model', 's.positive', 's.negative', 's.latent_image']));
    assert.ok(said(plan).includes('LoraLoader#2.0>KSampler.model') || said(plan).includes('CheckpointLoaderSimple#1.0>KSampler.model'));
    assert.deepEqual([types(plan), replaced(plan)], [['KSampler'], []]);
}

// Two prompts that wait for nothing feed a sampler, each on its side, and no input that has a wire; a whole workflow is no feed.
{
    const g = new Graph(), sampler = g.add('KSampler');
    const words = () => combo({ t: 'CLIPLoader', n: 'CLIPTextEncode', p: 'CLIPTextEncode' }, ['t.0>n.clip', 't.0>p.clip'], [], { n: 'negative', p: 'positive' });
    const [structure, group] = words(), plan = planCombo(g, sampler, structure, group);
    assert.ok(plan.wires.some(wire => wire.from === group.nodes.p && wire.target === 1) && plan.wires.some(wire => wire.from === group.nodes.n && wire.target === 2));
    assert.deepEqual([plan.focus, isWhole(group)], [sampler, false]);
    assert.equal(planCombo(started().g, started().sampler, ...words()), null);
    const [kept, whole] = combo({ v: 'VAEDecode', s: 'SaveImage', p: 'CLIPTextEncode' }, ['v.0>s.images'], [], { p: 'positive' });
    assert.ok(isWhole(whole) && planCombo(g, sampler, kept, whole) === null);
    assert.equal(planWhole(g, { pos: [0, 0], size: [0, 0] }, kept, whole).focus, whole.nodes.p, 'the prompt to write in');
}

// Base models: SDXL's kin go together, others do not, an unknown one is not ruled out.
assert.deepEqual([goTogether('Illustrious', 'Pony'), goTogether('Anima', 'Anima'), goTogether('Anima', 'SDXL'), goTogether('', 'SDXL')], [true, true, false, true]);

// Which LoRA node Tab shows: as those on the line are; with none there, as the main model has a CLIP or not.
{
    const { g, loader, sampler } = started();
    assert.ok(takesClip(g, loader) && takesClip(g, sampler));
    const bare = new Graph(), unet = bare.add('UNETLoader'), only = bare.add('LoraLoaderModelOnly'), last = bare.add('KSampler');
    assert.equal(takesClip(bare, unet), false);
    bare.wire(unet, 0, only, 'model'); bare.wire(only, 0, last, 'model');
    assert.ok(!takesClip(bare, unet) && !takesClip(bare, last));
}

// A node to begin with, as the user last had it, where the canvas was pressed.
{
    const g = new Graph(), plan = planStart(g, 'UNETLoader', { pos: [500, 300], size: [0, 0] }, DATA, made);
    assert.deepEqual([types(plan), plan.wires, Object.values(plan.values)[0].map(([, value]) => value)], [['UNETLoader'], [], ['other.safetensors']]);
    assert.equal(planStart(g, 'Gone', { pos: [0, 0], size: [0, 0] }, DATA, made), null);
}
console.log('tab_plan ok');

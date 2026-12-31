// What Tab puts at the one socket a wire is being drawn from (web/modules/tab_port.js): that socket alone is asked about, the new
// node's other inputs come off the canvas, it stands where the wire hung unless something is in the way, and no plan touches the graph.
import assert from 'node:assert/strict';
import { validateWires } from '../web/modules/canvas_wiring.js';
import { clearOf, planComboAt, planPieceAt, plansAt, socketSpot } from '../web/modules/tab_port.js';

const SPECS = {
    CheckpointLoaderSimple: { out: ['MODEL', 'CLIP', 'VAE'] }, VAELoader: { out: ['VAE'] }, LoadImage: { out: ['IMAGE'] }, PrimitiveString: { out: ['STRING'] },
    LoraLoaderModelOnly: { in: [['model', 'MODEL']], out: ['MODEL'] },
    CLIPTextEncode: { in: [['clip', 'CLIP'], ['text', 'STRING', true]], out: ['CONDITIONING'] },
    EmptyLatentImage: { out: ['LATENT'] }, VAEEncode: { in: [['pixels', 'IMAGE'], ['vae', 'VAE']], out: ['LATENT'] },
    KSampler: { in: [['model', 'MODEL'], ['positive', 'CONDITIONING'], ['negative', 'CONDITIONING'], ['latent_image', 'LATENT']], out: ['LATENT'] },
    VAEDecode: { in: [['samples', 'LATENT'], ['vae', 'VAE']], out: ['IMAGE'] }, SaveImage: { in: [['images', 'IMAGE']], out: [], ends: true },
};
const made = type => !SPECS[type] ? null : {
    constructor: { nodeData: { output_node: SPECS[type].ends, input: { required: Object.fromEntries((SPECS[type].in || []).map(([name, kind]) => [name, [kind]])) } } },
    id: -1, type, title: type, mode: 0, pos: [0, 0], size: [200, 100],
    inputs: (SPECS[type].in || []).map(([name, kind, box]) => ({ name, type: kind, link: null, ...(box && { widget: { name } }) })),
    outputs: (SPECS[type].out || []).map(kind => ({ name: kind, type: kind, links: [] })),
    widgets: (SPECS[type].in || []).filter(([, , box]) => box).map(([name]) => ({ name, type: 'text', value: '', options: {} })),
};
class Graph {
    constructor() { this._nodes = []; this.links = {}; this.serial = 0; }
    getNodeById(id) { return this._nodes.find(node => node.id === id) || null; }
    getLink(id) { return this.links[id]; }
    add(type, pos) {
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
const NEEDS = { needs: { VAEDecode: { vae: [{ node: 'VAELoader', type: 'VAE' }] }, VAEEncode: { vae: [{ node: 'VAELoader', type: 'VAE' }], pixels: [{ node: 'LoadImage', type: 'IMAGE' }] } } };
const said = plan => plan.wires.map(({ from, to, target }) => `${from.type}${from.graph ? '#' + from.id : ''}>${to.type}${to.graph ? '#' + to.id : ''}.${to.inputs[target].name}`).sort();
const frozen = g => JSON.stringify(g._nodes.map(node => [node.id, node.pos, node.inputs, node.outputs])) + JSON.stringify(g.links);
const box = (node, [x, y]) => [x, y - 30, x + node.size[0], y + node.size[1]];
const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** Whether the plan's nodes cover nothing, each other included. */
function free(g, plan) {
    const all = [...g._nodes.map(node => box(node, node.pos)), ...Object.entries(plan.spots).map(([key, spot]) => box(plan.nodes[key], spot))];
    return all.every((one, at) => all.slice(at + 1).every(other => !meet(one, other)));
}
const spotOf = (plan, node = plan.focus) => plan.spots[Object.keys(plan.nodes).find(key => plan.nodes[key] === node)];

/** Checkpoint, two prompts, latent, sampler, decode, save: every output is taken. */
function picture() {
    const g = new Graph(), loader = g.add('CheckpointLoaderSimple', [0, 0]), good = g.add('CLIPTextEncode', [300, 0]), bad = g.add('CLIPTextEncode', [300, 200]);
    const latent = g.add('EmptyLatentImage', [300, 400]), sampler = g.add('KSampler', [600, 0]), decode = g.add('VAEDecode', [900, 0]), save = g.add('SaveImage', [1200, 0]);
    g.wire(loader, 1, good, 'clip'); g.wire(loader, 1, bad, 'clip'); g.wire(loader, 0, sampler, 'model'); g.wire(good, 0, sampler, 'positive');
    g.wire(bad, 0, sampler, 'negative'); g.wire(latent, 0, sampler, 'latent_image'); g.wire(sampler, 0, decode, 'samples'); g.wire(loader, 2, decode, 'vae'); g.wire(decode, 0, save, 'images');
    return { g, loader, good, bad, sampler, decode, save };
}
const outOf = (node, type, via) => ({ node, slot: node.outputs.findIndex(output => output.type === type), side: 'out', type, via });
const into = (node, name) => { const slot = node.inputs.findIndex(input => input.name === name); return { node, slot, side: 'in', type: node.inputs[slot].type }; };

// A branch off an output that is wired already: at the pointer to the pixel, the VAE from the canvas, no wire there given up.
{
    const { g, sampler } = picture(), before = frozen(g), at = [900, 500];
    const [row] = plansAt(g, outOf(sampler, 'LATENT', 7), [{ node: 'VAEDecode', inputs: ['samples'], own: 1 }], NEEDS, made, at);
    const plan = row.plan();
    assert.deepEqual(said(plan), ['CheckpointLoaderSimple#1>VAEDecode.vae', 'KSampler#5>VAEDecode.samples']);
    assert.deepEqual(plan.wires.map(wire => [wire.via, wire.replace]), [[7, undefined], [undefined, undefined]], 'on from the bend it was taken from');
    const [x, y] = spotOf(plan), [dx, dy] = socketSpot(plan.focus, 0, true);
    assert.deepEqual([x + dx, y + dy], at);
    assert.equal(validateWires(g, plan.wires).length, 2);
    assert.equal(frozen(g), before);
}

// Let hang over a node: moved off it by the nearest side, and no further.
{
    const { g, sampler, decode } = picture(), at = [decode.pos[0] + 20, decode.pos[1] + 60];
    const plan = plansAt(g, outOf(sampler, 'LATENT'), [{ node: 'VAEDecode', inputs: ['samples'] }], NEEDS, made, at)[0].plan();
    assert.ok(free(g, plan));
    const [x, y] = spotOf(plan);
    assert.ok(Math.hypot(x - at[0], y - at[1]) < 200, `${x} ${y}`);
    assert.deepEqual(clearOf([[0, 0, 100, 100]], [[90, 40, 190, 80]]), [30, 0]);
    assert.deepEqual(clearOf([], [[0, 0, 1, 1]]), [0, 0]);
}

// What the canvas lacks is made with it, in a free place of its own; the node itself stays at the pointer.
{
    const g = new Graph(), sampler = g.add('KSampler', [0, 0]), at = [400, 60];
    const plan = plansAt(g, outOf(sampler, 'LATENT'), [{ node: 'VAEDecode', inputs: ['samples'] }], NEEDS, made, at)[0].plan();
    assert.deepEqual(said(plan), ['KSampler#1>VAEDecode.samples', 'VAELoader>VAEDecode.vae']);
    assert.ok(free(g, plan));
    assert.equal(spotOf(plan)[0], at[0]);
}

// From an input: what gives it, its own inputs from the canvas; the node's other empty inputs stay as they are.
{
    const { g, loader } = picture(), other = g.add('KSampler', [600, 600]), at = [500, 640];
    const rows = plansAt(g, into(other, 'negative'), [{ node: 'CLIPTextEncode', type: 'CONDITIONING' }, { node: 'Gone', type: 'CONDITIONING' }], NEEDS, made, at);
    const plan = rows[0].plan();
    assert.deepEqual(said(plan), ['CLIPTextEncode>KSampler#8.negative', `CheckpointLoaderSimple#${loader.id}>CLIPTextEncode.clip`]);
    const [x, y] = spotOf(plan), [dx, dy] = socketSpot(plan.focus, 0, false);
    assert.deepEqual([x + dx, y + dy], at);
    assert.equal(rows[1].plan(), null, 'a node ComfyUI does not have');
    // The picture that comes of this very sampler is no source for it: that would be a loop.
    const { g: chain, sampler, save } = picture();
    chain._nodes.splice(chain._nodes.indexOf(save), 1);
    chain.getNodeById(6).outputs[0].links = [];
    const loop = plansAt(chain, into(sampler, 'latent_image'), [{ node: 'VAEEncode', type: 'LATENT' }], NEEDS, made, [500, 700])[0].plan();
    assert.ok(said(loop).includes('LoadImage>VAEEncode.pixels'), said(loop).join());
    assert.equal(validateWires(chain, loop.wires).length, 3, 'the one there gives way');
}

// A box of a node takes a wire too, when that is what usually goes there.
{
    const g = new Graph(), words = g.add('PrimitiveString', [0, 0]);
    const plan = plansAt(g, outOf(words, 'STRING'), [{ node: 'CLIPTextEncode', inputs: ['text'] }], NEEDS, made, [400, 90])[0].plan();
    assert.deepEqual([said(plan), plan.open.map(item => item.input)], [['PrimitiveString#1>CLIPTextEncode.text'], ['clip']]);
    assert.deepEqual(socketSpot(plan.focus, 1, true), [0, 32]);
}

/** A combo of nodes { key: type }, its wires "a.0>b.name", what waits "b.name", its prompts' sides. */
function combo(nodes, wires, open, sides = {}) {
    const group = { nodes: Object.fromEntries(Object.entries(nodes).map(([key, type]) => [key, made(type)])), spots: Object.fromEntries(Object.keys(nodes).map((key, at) => [key, [at * 260, 0]])) };
    const target = (key, name) => group.nodes[key].inputs.findIndex(input => input.name === name);
    group.wires = wires.map((wire) => { const [from, slot, to, name] = wire.split(/[.>]/); return { from: group.nodes[from], slot: Number(slot), to: group.nodes[to], target: target(to, name) }; });
    return [{ open: open.map((item) => { const [node, name] = item.split('.'); return { node, name, type: group.nodes[node].inputs[target(node, name)].type }; }),
        slots: Object.entries(sides).map(([node, role]) => ({ node, role, kind: 'text' })) }, group];
}

// The user's combos: one that waits for this wire hangs on it as a branch and lets the old ones be; one that gives it feeds the input.
{
    const { g, loader, sampler } = picture(), before = frozen(g);
    const loras = () => combo({ a: 'LoraLoaderModelOnly', b: 'LoraLoaderModelOnly' }, ['a.0>b.model'], ['a.model']);
    const branch = planComboAt(g, outOf(loader, 'MODEL'), ...loras(), [200, 600]);
    assert.deepEqual(said(branch), ['CheckpointLoaderSimple#1>LoraLoaderModelOnly.model', 'LoraLoaderModelOnly>LoraLoaderModelOnly.model']);
    assert.ok(branch.wires.every(wire => !wire.replace) && free(g, branch));
    assert.equal(planComboAt(g, outOf(sampler, 'LATENT'), ...loras(), [200, 600]), null, 'it takes no latent');
    const second = g.add('KSampler', [600, 700]), before2 = frozen(g);
    const line = planComboAt(g, into(second, 'model'), ...loras(), [500, 760]);
    assert.deepEqual(said(line), ['CheckpointLoaderSimple#1>LoraLoaderModelOnly.model', 'LoraLoaderModelOnly>KSampler#8.model', 'LoraLoaderModelOnly>LoraLoaderModelOnly.model']);
    const words = () => combo({ p: 'CLIPTextEncode', n: 'CLIPTextEncode' }, [], ['p.clip', 'n.clip'], { p: 'positive', n: 'negative' });
    const [structure, group] = words(), side = planComboAt(g, into(second, 'negative'), structure, group, [500, 760]);
    assert.ok(side.wires.some(wire => wire.from === group.nodes.n && wire.to === second) && !side.wires.some(wire => wire.from === group.nodes.p));
    assert.equal(planComboAt(g, into(second, 'latent_image'), ...words(), [500, 760]), null);
    assert.equal(planComboAt(g, into(second, 'model'), ...combo({ l: 'CheckpointLoaderSimple', s: 'SaveImage' }, [], []), [500, 760]), null, 'a whole workflow feeds nothing');
    assert.equal(frozen(g), before2);
    assert.notEqual(before, before2);
}

// A ready piece is a branch at the socket it takes its picture from, and none at another.
{
    const { g, decode, sampler } = picture(), encode = made('VAEEncode');
    const plan = { nodes: { e: encode }, spots: { e: [2000, 2000] }, wires: [{ from: decode, slot: 0, to: encode, target: 0 }], values: {}, focus: encode };
    const at = [1000, 500], put = planPieceAt(g, outOf(decode, 'IMAGE'), plan, at);
    assert.deepEqual(spotOf(put).map((value, axis) => value + socketSpot(encode, 0, true)[axis]), at);
    assert.equal(planPieceAt(g, outOf(sampler, 'LATENT'), plan, at), null);
    assert.equal(planPieceAt(g, outOf(decode, 'IMAGE'), { ...plan, wires: [{ ...plan.wires[0], replace: true }] }, at), null, 'it would go in between');
}
console.log('tab_port ok');

// A ready-made block's roles found on the canvas (web/modules/canvas_roles.js): the sampler, its
// decode and save by their sockets, what feeds an input upstream, and nothing guessed.
import assert from 'node:assert/strict';
import { findRoles, firstSampler, latentSize, placeRoles, positiveWords, sizeNode } from '../web/modules/canvas_roles.js';

class Graph {
    constructor() { this._nodes = []; this.links = {}; this.serial = 0; }
    getNodeById(id) { return this._nodes.find(n => String(n.id) === String(id)); }
    getLink(id) { return this.links[id]; }
    node(type, inputs = [], outputs = []) {
        const n = { id: this._nodes.length + 1, type, inputs: inputs.map(([name, kind]) => ({ name, type: kind, link: null })),
            outputs: outputs.map(([name, kind]) => ({ name, type: kind, links: [] })) };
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

function txt2img() {
    const g = new Graph();
    const ckpt = g.node('CheckpointLoaderSimple', [], [['MODEL', 'MODEL'], ['CLIP', 'CLIP'], ['VAE', 'VAE']]);
    const pos = g.node('CLIPTextEncode', [['clip', 'CLIP']], [['CONDITIONING', 'CONDITIONING']]);
    const neg = g.node('CLIPTextEncode', [['clip', 'CLIP']], [['CONDITIONING', 'CONDITIONING']]);
    const empty = g.node('EmptyLatentImage', [], [['LATENT', 'LATENT']]);
    const sampler = g.node('KSampler', [['model', 'MODEL'], ['positive', 'CONDITIONING'], ['negative', 'CONDITIONING'], ['latent_image', 'LATENT']], [['LATENT', 'LATENT']]);
    const decode = g.node('VAEDecode', [['samples', 'LATENT'], ['vae', 'VAE']], [['IMAGE', 'IMAGE']]);
    const save = g.node('SaveImage', [['images', 'IMAGE']], []);
    g.wire(ckpt, 1, pos, 'clip'); g.wire(ckpt, 1, neg, 'clip');
    g.wire(ckpt, 0, sampler, 'model'); g.wire(pos, 0, sampler, 'positive'); g.wire(neg, 0, sampler, 'negative');
    g.wire(empty, 0, sampler, 'latent_image'); g.wire(sampler, 0, decode, 'samples'); g.wire(ckpt, 2, decode, 'vae');
    g.wire(decode, 0, save, 'images');
    return { g, ckpt, pos, neg, sampler, decode, save };
}

// Canvas size belongs to the selected sampler's latent input, including on a multi-pass graph.
{
    const { g, sampler } = txt2img();
    const second = g.node('KSampler', sampler.inputs.map(({ name, type }) => [name, type]));
    const latent = g.node('EmptyLatentImage', [], [['LATENT', 'LATENT']]);
    latent.widgets = [{ name: 'height', value: 640 }, { name: 'width', value: 1152 }];
    g.wire(latent, 0, second, 'latent_image');
    assert.deepEqual(latentSize(g, findRoles(g, second.id).sampler), { width: 1152, height: 640 });
    assert.deepEqual(latentSize(g, findRoles(g, sampler.id).sampler), {});
    latent.widgets[0].value = 9000;
    assert.deepEqual(latentSize(g, second), {});
}

// The roles of a plain text-to-image workflow, and a block's links resolved to canvas nodes.
{
    const { g, ckpt, pos, neg, sampler, decode, save } = txt2img();
    const roles = findRoles(g);
    assert.deepEqual([roles.sampler, roles.decode, roles.save, roles.loader], [sampler, decode, save, ckpt]);
    const placed = placeRoles(g, {
        a: { class_type: 'X', inputs: { model: ['$sampler.model', '*'], clip: ['$sampler.positive.clip', '*'], vae: ['$decode.vae', '*'],
            image: ['$decode', 0], negative: ['$sampler.negative', '*'], steps: 20 }, wire_to: '$save' },
        b: { class_type: 'Y', inputs: { image: ['a', 0] }, wire_to: ['$sampler'] },
    });
    assert.deepEqual(placed.a.inputs, { model: [`#${ckpt.id}`, 0], clip: [`#${ckpt.id}`, 1], vae: [`#${ckpt.id}`, 2],
        image: [`#${decode.id}`, 0], negative: [`#${neg.id}`, 0], steps: 20 }, 'upstream paths end at the feeding output');
    assert.equal(placed.a.wire_to, save.id);
    assert.deepEqual(placed.b, { class_type: 'Y', inputs: { image: ['a', 0] }, wire_to: [sampler.id] }, 'own links untouched');
    assert.ok(pos, 'unused');
    const plain = { a: { class_type: 'X', inputs: { image: ['#3', 0] } } };
    assert.equal(placeRoles(g, plain), plain, 'a group naming no role is passed on as it is');
}

// A chain's next block goes on from the output node it is given, not the one the sampler's decode reaches.
{
    const { g, decode, save } = txt2img();
    const bigger = g.node('ImageScaleBy', [['image', 'IMAGE']], [['IMAGE', 'IMAGE']]);
    const later = g.node('SaveImage', [['images', 'IMAGE']], []);
    g.wire(decode, 0, bigger, 'image'); g.wire(bigger, 0, later, 'images');
    assert.equal(findRoles(g).save, save, 'unasked: the sampler decode\'s own output');
    assert.equal(findRoles(g, null, later.id).save, later);
    const placed = placeRoles(g, { a: { class_type: 'X', inputs: { image: ['$save.images', '*'] } } }, null, later.id);
    assert.deepEqual(placed.a.inputs.image, [`#${bigger.id}`, 0], "the step before's picture");
    assert.throws(() => findRoles(g, null, 999), /No node #999/);
}

// A block's model comes from before a control patch on the sampler's model line: the Tile is that pass's.
{
    const { g, ckpt, sampler } = txt2img();
    const tile = g.node('AnimaLLLiteApply_sdscripts', [['model', 'MODEL'], ['image', 'IMAGE']], [['MODEL', 'MODEL']]);
    const link = sampler.inputs.find(item => item.name === 'model').link;
    delete g.links[link];
    ckpt.outputs[0].links = ckpt.outputs[0].links.filter(id => id !== link);
    sampler.inputs.find(item => item.name === 'model').link = null;
    g.wire(ckpt, 0, tile, 'model'); g.wire(tile, 0, sampler, 'model');
    const placed = placeRoles(g, { a: { class_type: 'X', inputs: { model: ['$sampler.model', '*'], clip: ['$sampler.positive.clip', '*'] } } });
    assert.deepEqual(placed.a.inputs.model, [`#${ckpt.id}`, 0], 'past the LLLite to the plain model');
}

// The loader is past the LoRAs on the model line.
{
    const { g, ckpt, sampler } = txt2img();
    const lora = g.node('LoraLoader', [['model', 'MODEL'], ['clip', 'CLIP']], [['MODEL', 'MODEL'], ['CLIP', 'CLIP']]);
    g.wire(ckpt, 0, lora, 'model');
    g.wire(lora, 0, sampler, 'model');
    assert.equal(findRoles(g).loader, ckpt, 'past the LoRA');
}

// Several samplers: near_node_id picks one, else nothing is guessed; muted ones do not count.
{
    const { g, sampler } = txt2img();
    const other = g.node('KSampler', [['model', 'MODEL'], ['positive', 'CONDITIONING'], ['negative', 'CONDITIONING'], ['latent_image', 'LATENT']], [['LATENT', 'LATENT']]);
    assert.throws(() => findRoles(g), /Several samplers on the canvas \(#5 KSampler, #8 KSampler\): near_node_id/);
    assert.equal(findRoles(g, other.id).sampler, other);
    assert.equal(findRoles(g, other.id).decode, null, 'nothing decodes its latent');
    assert.throws(() => placeRoles(g, { a: { class_type: 'X', inputs: { image: ['$decode', 0] } } }, other.id), /no decode on the canvas/);
    // A draft goes in where the picture begins: the pass on an empty latent, not one that works on its picture.
    assert.equal(firstSampler(g), null, 'two that nothing tells apart');
    g.wire(sampler, 0, other, 'latent_image');
    assert.equal(firstSampler(g), sampler);
    other.mode = 4;
    assert.equal(findRoles(g).sampler, sampler);
}

// An input with nothing wired, and an empty canvas, say so.
{
    const { g, sampler } = txt2img();
    const pos = g.getNodeById(g.links[sampler.inputs[1].link].origin_id);
    delete g.links[pos.inputs[0].link];
    pos.inputs[0].link = null;
    assert.throws(() => placeRoles(g, { a: { class_type: 'X', inputs: { clip: ['$sampler.positive.clip', '*'] } } }),
        /\$sampler.positive.clip: nothing is wired into #2 CLIPTextEncode's clip/);
    assert.throws(() => findRoles(new Graph()), /No sampler \(KSampler\) on the canvas/);
}

// The save past a stitch put in between; a node like the sampler takes its settings, one replacing
// it (and its decode) takes their links in and out too, the links between the two replaced left to the block.
{
    const { g, ckpt, pos, neg, sampler, decode, save } = txt2img();
    const stitch = g.node('InpaintStitchImproved', [['stitcher', 'STITCHER'], ['inpainted_image', 'IMAGE']], [['image', 'IMAGE']]);
    decode.outputs[0].links = [];
    g.wire(decode, 0, stitch, 'inpainted_image');
    g.wire(stitch, 0, save, 'images');
    assert.equal(findRoles(g).save, save, 'the output node, not the stitch');
    assert.deepEqual(placeRoles(g, { a: { class_type: 'X', inputs: { image: ['$save.images', '*'] } } }).a.inputs.image, [`#${stitch.id}`, 0]);
    sampler.widgets = [{ name: 'seed', value: 7 }, { name: 'steps', value: 30 }, { name: 'go', type: 'button' }];
    const placed = placeRoles(g, {
        e: { class_type: 'LanPaint_ImageEncode', inputs: { vae: ['$decode.vae', '*'] } },
        s: { class_type: 'LanPaint_KSampler', replaces: '$sampler', inputs: { latent_image: ['e', 0], denoise: 1 } },
        d: { class_type: 'LanPaint_ImageDecode', replaces: '$decode', inputs: { samples: ['s', 0] } },
        r: { class_type: 'KSampler', like: '$sampler', inputs: { denoise: 0.35 } },
    });
    assert.deepEqual(placed.s, { class_type: 'LanPaint_KSampler', inputs: { latent_image: ['e', 0], denoise: 1 }, carry: { seed: 7, steps: 30 },
        kept: { model: [`#${ckpt.id}`, 0], positive: [`#${pos.id}`, 0], negative: [`#${neg.id}`, 0] }, feeds: [], replaces: sampler.id },
        'the latent it is given, the rest from the old sampler; its only taker is replaced too');
    assert.deepEqual([placed.d.kept, placed.d.feeds, placed.d.replaces],
        [{ vae: [`#${ckpt.id}`, 2] }, [{ output: 'IMAGE', to: stitch.id, input: 'inpainted_image' }], decode.id]);
    assert.deepEqual(placed.r, { class_type: 'KSampler', inputs: { denoise: 0.35 }, carry: { seed: 7, steps: 30 } }, 'like: settings only');
    pos.widgets = [{ name: 'text', value: 'a girl' }];
    assert.deepEqual(placeRoles(g, { p: { class_type: 'CLIPTextEncode', like: '$sampler.positive', inputs: {} } }).p.carry,
        { text: 'a girl' }, 'like a path: the node feeding it');
}

// copy_of the sampler's model line: its loader and LoRAs as new nodes with their settings, a bypassed one and a
// control patch left out, the loader titled; the block links to the copy's last node by its own key.
{
    const { g, ckpt, sampler } = txt2img();
    const lora = g.node('LoraLoader', [['model', 'MODEL'], ['clip', 'CLIP']], [['MODEL', 'MODEL'], ['CLIP', 'CLIP']]);
    const skipped = g.node('LoraLoader', [['model', 'MODEL'], ['clip', 'CLIP']], [['MODEL', 'MODEL'], ['CLIP', 'CLIP']]);
    const tile = g.node('AnimaLLLiteApply_sdscripts', [['model', 'MODEL'], ['image', 'IMAGE']], [['MODEL', 'MODEL']]);
    sampler.inputs[0].link = null;
    ckpt.outputs[0].links = [];
    g.wire(ckpt, 0, lora, 'model'); g.wire(ckpt, 1, lora, 'clip');
    g.wire(lora, 0, skipped, 'model'); g.wire(lora, 1, skipped, 'clip');
    g.wire(skipped, 0, tile, 'model'); g.wire(tile, 0, sampler, 'model');
    skipped.mode = 4;
    ckpt.widgets = [{ name: 'ckpt_name', value: 'base.safetensors' }];
    lora.widgets = [{ name: 'lora_name', value: 'style.safetensors' }, { name: 'strength_model', value: 0.8 }];
    const placed = placeRoles(g, {
        own: { class_type: 'CheckpointLoaderSimple', copy_of: '$sampler.model', _meta: { title: 'Upscale model' }, inputs: {} },
        redraw: { class_type: 'KSampler', inputs: { model: ['own', 0] } },
    });
    assert.deepEqual(Object.keys(placed), ['own_1', 'own', 'redraw']);
    assert.deepEqual(placed.own_1, { class_type: 'CheckpointLoaderSimple', inputs: {}, carry: { ckpt_name: 'base.safetensors' },
        _meta: { title: 'Upscale model' } }, 'the loader, titled, with its file');
    assert.deepEqual(placed.own, { class_type: 'LoraLoader', inputs: { model: ['own_1', 0], clip: [`#${ckpt.id}`, 1] },
        carry: { lora_name: 'style.safetensors', strength_model: 0.8 } }, 'the LoRA on the copy, its clip from the canvas');
    assert.deepEqual(placed.redraw.inputs.model, ['own', 0]);
    g.links = {};
    sampler.inputs[0].link = null;
    assert.throws(() => placeRoles(g, { own: { class_type: 'X', copy_of: '$sampler.model', inputs: {} } }), /nothing is wired/);
}

// A prompt box that sees a draft takes the plain one's place: its clip and its taker, the old words carried.
{
    const { g, ckpt, pos, sampler } = txt2img();
    pos.widgets = [{ name: 'text', value: 'a girl' }];
    const placed = placeRoles(g, { words: { class_type: 'TextEncodeMOSSImageEdit', replaces: '$sampler.positive',
        inputs: { clip: ['$sampler.positive.clip', '*'], edit_format: 'ai-toolkit' } } });
    assert.deepEqual([placed.words.replaces, placed.words.inputs.clip, placed.words.carry], [pos.id, [`#${ckpt.id}`, 1], { text: 'a girl' }]);
    assert.deepEqual(placed.words.feeds, [{ output: 'CONDITIONING', to: sampler.id, input: 'positive' }]);
}

// The node a picture's size is typed into, or a plain no: a wired size, or none to read, is not changed.
{
    const { g, sampler } = txt2img();
    const empty = g._nodes.find(node => node.type === 'EmptyLatentImage');
    assert.throws(() => sizeNode(g, sampler), /set the size to the draft's shape first/);
    empty.widgets = [{ name: 'width', value: 832 }, { name: 'height', value: 1216 }];
    assert.equal(sizeNode(g, sampler), empty);
    empty.inputs.push({ name: 'width', widget: { name: 'width' }, link: 99 });
    assert.throws(() => sizeNode(g, sampler), /Nothing added/);
}

console.log('canvas_roles ok');

{ // The words behind the positive prompt: typed ones only.
    const g = new Graph();
    const text = g.node('CLIPTextEncode', [['clip', 'CLIP'], ['text', 'STRING']], [['CONDITIONING', 'CONDITIONING']]);
    const source = g.node('PrimitiveString', [], [['STRING', 'STRING']]);
    const sampler = g.node('KSampler', [['positive', 'CONDITIONING']]);
    text.widgets = [{ name: 'text', value: 'a girl and a cat' }];
    assert.equal(positiveWords(g, sampler), '', 'nothing wired');
    g.wire(text, 0, sampler, 'positive');
    assert.equal(positiveWords(g, sampler), 'a girl and a cat');
    g.wire(source, 0, text, 'text');
    assert.equal(positiveWords(g, sampler), '', 'a wire brings them');
}

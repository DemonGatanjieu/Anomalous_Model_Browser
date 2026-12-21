/** The two tested control graph shapes, for a skeleton and for a depth map. No traversal past unknown nodes, even when types happen to fit. */
import { linkOf } from './mcp_canvas_brief.js';
import { latentSize, latentSource } from './canvas_roles.js';
import { UNION_TYPE } from './pose_module.js';

const enabled = n => n && (n.mode == null || n.mode === 0);
const control = /controlnet|lllite|ipadapter|t2iadapter/i;
const inputs = ['model', 'positive', 'negative', 'latent_image'];
const field = (n, name) => n.widgets?.find(w => w.name === name)?.value;
const check = (ok, problem = 'structure') => { if (!ok) throw new Error(problem); };
const slot = (node, name) => {
    const index = node.inputs?.findIndex(i => i.name === name);
    check(index >= 0 && node.inputs.filter(i => i.name === name).length === 1);
    return index;
};

function source(g, node, name, type) {
    const target = slot(node, name);
    const input = node.inputs[target];
    const link = input.link == null ? null : linkOf(g, input.link);
    const from = link && g.getNodeById(link.origin_id);
    const output = from?.outputs?.[link.origin_slot];
    check(enabled(from) && link.target_id === node.id && link.target_slot === target && output?.links?.includes(input.link));
    check(input.type === type && output.type === type);
    check(!control.test(from.type), 'controlled');
    return { from, slot:link.origin_slot, to:node, target };
}

function next(g, node, output, name, type) {
    const ids = node.outputs?.[output]?.links;
    check(ids?.length === 1);
    const link = linkOf(g, ids[0]);
    const to = link && g.getNodeById(link.target_id);
    check(enabled(to));
    const edge = source(g, to, name, type);
    check(edge.from === node && edge.slot === output);
    return to;
}

function plain(node, names = []) {
    check(enabled(node) && (node.inputs || []).every(i => i.link == null || names.includes(i.name)));
}

function choice(node, name) {
    const value = field(node, name);
    check(typeof value === 'string' && value.trim(), 'loader');
    return value;
}

function modelPath(g, pin, prompts, vae) {
    let model = pin;
    const adapters = [], seen = new Set();
    while (['LoraLoader', 'LoraLoaderModelOnly'].includes(model.from.type)) {
        const node = model.from;
        check(model.slot === 0 && !seen.has(node));
        seen.add(node);
        choice(node, 'lora_name');
        if (node.type === 'LoraLoader') adapters.push(node);
        plain(node, node.type === 'LoraLoader' ? ['model','clip'] : ['model']);
        model = source(g, node, 'model', 'MODEL');
    }
    const root = model.from;
    const anima = root.type === 'UNETLoader';
    check(model.slot === 0 && (anima || root.type === 'CheckpointLoaderSimple'), 'loader');
    plain(root);
    const clips = prompts.map(p => source(g, p.from, 'clip', 'CLIP'));
    check(clips[0].from === clips[1].from && clips[0].slot === clips[1].slot);
    let clip = clips[0];
    for (const adapter of adapters) {
        check(clip.from === adapter && clip.slot === 1);
        clip = source(g, adapter, 'clip', 'CLIP');
    }
    if (anima) {
        check(clip.from.type === 'CLIPLoader' && clip.slot === 0 && vae.from.type === 'VAELoader' && vae.slot === 0);
        plain(clip.from);
        plain(vae.from);
        choice(clip.from, 'clip_name');
        choice(vae.from, 'vae_name');
    } else {
        check(clip.from === root && clip.slot === 1 && vae.from === root && vae.slot === 2);
    }
    return { loader:root.type, model:choice(root, anima ? 'unet_name' : 'ckpt_name') };
}

/** A near id cannot bypass the one-sampler rule. Only direct, unambiguous text-to-image paths qualify. */
export function poseTarget(g, nearId = null) {
    if (!g) return { problem:'no_graph' };
    const candidates = (g._nodes || []).filter(n => ![2,4].includes(n.mode) &&
        (/sampler/i.test(n.type) || inputs.every(name => n.inputs?.some(i => i.name === name))));
    if (candidates.length !== 1) return { problem:candidates.length ? 'several' : 'no_sampler' };
    const sampler = candidates[0], size = latentSize(g, sampler);
    try {
        check(sampler.type === 'KSampler' && (nearId == null || String(nearId) === String(sampler.id)), 'sampler');
        plain(sampler, inputs);
        const model = source(g, sampler, 'model', 'MODEL');
        const prompts = ['positive','negative'].map(name => source(g, sampler, name, 'CONDITIONING'));
        check(prompts[0].from !== prompts[1].from);
        for (const p of prompts) {
            check(p.from.type === 'CLIPTextEncode' && p.slot === 0);
            plain(p.from, ['clip']);
        }
        const latent = source(g, sampler, 'latent_image', 'LATENT');
        check(latent.from.type === 'EmptyLatentImage' && latent.slot === 0 && size.width && size.height);
        plain(latent.from);
        const decode = next(g, sampler, 0, 'samples', 'LATENT');
        check(decode.type === 'VAEDecode');
        plain(decode, ['samples','vae']);
        const vae = source(g, decode, 'vae', 'VAE');
        const output = next(g, decode, 0, 'images', 'IMAGE');
        check(['SaveImage','PreviewImage'].includes(output.type));
        plain(output, ['images']);
        return { ...size, ...modelPath(g, model, prompts, vae), sampler, modelPin:model, prompts, vae };
    } catch (error) {
        const reason = ['sampler','loader','controlled'].includes(error.message) ? error.message : 'structure';
        return { ...size, problem:reason };
    }
}

/** A sampler pass: a node starting from a latent_image and giving a latent. */
const isPass = n => enabled(n) && n.inputs?.some(i => i.name === 'latent_image') &&
    n.outputs?.some(o => String(o.type).toUpperCase() === 'LATENT');

/** The sampler passes a node's output reaches downstream, through whatever it feeds, never past a pass. */
function steered(g, start) {
    const found = new Set(), seen = new Set([start]);
    let wave = [start];
    for (let depth = 0; depth < 12 && wave.length; depth++) {
        const next = [];
        for (const node of wave) for (const output of node.outputs || []) for (const id of output.links || []) {
            const to = g.getNodeById(linkOf(g, id)?.target_id);
            if (!to || seen.has(to) || to.mode === 2) continue;
            seen.add(to);
            if (isPass(to)) found.add(to);
            else next.push(to);
        }
        wave = next;
    }
    return [...found];
}

/**
 * The size a pose follows on this canvas (ui_pose_size.js, "follow canvas"): of the sampler the pose picture in
 * use steers (`posed`, its Load Image), else of the first pass, the samplers starting from an empty picture (a
 * second pass works on the first one's picture), when they agree on one. {width, height} or {}.
 */
export function poseCanvasSize(g, posed = null) {
    if (!g) return {};
    const near = posed ? steered(g, posed) : [];
    const sized = (near.length ? near : (g._nodes || []).filter(isPass)).map(n => latentSource(g, n)).filter(s => s.width);
    const fewest = Math.min(...sized.map(s => s.passes));
    const sizes = new Set(sized.filter(s => s.passes === fewest).map(s => `${s.width}x${s.height}`));
    if (sizes.size !== 1) return {};
    const [width, height] = [...sizes][0].split('x').map(Number);
    return { width, height };
}

const same = (a,b) => a.from === b.from && a.to === b.to && a.slot === b.slot && a.target === b.target;
const matches = (g, p) => {
    const id = p.to.inputs[p.target]?.link;
    const link = id == null ? null : linkOf(g, id);
    return link && link.origin_id === p.from.id && link.origin_slot === p.slot &&
        link.target_id === p.to.id && link.target_slot === p.target && p.from.outputs[p.slot]?.links?.includes(id);
};

/** Independently derive every allowed edge, then audit the actual graph inside applyWires' rollback boundary. */
export function poseAudit(g, target, family, built, wires, kind = 'pose') {
    const {sampler, modelPin, prompts, vae, loader} = target;
    const {reference, steer, controlnet, union_type:union} = built.made;
    const anima = family === 'Anima';
    const expect = ok => { if (!ok) throw new Error('Pose control wiring could not be verified.'); };
    expect(!target.problem && ['SDXL','SD 1.5','Anima'].includes(family) && anima === (loader === 'UNETLoader'));
    expect(reference?.type === 'LoadImage' && Object.keys(built.made).length === (anima ? 2 : union ? 4 : 3));
    const edges = [];
    const add = (from, output, to, name, type) => {
        const target = slot(to, name);
        expect(from.outputs?.[output]?.type === type && to.inputs[target].type === type);
        edges.push({from, slot:output, to, target});
    };
    add(reference, 0, steer, 'image', 'IMAGE');
    if (anima) {
        expect(steer.type === 'AnimaLLLiteApply_sdscripts');
        add(modelPin.from, modelPin.slot, steer, 'model', 'MODEL');
        add(steer, 0, sampler, 'model', 'MODEL');
    } else {
        expect(steer.type === 'ControlNetApplyAdvanced' && controlnet?.type === 'ControlNetLoader');
        if (union) {
            expect(family === 'SDXL' && union.type === 'SetUnionControlNetType');
            expect(built.plans.union_type.some(([w,v]) => w.name === 'type' && v === UNION_TYPE[kind]));
            add(controlnet, 0, union, 'control_net', 'CONTROL_NET');
        }
        add(union || controlnet, 0, steer, 'control_net', 'CONTROL_NET');
        add(vae.from, vae.slot, steer, 'vae', 'VAE');
        ['positive','negative'].forEach((name,i) => {
            add(prompts[i].from, prompts[i].slot, steer, name, 'CONDITIONING');
            add(steer, i, sampler, name, 'CONDITIONING');
        });
    }
    expect(edges.length === wires.length && edges.every(edge => wires.some(w => same(edge,w))));
    const unchanged = (g._nodes || []).flatMap(node => (node.inputs || [])
        .filter(input => !edges.some(p => p.to === node && node.inputs[p.target] === input))
        .map(input => [input,input.link]));
    return () => {
        expect(edges.every(p => matches(g,p)) && unchanged.every(([input,id]) => input.link === id));
        for (const [key,node] of Object.entries(built.made)) {
            expect(enabled(node) && g.getNodeById(node.id) === node);
            expect(built.plans[key].every(([widget,value]) => widget.value === value));
        }
    };
}

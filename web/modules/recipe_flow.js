/**
 * A saved workflow's flow, read from its serialized graph alone (no page, no canvas), its subgraphs
 * opened first (workflow_graph.js). Its stages: one per sampler in the order they run (a sampler
 * fed, through any nodes, by another runs after it; workflow_stages.js, as Current node reads
 * them), each with the nodes it rests on (not through its prompts, but with the control models and
 * guidance in them), the model file it is fed, its steps or the part of a split it runs, its
 * redraw strength, CFG, guidance and sampler, an enlargement before it, and whether it runs (a
 * split's empty part is skipped, a bypassed or muted sampler is off). A split sampler (Flux, Wan,
 * Qwen: SamplerCustomAdvanced with a guider, a scheduler and a sampler pick) is read through those
 * nodes. Its parts around the stages: the model files and LoRAs the stages are fed (each row of a
 * Power Lora Loader that is on), the control models patched in (a Tile LLLite, a ControlNet) and the
 * picture nodes after the samplers (a colour match), each with the stages it feeds and whether it is
 * used. Its saves, and for a video its frames, frame rate and length where the graph says them. A
 * value wired in from somewhere that is not a plain number (a switch, a sum) is not known and left
 * out, never guessed. And which nodes two saved workflows set differently, and which stages that
 * changes. The parts laid in lanes over the stages they feed (flowLanes) are what ui_recipe_flow.js
 * draws. Widget names come from ComfyUI's node types when there are some (`names` stands in for them
 * in tests).
 */

import { flattenWorkflow } from './workflow_graph.js';
import { isSampler, loadedMedia, modelChain, runsSampler, samplingStages, topology, wiredValue } from './workflow_stages.js';

const CONTROL = /lllite|controlnet|t2iadapter|ipadapter/i;
const VIDEO_SAVE = /SaveVideo|SaveWEBM|SaveAnimated|VideoCombine/i;
const SAVE = /^(SaveImage|PreviewImage)|save|VideoCombine/i;
// not a step of its own after the samplers: decoding, wiring, logic, batching, comparing
const PLUMBING = /^(Reroute|Primitive|Note|MarkdownNote)|Decode|Encode|Switch|Loop|Batch|Trim|Slice|ImageSize|Compare/i;
const OUT_3D = /^(MESH|VOXEL|FILE_3D|GAUSSIAN|SPLAT|POINT)/;
const SIGMA_LIST = /^\s*-?(?:\d+\.?\d*|\.\d+)(?:\s*,\s*-?(?:\d+\.?\d*|\.\d+))+\s*,?\s*$/; // "1., 0.99, 0.5, 0"
const LOADER_VALUE = /\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i;
const CONDITIONING = new Set(['positive', 'negative', 'conditioning']);
const CONTROL_VALUES = new Set(['fixed', 'increment', 'decrement', 'randomize']); // a seed's "after run" choice
const FRAMES = ['length', 'frames', 'num_frames', 'video_frames', 'frame_count'];
const RATES = ['fps', 'frame_rate'];
const namesCache = new Map();

/** A node type's widget names in order (ComfyUI's own), to read a saved node's values by name. */
function widgetNames(type) {
    if (!namesCache.has(type)) {
        let names = [];
        try {
            names = (globalThis.LiteGraph?.createNode?.(type)?.widgets || []).map(widget => widget.name || '');
        } catch (_) { /* a node type that cannot be made off the canvas: its values stay unnamed */ }
        namesCache.set(type, names);
    }
    return namesCache.get(type);
}

const inputs = node => node.inputs || [];
const input = (node, name) => inputs(node).find(port => port.name === name);
const valuesOf = node => (Array.isArray(node?.widgets_values) ? node.widgets_values : Object.values(node?.widgets_values || {}));
const isOff = node => node.mode === 2 || node.mode === 4;
const fileOf = node => valuesOf(node).find(value => typeof value === 'string' && LOADER_VALUE.test(value)) || '';
const finite = value => (Number.isFinite(value) ? value : undefined);
const makesPicture = node => !Array.isArray(node.outputs) || node.outputs.some(port => port.type === 'IMAGE'); // outputs: [] is an end, a viewer

const NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'];
/** A stage's number as it is drawn. */
export const stageMark = n => NUMBERS[n - 1] || String(n);

/** A model file's name without its folders and extension. */
export const shortName = file => String(file).split(/[\\/]/).pop().replace(LOADER_VALUE, '');

/** Two saved values alike (a seed's after-run choice is never a change). */
export const sameValue = (a, b) => CONTROL_VALUES.has(a) || JSON.stringify(a) === JSON.stringify(b);

/** A saved node's values by name: [{name, value}] (an unnamed one by its place). */
export function nodeValues(node, names = widgetNames) {
    const known = names(node?.type);
    return valuesOf(node).map((value, at) => ({ name: known[at] || `#${at + 1}`, value }));
}

/**
 * The saved workflow as lookups: nodes by id (subgraphs opened), each input's source node, each
 * node's users, and `value(node, name)`: a widget's value, the one wired in when it is (null when
 * that is not known), undefined when the node has no such widget.
 */
function graphOf(workflow, names) {
    const flat = flattenWorkflow(workflow || {});
    const g = topology(flat);
    g.links = flat.links || [];
    g.names = names;
    g.value = (node, name) => {
        const wired = wiredValue(g, node, name);
        if (wired) return wired.known ? wired.value : null;
        const at = names(node.type).indexOf(name);
        return at >= 0 ? valuesOf(node)[at] : undefined;
    };
    g.users = new Map();
    for (const node of g.nodes.values()) {
        for (const port of inputs(node)) {
            const source = g.from(port);
            if (source) g.users.set(String(source.id), [...(g.users.get(String(source.id)) || []), node]);
        }
    }
    return g;
}

/** The node a sampler's guider comes from (a split sampler's), or null. */
const guiderOf = (g, sampler) => g.from(input(sampler, 'guider'));

/** Feeder ids, stopping at prompts (the sampler's and its guider's) and earlier samplers. */
function feeders(g, node) {
    const seen = new Set();
    const guider = guiderOf(g, node);
    const walk = (current) => {
        for (const port of inputs(current)) {
            if ((current === node || current === guider) && (CONDITIONING.has(port.name) || port.type === 'CONDITIONING')) continue;
            const source = g.from(port);
            const key = source && String(source.id);
            if (!source || seen.has(key) || isSampler(source)) continue;
            seen.add(key);
            walk(source);
        }
    };
    walk(node);
    return seen;
}

/**
 * The nodes in a sampler's prompts worth a stage (a ControlNet with its loader, a guidance value), not
 * up through the text encoders; and `reference`, what a loaded picture (video, sound) is to its
 * prompts when one is wired into them other than through a control (an edit or reference model's).
 */
function promptNodes(g, sampler) {
    const seen = new Set();
    let reference = '';
    const walk = (current, viaControl) => {
        for (const port of inputs(current)) {
            if (current === sampler ? !CONDITIONING.has(port.name) && port.name !== 'guider' : port.name === 'clip' || port.name === 'model') continue;
            const source = g.from(port);
            const key = source && String(source.id);
            if (!source || seen.has(key) || isSampler(source)) continue;
            seen.add(key);
            const through = viaControl || CONTROL.test(current.type);
            if (!through) reference ||= loadedMedia(source);
            walk(source, through);
        }
    };
    walk(sampler, false);
    const nodes = [...seen].map(id => g.nodes.get(id));
    return {
        ids: seen,
        controls: nodes.filter(node => CONTROL.test(node.type)),
        guidance: nodes.filter(node => !isOff(node) && g.names(node.type).includes('guidance')),
        reference,
    };
}

/** The steps a hand-written list of sigmas makes (one fewer than its values), or 0. */
function listedSteps(g, node) {
    const named = g.value(node, 'sigmas');
    const text = named === undefined ? valuesOf(node).find(value => typeof value === 'string' && SIGMA_LIST.test(value)) : named;
    return typeof text === 'string' && SIGMA_LIST.test(text) ? text.split(',').filter(item => item.trim()).length - 1 : 0;
}

/** steps, denoise and the split of a sampler's sigmas: followed from its scheduler (or a list of sigmas), through any SplitSigmas. */
function sigmasOf(g, sampler) {
    let port = input(sampler, 'sigmas');
    let split = null;
    for (let hop = 0; port && hop < 8; hop += 1) {
        const source = g.from(port);
        if (!source) return {};
        const listed = listedSteps(g, source);
        if (/SplitSigmas/i.test(source.type)) {
            const step = g.value(source, 'step');
            split = Number.isFinite(step) && g.slotOf(port) != null ? { step, high: g.slotOf(port) === 0 } : { unknown: true };
        } else if (listed) {
            return { steps: listed, split };
        } else if (!g.names(source.type).includes('steps') && input(source, 'sigmas')?.link != null) {
            split = split || { unknown: true }; // a node that changes the sigmas in a way not read here
        } else {
            return { steps: g.value(source, 'steps'), denoise: g.value(source, 'denoise'), split };
        }
        port = input(source, 'sigmas');
    }
    return {};
}

/** What a sampler runs with: { steps, window ([from, to] of a split, or null), unknownSplit, denoise, cfg, guidance, sampler }. */
function settingsOf(g, node, guidance) {
    const own = name => g.value(node, name);
    const sigmas = input(node, 'sigmas') ? sigmasOf(g, node) : {};
    const guider = guiderOf(g, node);
    // its own widget when it has one (null: wired in, not known), else what its sigmas or guider say
    const pick = (name, elsewhere, none) => {
        const value = own(name);
        return finite(value !== undefined ? value : elsewhere !== undefined ? elsewhere : none);
    };
    const steps = pick('steps', sigmas.steps);
    let window = null;
    let unknownSplit = Boolean(sigmas.split?.unknown);
    const start = own('start_at_step');
    if (start !== undefined) {
        const wiredEnd = own('end_at_step');
        const end = wiredEnd === undefined ? steps : wiredEnd; // null: wired in, not known
        if ([start, end, steps].every(Number.isFinite)) window = [start, Math.min(end, steps)];
        else unknownSplit = true;
    } else if (sigmas.split?.step !== undefined && steps !== undefined) {
        window = sigmas.split.high ? [0, Math.min(sigmas.split.step, steps)] : [Math.min(sigmas.split.step, steps), steps];
    }
    const levels = guidance.map(item => g.value(item, 'guidance')).filter(Number.isFinite);
    return {
        steps, window, unknownSplit,
        denoise: pick('denoise', sigmas.denoise, 1),
        cfg: pick('cfg', guider ? g.value(guider, 'cfg') : undefined),
        guidance: levels.length && levels.every(level => level === levels[0]) ? levels[0] : undefined,
        sampler: own('sampler_name') ?? (g.from(input(node, 'sampler')) ? g.value(g.from(input(node, 'sampler')), 'sampler_name') : undefined) ?? undefined,
    };
}

/** A control node's model file: its own, or its control loader's (a ControlNet loader, ComfyUI's ModelPatchLoader). */
const controlFile = (g, node) => fileOf(node)
    || fileOf(inputs(node).map(g.from).find(source => source && (/ModelPatchLoader/i.test(source.type) || CONTROL.test(source.type)) && fileOf(source)));

/** The first value of widgets `names` found going up from `start` over its inputs (`via` the inputs to follow). */
function above(g, start, names, via, hops = 6) {
    const seen = new Set();
    let level = [start];
    for (let hop = 0; hop <= hops && level.length; hop += 1) {
        const nextLevel = [];
        for (const node of level) {
            if (seen.has(node)) continue;
            seen.add(node);
            for (const name of names) {
                const value = g.value(node, name);
                if (Number.isFinite(value)) return value;
            }
            for (const port of inputs(node)) if (via(port)) nextLevel.push(g.from(port));
        }
        level = nextLevel.filter(Boolean);
    }
    return undefined;
}

/** A video's facts the graph states: { saves, frames, fps, seconds }, each left out when not known; null for pictures. */
function videoOf(g, stages) {
    const saves = [...g.nodes.values()].filter(node => VIDEO_SAVE.test(node.type) && !isOff(node));
    const first = stages[0] && g.nodes.get(stages[0].sampler);
    const frames = first ? above(g, first, FRAMES, port => /latent|samples|image/i.test(port.name) || port.type === 'LATENT') : undefined;
    if (!saves.length && frames === undefined) return null;
    const fps = saves.map(save => above(g, save, RATES, () => true, 4)).find(Number.isFinite);
    const seconds = frames !== undefined && fps ? Math.round((frames / fps) * 10) / 10 : undefined;
    return { saves: saves.length, frames, fps, seconds };
}

/** What the flow puts out, by what its saves take in: 'video' (as videoOf), '3d' (a mesh), 'audio', else 'picture'. */
function mediaOf(g, video) {
    if (video) return 'video';
    const types = [...g.nodes.values()].filter(node => SAVE.test(node.type) && !isOff(node))
        .flatMap(node => inputs(node).filter(port => port.link != null).map(port => String(port.type)));
    return types.some(type => OUT_3D.test(type)) ? '3d' : types.includes('AUDIO') ? 'audio' : 'picture';
}

/**
 * The flow of `workflow`: { stages, parts, saves, video, media, nodes }. stages: [{n, kind (base |
 * continue | upscale), sampler, state (run | skipped | off), nodes (ids it rests on), model (its file),
 * steps, window ([from, to] of a split, or null), denoise, cfg, guidance, samplerName, upscale, input
 * (a loaded picture, video or sound it starts from), reference (one wired into its prompts)}] in the
 * order they run. parts: [{kind (model | lora | control | post), ids, file, name, strength,
 * stages (the numbers it feeds), on (used)}], one per file and strength. saves: the save nodes that
 * run. video: as videoOf; media: as mediaOf. nodes: every node by id, subgraphs opened (inner ids "outer:inner"); links: their wires.
 */
export function readFlow(workflow, names = widgetNames) {
    const g = graphOf(workflow, names);
    const samplers = [...g.nodes.values()].filter(isSampler);
    const fed = new Map(samplers.map(node => [String(node.id), feeders(g, node)]));
    const parts = new Map();
    const add = (kind, id, n, file = '', strength = undefined) => {
        const node = g.nodes.get(id);
        const key = `${kind}|${file || id}|${strength ?? ''}`;
        const part = parts.get(key) || { kind, ids: [], file, name: file ? shortName(file) : node.title || node.type, strength, stages: [], off: [] };
        if (!part.ids.includes(id)) part.ids.push(id);
        if (isOff(node)) part.off.push(id);
        if (n && !part.stages.includes(n)) part.stages.push(n);
        parts.set(key, part);
    };
    const stages = samplingStages(g).map(({ node, kind, upscale, input: from }, at) => {
        const key = String(node.id);
        const n = at + 1;
        const chain = modelChain(g, node);
        const prompted = promptNodes(g, node);
        const settings = settingsOf(g, node, prompted.guidance);
        if (chain.loader) add('model', String(chain.loader.id), n, chain.file);
        for (const row of chain.loras) add('lora', String(row.node.id), n, row.file, row.strength);
        for (const control of [...chain.patches, ...prompted.controls.filter(item => inputs(item).some(port => port.link != null))]) {
            add('control', String(control.id), n, controlFile(g, control), finite(g.value(control, 'strength')));
        }
        const { steps, window, denoise, cfg, guidance, sampler: samplerName, unknownSplit } = settings;
        return {
            n, sampler: key, kind,
            state: isOff(node) ? 'off' : (!runsSampler(node) || window && window[0] >= window[1]) ? 'skipped' : 'run',
            nodes: new Set([key, ...fed.get(key), ...prompted.controls.map(item => String(item.id)), ...prompted.guidance.map(item => String(item.id))]),
            parameterNodes: new Set([key, ...fed.get(key), ...prompted.ids]),
            model: chain.file, steps, window, unknownSplit, denoise, cfg, guidance, samplerName,
            upscale: upscale ? finite(g.value(upscale, 'scale_by')) || true : null,
            input: from, reference: prompted.reference,
        };
    });
    // the picture nodes after the samplers: not a stage's, not decoding or saving
    const staged = new Set(stages.flatMap(stage => [...stage.nodes]));
    const after = new Set();
    const forward = (node) => {
        for (const user of g.users.get(String(node.id)) || []) {
            const key = String(user.id);
            if (after.has(key) || staged.has(key) || isSampler(user)) continue;
            after.add(key);
            if (!PLUMBING.test(user.type) && !SAVE.test(user.type) && !user.held && makesPicture(user)) add('post', key, null);
            forward(user);
        }
    };
    samplers.forEach(forward);
    const running = new Set(stages.filter(stage => stage.state === 'run').map(stage => stage.n));
    const video = videoOf(g, stages);
    return {
        stages,
        parts: [...parts.values()].map(({ off, ...part }) => ({
            ...part, on: off.length < part.ids.length && (part.kind === 'post' || part.stages.some(n => running.has(n))),
        })),
        saves: [...g.nodes.values()].filter(node => SAVE.test(node.type) && !isOff(node)).length,
        video,
        media: mediaOf(g, video),
        nodes: g.nodes,
        links: g.links,
    };
}

/** The node ids whose values differ between saved workflows `a` and `b` (a seed's after-run choice aside; inside subgraphs too). */
export function changedNodes(a, b) {
    const others = new Map((flattenWorkflow(b || {}).nodes || []).map(node => [String(node.id), node]));
    const changed = new Set();
    for (const node of flattenWorkflow(a || {}).nodes || []) {
        const other = others.get(String(node.id));
        if (!other) continue;
        const mine = valuesOf(node);
        const theirs = valuesOf(other);
        if (mine.length !== theirs.length || mine.some((value, at) => !sameValue(value, theirs[at]))) changed.add(String(node.id));
    }
    return changed;
}

/**
 * The stage numbers of `stages` a preset changes from `base` (the workflow's own stages): run
 * there and not here or the other way round, or running with one of its nodes `changed`. A stage
 * left unrun in both is no change, whatever feeds it.
 */
export const touched = (stages, changed, base) => stages.filter((stage) => {
    const before = base.find(item => item.sampler === stage.sampler);
    return !before || before.state !== stage.state || (stage.state === 'run' && [...(stage.parameterNodes || stage.nodes)].some(id => changed.has(id)));
}).map(stage => stage.n);

const LANES = ['model', 'lora', 'control'];

/** Stage numbers as runs of neighbours: [[from, to], …]. */
const runsOf = numbers => [...numbers].sort((a, b) => a - b).reduce((runs, n) => {
    const last = runs[runs.length - 1];
    if (last && last[1] === n - 1) last[1] = n;
    else runs.push([n, n]);
    return runs;
}, []);

/**
 * The parts of `flow` laid over its stages: one lane per kind (model files, LoRAs, control models),
 * each in as few rows as fit, a part as one bar per run of neighbouring stages it feeds.
 * [{kind, rows: [[{part, from, to}]]}], kinds without parts left out.
 */
export function flowLanes(flow) {
    return LANES.map((kind) => {
        const rows = [];
        for (const part of flow.parts.filter(item => item.kind === kind && item.stages.length)) {
            const bars = runsOf(part.stages).map(([from, to]) => ({ part, from, to }));
            const fits = row => bars.every(bar => row.every(other => bar.to < other.from || bar.from > other.to));
            const row = rows.find(fits);
            if (row) row.push(...bars);
            else rows.push(bars);
        }
        return { kind, rows: rows.map(row => row.sort((a, b) => a.from - b.from)) };
    }).filter(lane => lane.rows.length);
}

/** Whether node `id` is used in `flow`: the sampler of a stage that runs, or in a part used. */
export const usedIn = (flow, id) => flow.stages.some(stage => stage.sampler === id && stage.state === 'run')
    || flow.parts.some(part => part.on && part.ids.includes(id));

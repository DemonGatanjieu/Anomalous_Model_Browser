/**
 * The graph facts the workflow diagram (recipe_flow.js) and Current node (node_context.js) share:
 * which nodes sample and whether they run, the graph's wiring, the sampling stages in data-flow
 * order, a linked value read back to where it is set, and the model chain a node is fed (the model
 * file, the LoRAs with their strengths, the patches on the way). api/node_context.py mirrors the
 * stages and the chain for saved values.
 */
export const active = node => node.mode !== 2 && node.mode !== 4;
const ports = node => Array.isArray(node.inputs) ? node.inputs : [];
export function isSampler(node) {
    const names = ports(node).map(port => port.name);
    return /^(?:KSampler(?:Advanced)?$|SamplerCustom|FaceDetailer)/.test(node.type)
        || (names.includes('model') && names.some(n => n === 'positive' || n === 'conditioning') && names.some(n => /^latent/.test(n)));
}
/** A native split with an empty step window contributes no sampling pass (one wired in from elsewhere is not known to be empty). */
export function runsSampler(node) {
    if (!active(node)) return false;
    if (node.type !== 'KSamplerAdvanced') return true;
    const wired = name => ports(node).some(port => port.link != null && (port.widget?.name === name || port.name === name));
    if (['steps', 'start_at_step', 'end_at_step'].some(wired)) return true;
    const raw = node.widgets_values || {};
    const offset = Array.isArray(raw) && raw.length === 10 ? 1 : 0;
    const [steps, start, end] = Array.isArray(raw) ? [raw[2 + offset], raw[6 + offset], raw[7 + offset]]
        : [raw.steps, raw.start_at_step, raw.end_at_step];
    return ![steps, start, end].every(Number.isFinite) || start < Math.min(steps, end);
}
export function topology(workflow) {
    const nodes = new Map((workflow.nodes || []).map(node => [String(node.id), node]));
    const origins = new Map((workflow.links || []).filter(Boolean).map(link => Array.isArray(link)
        ? [String(link[0]), [String(link[1]), link[2]]] : [String(link.id), [String(link.origin_id), link.origin_slot]]));
    const from = port => port?.link == null ? null : nodes.get(origins.get(String(port.link))?.[0]) || null;
    /** The output slot of its source that `port` is wired to. */
    const slotOf = port => (port?.link == null ? null : origins.get(String(port.link))?.[1] ?? null);
    const parents = node => ports(node).flatMap(port => {
        const source = from(port);
        return source ? [[port.name || '', source, port.type]] : [];
    });
    return { nodes, parents, from, slotOf };
}

/** Node ids in the order they were made ("12" before "9:3" before "12:1"; numbers by value). */
export const byId = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

export const mediaInput = (name, type) => ['LATENT', 'IMAGE', 'VIDEO', 'AUDIO'].includes(type) || /latent|samples|image|pixels|video|audio/.test(name);
export const UPSCALE = /upscale|upsampl|scaleby|imagescale/i;

/** What a loader brings in: 'video', 'audio' or 'picture' (a Load… node with such an output that runs), else ''. */
export function loadedMedia(node) {
    if (!active(node) || !/load/i.test(node.type)) return '';
    const types = (node.outputs || []).map(port => port.type);
    if (types.includes('VIDEO') || /video/i.test(node.type) && types.includes('IMAGE')) return 'video';
    return types.includes('AUDIO') ? 'audio' : types.includes('IMAGE') ? 'picture' : '';
}

/**
 * Only the incoming picture/latent path makes a sampler a later stage. Model and prompt branches may
 * be shared. A stage that starts from a loaded picture, video or sound on that path (encoded, or put
 * into the latent) has it as `input`.
 */
export function samplingStages({ nodes, parents }) {
    const stages = [...nodes.values()].filter(isSampler).map(node => {
        const before = new Set(), dependencies = new Set();
        const visited = new Set();
        let upscale = null;
        let input = '';
        const stack = parents(node).filter(([name, , type]) => mediaInput(name, type)).map(([, source]) => source);
        while (stack.length) {
            const source = stack.pop();
            if (visited.has(source) || source === node) continue;
            visited.add(source);
            if (isSampler(source)) dependencies.add(source);
            if (isSampler(source) && runsSampler(source)) { before.add(source); continue; }
            if (active(source) && UPSCALE.test(source.type)) upscale ||= source;
            input ||= loadedMedia(source);
            for (const [name, parent, type] of parents(source)) {
                if (mediaInput(name, type) || /^Reroute(?:$| \(rgthree\)$)/i.test(source.type)) stack.push(parent);
            }
        }
        return { node, dependencies, upscale, input, kind: before.size ? (upscale ? 'upscale' : 'continue') : 'base' };
    });
    const pending = new Set(stages);
    const done = new Set();
    const ordered = [];
    while (pending.size) {
        const ready = [...pending].filter(s => [...s.dependencies].every(parent => done.has(parent)))
            .sort((a, b) => byId(a.node.id, b.node.id));
        if (!ready.length) { // cyclic dependencies have no defensible stage
            ordered.push(...[...pending].map(stage => ({ ...stage, kind: '' })));
            break;
        }
        for (const stage of ready) {
            pending.delete(stage);
            done.add(stage.node);
            ordered.push(stage);
        }
    }
    return ordered;
}

const REROUTE = /^Reroute(?:$| \(rgthree\)$)/i;
const PRIMITIVE = /^Primitive/;
export const isModelFile = value => typeof value === 'string' && /\.(?:safetensors|gguf|ckpt|pt|pth|bin|sft)$/i.test(value);
/** A node that loads a main model (not a reroute or Primitive passing one on). */
export const isMainLoader = node => !REROUTE.test(node.type) && !PRIMITIVE.test(node.type)
    && (/(?:unet|checkpoint|diffusionmodel).*load|load.*(?:unet|checkpoint|diffusionmodel)/i.test(node.type)
    || node.outputs?.some(p => p.type === 'MODEL') && !node.inputs?.some(p => p.name === 'model' || p.type === 'MODEL'));
const promptNode = node => /textencode|text.?encode|prompt|string|primitive/i.test(node.type);
const CONTROL = /lllite|controlnet|t2iadapter|ipadapter/i;
const valuesOf = node => (Array.isArray(node?.widgets_values) ? node.widgets_values : Object.values(node?.widgets_values || {}));

/**
 * Where widget `name` of `node` takes its value from, when it is wired in: { known, value }. A
 * Primitive node (through reroutes, and switches set to a known side) gives its value, or the one
 * wired into its own widget (a subgraph's input reaching a Primitive inside it); anything
 * else (a sum, a switch set from elsewhere) is not known. Not wired in: null, and the node's own
 * value counts.
 */
export function wiredValue(graph, node, name, depth = 0) {
    const port = ports(node).find(item => item.link != null && (item.widget?.name === name || item.name === name));
    if (!port) return null;
    let source = graph.from(port);
    for (let hop = 0; source && hop < 8; hop += 1) {
        const through = REROUTE.test(source.type) ? ports(source)[0] : depth < 4 && switchedPort(graph, source, depth + 1);
        if (!through) break;
        source = graph.from(through);
    }
    if (!source || !PRIMITIVE.test(source.type)) return { known: false, value: undefined };
    const fed = depth < 4 && ports(source).find(item => item.link != null && item.widget);
    if (fed) return wiredValue(graph, source, fed.widget.name, depth + 1);
    if (valuesOf(source).length) return { known: true, value: valuesOf(source)[0] };
    return { known: false, value: undefined };
}

/** The input a switch (ComfyUI's Switch) passes on, when the side it is set to is known; else null. */
export function switchedPort(graph, node, depth = 0) {
    if (node?.type !== 'ComfySwitchNode') return null;
    const wired = wiredValue(graph, node, 'switch', depth);
    const on = wired ? wired.value : valuesOf(node)[0];
    if (typeof on !== 'boolean') return null;
    return ports(node).find(port => port.name === (on ? 'on_true' : 'on_false')) || null;
}

/** The model file a loader loads: one wired in from a Primitive node, else its own. */
export function loaderFile(graph, node) {
    for (const port of ports(node)) {
        if (port.link == null || !port.widget) continue;
        const wired = wiredValue(graph, node, port.widget.name);
        if (wired?.known && isModelFile(wired.value)) return wired.value;
    }
    return valuesOf(node).find(isModelFile) || '';
}

/** A LoRA node's LoRAs that are on: [{file, strength}] (Power Lora Loader rows that are on, else its first file). */
export function loraRows(node) {
    const values = valuesOf(node);
    if (node.type === 'Power Lora Loader (rgthree)') {
        return values.filter(row => row && typeof row === 'object' && row.on !== false && isModelFile(row.lora))
            .map(row => ({ file: row.lora, strength: Number.isFinite(row.strength) ? row.strength : undefined }));
    }
    const at = values.findIndex(isModelFile);
    if (at < 0) return [];
    const strength = values[at + 1];
    return [{ file: values[at], strength: Number.isFinite(strength) ? strength : undefined }];
}

/** The main loaders upstream of `start` over model wires, when the chain cannot tell one path. */
function modelLoadersAbove(graph, start) {
    const found = new Set();
    const seen = new Set();
    const stack = [start];
    while (stack.length && seen.size < 200) {
        const node = stack.pop();
        if (seen.has(node)) continue;
        seen.add(node);
        if (node !== start && active(node) && isMainLoader(node)) { found.add(node); continue; }
        for (const [name, parent, type] of graph.parents(node)) if (type === 'MODEL' || name === 'model') stack.push(parent);
    }
    return [...found];
}

/**
 * The model chain `start` is fed: { loader (the main loader node or null), file, loras [{node, file,
 * strength}], patches (control nodes on the model wire), fork }. Followed up the model and guider
 * wires, through reroutes, switches set to a known side and, for a prompt, its clip; bypassed nodes
 * pass through. Where the wire splits in a way not known (a switch set from elsewhere), the LoRAs
 * stop and the model is the one loader above, if there is just one (`fork` true).
 */
export function modelChain(graph, start) {
    const out = { loader: null, file: '', loras: [], patches: [], fork: false };
    const seen = new Set();
    let node = start;
    while (node && !seen.has(node)) {
        seen.add(node);
        if (active(node)) {
            if (node.type === 'Power Lora Loader (rgthree)' || /lora/i.test(node.type)) {
                for (const row of loraRows(node)) out.loras.push({ node, ...row });
            } else if (CONTROL.test(node.type)) out.patches.push(node);
            else if (isMainLoader(node)) {
                Object.assign(out, { loader: node, file: loaderFile(graph, node) });
                return out;
            }
        }
        const chosen = switchedPort(graph, node);
        if (chosen) {
            node = graph.from(chosen);
            continue;
        }
        const candidates = graph.parents(node).filter(([name]) => ['model', 'guider'].includes(name)
            || REROUTE.test(node.type) || (promptNode(node) && name === 'clip'));
        if (candidates.length === 1) {
            node = candidates[0][1];
            continue;
        }
        const loaders = modelLoadersAbove(graph, node);
        if (loaders.length === 1) Object.assign(out, { loader: loaders[0], file: loaderFile(graph, loaders[0]), fork: true });
        return out;
    }
    return out;
}

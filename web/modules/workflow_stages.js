/** Active sampling stages in data-flow order. The workflow diagram and Current node share this traversal. */
export const active = node => node.mode !== 2 && node.mode !== 4;
const ports = node => Array.isArray(node.inputs) ? node.inputs : [];
export function isSampler(node) {
    const names = ports(node).map(port => port.name);
    return /^(?:KSampler(?:Advanced)?$|SamplerCustom|FaceDetailer)/.test(node.type)
        || (names.includes('model') && names.some(n => n === 'positive' || n === 'conditioning') && names.some(n => /^latent/.test(n)));
}
/** A native split with an empty step window contributes no sampling pass. */
export function runsSampler(node) {
    if (!active(node)) return false;
    if (node.type !== 'KSamplerAdvanced') return true;
    const raw = node.widgets_values || {};
    const offset = Array.isArray(raw) && raw.length === 10 ? 1 : 0;
    const [steps, start, end] = Array.isArray(raw) ? [raw[2 + offset], raw[6 + offset], raw[7 + offset]]
        : [raw.steps, raw.start_at_step, raw.end_at_step];
    return ![steps, start, end].every(Number.isFinite) || start < Math.min(steps, end);
}
export function topology(workflow) {
    const nodes = new Map((workflow.nodes || []).map(node => [String(node.id), node]));
    const origins = new Map((workflow.links || []).map(link => Array.isArray(link)
        ? [String(link[0]), String(link[1])] : [String(link.id), String(link.origin_id)]));
    const from = port => port?.link == null ? null : nodes.get(origins.get(String(port.link))) || null;
    const parents = node => ports(node).flatMap(port => {
        const source = from(port);
        return source ? [[port.name || '', source, port.type]] : [];
    });
    return { nodes, parents, from };
}

export const mediaInput = (name, type) => type === 'LATENT' || type === 'IMAGE' || /latent|samples|image|pixels/.test(name);
/** Only the incoming picture/latent path makes a sampler a later stage. Model and prompt branches may be shared. */
export function samplingStages({ nodes, parents }) {
    const stages = [...nodes.values()].filter(isSampler).map(node => {
        const before = new Set(), dependencies = new Set();
        const visited = new Set();
        let upscale = null;
        const stack = parents(node).filter(([name, , type]) => mediaInput(name, type)).map(([, source]) => source);
        while (stack.length) {
            const source = stack.pop();
            if (visited.has(source) || source === node) continue;
            visited.add(source);
            if (isSampler(source)) dependencies.add(source);
            if (isSampler(source) && runsSampler(source)) { before.add(source); continue; }
            if (active(source) && /upscale|scaleby|imagescale/i.test(source.type)) upscale ||= source;
            for (const [name, parent, type] of parents(source)) {
                if (mediaInput(name, type) || /^Reroute(?:$| \(rgthree\)$)/i.test(source.type)) stack.push(parent);
            }
        }
        return { node, dependencies, upscale, kind: before.size ? (upscale ? 'upscale' : 'continue') : 'base' };
    });
    const pending = new Set(stages);
    const done = new Set();
    const ordered = [];
    while (pending.size) {
        const ready = [...pending].filter(s => [...s.dependencies].every(parent => done.has(parent)))
            .sort((a, b) => Number(a.node.id) - Number(b.node.id));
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

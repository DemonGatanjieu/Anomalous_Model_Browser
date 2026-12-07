/** Facts about a node's original graph and the small set of cross-type writes Current node supports. */
import { active, isSampler, mediaInput, runsSampler, samplingStages, topology } from './workflow_stages.js';
import { indexedModel, modelRelation, valueLabel } from './model_names.js';
import { translate as t } from './locales.js';

const fastName = /(?:^|[^a-z0-9])(?:lightning|turbo|lcm|dmd2|hyper|pcm|schnell|accvid|lightx2v|distill(?:ed|ation)?)(?=$|[^a-z0-9])/i;
const unique = values => [...new Set(values)];
const common = (values, unknown) => values.length && values.every(v => v === values[0]) ? values[0] : unknown;
const mainLoader = node => /(?:unet|checkpoint|diffusionmodel).*load|load.*(?:unet|checkpoint|diffusionmodel)/i.test(node.type)
    || node.outputs?.some(p => p.type === 'MODEL') && !node.inputs?.some(p => p.name === 'model');
const file = value => typeof value === 'string' && /\.(?:safetensors|gguf|ckpt|pt|pth|bin|sft)$/i.test(value);
const promptNode = node => /textencode|text.?encode|prompt|string|primitive/i.test(node.type);
const roleName = name => name === 'positive' || name === 'negative';

function chainFacts(graph, start) {
    let node = start;
    const seen = new Set();
    const loras = [];
    let model = '';
    while (node && !seen.has(node)) {
        seen.add(node);
        const values = Object.values(node.widgets_values || {});
        if (active(node)) {
            if (node.type === 'Power Lora Loader (rgthree)') {
                for (const row of values) if (row?.on !== false && file(row?.lora)) loras.push(row.lora);
            } else if (['LoraLoader', 'LoraLoaderModelOnly'].includes(node.type)) {
                if (file(values[0])) loras.push(values[0]);
            } else if (mainLoader(node)) {
                model = values.find(file) || '';
                break;
            }
        }
        const candidates = graph.parents(node).filter(([name]) => ['model', 'guider'].includes(name)
            || /^Reroute(?:$| \(rgthree\)$)/i.test(node.type) || (promptNode(node) && name === 'clip'));
        node = candidates.length === 1 ? candidates[0][1] : null;
    }
    const fast = loras.some(path => fastName.test(path.split(/[\\/]/).pop()));
    return { model, loras: unique(loras), fastLora: fast || (model ? false : null) };
}

/** Ports, never titles or prompt text, establish a prompt's polarity. Stop at the preceding sampling pass. */
function membership(graph, sampler, target) {
    const stack = [[sampler, '']];
    const visited = new Set();
    const roles = new Set();
    let found = false;
    while (stack.length) {
        const [node, role] = stack.pop();
        const key = JSON.stringify([node.id, role]);
        if (visited.has(key)) continue;
        visited.add(key);
        if (node === target) {
            found = true;
            if (role && promptNode(node)) roles.add(role);
            continue;
        }
        for (const [name, parent, type] of graph.parents(node)) {
            if (isSampler(node) && !runsSampler(node) && !mediaInput(name, type)) continue;
            if ((isSampler(parent) && runsSampler(parent)) || (role && roleName(name) && name !== role)) continue;
            const carried = roleName(name) ? name : /^(clip|model|vae|control_net|image|pixels)$/.test(name) ? '' : role;
            stack.push([parent, carried]);
        }
    }
    return { found, roles: [...roles] };
}

export function readCanvasNodeContext(canvas, selected) {
    const snapshot = canvas?.serialize?.() || (Array.isArray(canvas?.nodes) ? canvas : null);
    const graph = topology(snapshot || { nodes: [selected.serialize?.() || { ...selected,
        widgets_values: selected.widgets_values || selected.widgets?.map(w => w.value) }] });
    const node = graph.nodes.get(String(selected.id));
    if (!node) return {};
    const stages = samplingStages(graph).filter(s => runsSampler(s.node) && s.kind && graph.parents(s.node).length);
    const matches = [];
    stages.forEach(({ node: sampler, kind }, i) => {
        const { found, roles } = membership(graph, sampler, node);
        if (found && active(node) && (!isSampler(node) || runsSampler(node))) matches.push({ kind, index: i + 1, roles, ...chainFacts(graph, sampler) });
    });
    const facts = chainFacts(graph, node);
    if (['LoraLoader', 'LoraLoaderModelOnly'].includes(node.type)) {
        const own = node.widgets_values?.lora_name ?? node.widgets_values?.[0];
        if (file(own)) facts.loadedModel = own;
    }
    const roles = unique(matches.flatMap(s => s.roles));
    const stageKinds = unique(matches.map(s => s.kind));
    if (matches.length) {
        if (!mainLoader(node)) facts.model = common(matches.map(s => s.model), '');
        facts.loras = matches[0].loras.filter(path => matches.every(s => s.loras.includes(path)));
        facts.fastLora = common(matches.map(s => s.fastLora), null);
    }
    return { ...facts, stage: matches.length > 1 ? 'shared' : stageKinds[0] || '',
        ...(matches.length > 1 ? { stageKinds } : {}),
        ...(matches.length && stages.length > 1 ? { stageCount: stages.length, ...(matches.length === 1 ? { stageIndex: matches[0].index } : {}) } : {}),
        promptRole: roles.length > 1 ? 'both' : roles[0] || '', sampler: isSampler(node) };
}

const baseOf = (index, file) => {
    const model = indexedModel(index, file);
    return model?.base || model?.base_guess || '';
};
function stageLabel(ctx, sampling = false) {
    if (!ctx.stage) return '';
    const label = t((sampling && ctx.stage !== 'shared' ? 'nodeCtxSample_' : 'nodeCtxStage_') + ctx.stage);
    return ctx.stageIndex > 1 ? t('nodeCtxNumber', { n: ctx.stageIndex, label }) : label;
}
export function describeCurrentNode(ctx, index) {
    const base = baseOf(index, ctx.model);
    const name = ctx.model && valueLabel(index, ctx.model);
    return [ctx.promptRole && t('nodeCtxRole_' + ctx.promptRole), stageLabel(ctx, ctx.sampler),
        base && name && name !== base ? t('nodeCtxModel', { base, name }) : name || base,
        ctx.fastLora && t('nodeCtxFast')].filter(Boolean).join(' · ');
}

export function evaluateContextFit(current = {}, entry = {}, index, node) {
    const reasons = [], messages = [];
    const conflict = (kind, message) => { reasons.push(kind); messages.push(message); };
    const relation = [modelRelation(index, current.model, entry.model), modelRelation(index, current.loadedModel, entry.loadedModel)]
        .find(r => r.kind === 'otherBase');
    if (relation) conflict('base', t('currentNodeCrossBase', relation));
    const kinds = ctx => ctx.stage === 'shared' ? ctx.stageKinds || [] : ctx.stage ? [ctx.stage] : [];
    const a = kinds(current), b = kinds(entry);
    if (a.length && b.length && !a.some(kind => b.includes(kind))) conflict('stage', t('nodeCtxOtherStage', { stage: stageLabel(entry) }));
    if (isSampler(node) && typeof current.fastLora === 'boolean' && typeof entry.fastLora === 'boolean'
        && current.fastLora !== entry.fastLora) conflict('fast', t(entry.fastLora ? 'nodeCtxOriginallyFast' : 'nodeCtxOriginallyPlain'));
    if (roleName(current.promptRole) && roleName(entry.promptRole) && current.promptRole !== entry.promptRole)
        conflict('role', t('nodeCtxOriginal', { info: t('nodeCtxRole_' + entry.promptRole) }));
    const base = baseOf(index, current.model);
    const sameBaseStage = base && base.toLowerCase() === baseOf(index, entry.model).toLowerCase() && a.some(kind => b.includes(kind));
    const rank = sameBaseStage ? (indexedModel(index, current.model) === indexedModel(index, entry.model) ? 2 : 1) : 0;
    return { tier: reasons.length ? 'other' : 'fit', reasons, summary: messages[0] || '', rank };
}

export function describeEntryContext(current, entry = {}, index, sourceType, currentType) {
    if (sourceType && sourceType !== currentType) return t('nodeCtxExtracted', { type: sourceType });
    const info = [stageLabel(entry), entry.model && !mainLoader({ type: currentType }) && valueLabel(index, entry.model)].filter(Boolean).join(' · ');
    return info ? t('nodeCtxOriginal', { info }) : '';
}

export function factualParamNote(node, rows, current) {
    const row = name => rows.find(r => node.widgets?.[r.index]?.name === name);
    const denoise = row('denoise');
    if (isSampler(node) && current.stage === 'base' && denoise?.from >= 0.9 && denoise.to <= 0.65) return t('nodeCtxRedraw');
    if (isSampler(node) && current.fastLora === false && row('steps')?.to <= 12 && row('cfg')?.to <= 2) return t('nodeCtxLow');
    const dtype = row('weight_dtype');
    return dtype?.status === 'change' && /^fp8_/i.test(dtype.to) ? t('nodeCtxFp8') : '';
}

export function compatibleValues(target, source, named, boxes) {
    const types = [target, source];
    const fields = types.every(type => ['KSampler', 'KSamplerAdvanced'].includes(type))
        ? ['steps', 'cfg', 'sampler_name', 'scheduler']
        : types.every(type => ['LoraLoader', 'LoraLoaderModelOnly'].includes(type)) ? ['lora_name', 'strength_model'] : [];
    return boxes.map(name => fields.includes(name) ? named?.[name] : undefined);
}

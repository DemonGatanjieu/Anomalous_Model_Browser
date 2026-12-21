/** Local model preferences and the only node shapes allowed in a detached pose or depth module. */
const STORES = { pose: 'anomalous_pose_controls_v1', depth: 'anomalous_depth_controls_v1' };
/** What a union ControlNet is told to follow, for each kind of control picture. */
export const UNION_TYPE = Object.freeze({ pose: 'openpose', depth: 'depth' });
/** The file name AMB gives every control picture it renders, by kind. */
const PICTURE = { pose: /^amb_pose_[a-f0-9]{32}\.png$/, depth: /^amb_depth_[a-f0-9]{32}\.png$/ };
const FAMILIES = ['SDXL', 'SD 1.5', 'Anima'];
/** The saved key of "the pose image only", a choice like any model. */
const IMAGE = 'image-only';
/** How many recent models recentModules gives. */
export const RECENT = 3;

function read(storage, kind) {
    try {
        const saved = JSON.parse((storage || globalThis.localStorage).getItem(STORES[kind]));
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
    } catch { /* storage disabled or invalid */ }
    return {};
}

/** Saved as soon as it is chosen: a model's key, or the image only for `null`. Never guess a replacement for a missing key. */
export function rememberModule(choice, family, storage, kind = 'pose') {
    const next = read(storage, kind);
    const key = choice ? choice.key : IMAGE;
    next.last = key;
    const group = choice?.family || family;
    if (FAMILIES.includes(group)) next[group] = key;
    if (choice) next.recent = [key, ...(Array.isArray(next.recent) ? next.recent : []).filter(item => item !== key)].slice(0, 8);
    try { (storage || globalThis.localStorage).setItem(STORES[kind], JSON.stringify(next)); }
    catch { /* placement still works without persistent storage */ }
}

export function preferredModule(choices, family, storage, kind = 'pose') {
    const saved = read(storage, kind);
    const key = saved[family || 'last'];
    if (key === IMAGE) return { choice: undefined, missing: false };
    if (typeof key === 'string') {
        const choice = choices.find(row => row.key === key);
        return { choice, missing: !choice };
    }
    // Nothing chosen yet for this base: its first verified model, which the Control chip shows before anything is placed.
    const choice = family ? choices.find(row => row.family === family && row.verified) : undefined;
    return { choice, missing: false };
}

/** Models picked or placed lately, newest first, that are still here; at most `RECENT`. */
export function recentModules(choices, storage, kind = 'pose') {
    const saved = read(storage, kind).recent;
    const keys = Array.isArray(saved) ? saved : [];
    return keys.map(key => choices.find(row => row.key === key)).filter(Boolean).slice(0, RECENT);
}

/**
 * A control model's two lines, from its [name, version]: the name first and the version under it; the version first
 * only when another model here has the same name (a series such as "ControlNetXL (CNXL)"), so the line that tells
 * them apart is never the one cut short. `names`: every model's name here, this one's included.
 */
export function moduleLines([name, version = ''], names = []) {
    const series = Boolean(version) && names.filter(item => item === name).length > 1;
    return series ? [version, name] : [name, version];
}

/** A single active model loader is a hint even on an otherwise unsupported workflow. */
export function moduleLoader(graph, target) {
    if (target?.model && target.loader) return {loader:target.loader, model:target.model};
    const fields = {CheckpointLoaderSimple:'ckpt_name', UNETLoader:'unet_name'};
    const loaders = (graph?._nodes || []).filter(n => !n.mode && Object.hasOwn(fields,n.type));
    if (loaders.length !== 1) return {};
    const node = loaders[0], field = fields[node.type];
    if (node.inputs?.some(i => i.name === field && i.link != null)) return {};
    const model = node.widgets?.find(w => w.name === field)?.value;
    return typeof model === 'string' && model ? {loader:node.type, model} : {};
}

export function moduleCount(kind) {
    return kind === 'anima' ? 2 : kind === 'union' ? 4 : 3;
}

/** No roles, external links, substitutions or arbitrary node types. `wanted`: the kind of control picture. */
export function validPoseModule(nodes, choice, wanted = 'pose') {
    const anima = choice.kind === 'anima', union = choice.kind === 'union';
    const types = {reference:'LoadImage', steer:anima ? 'AnimaLLLiteApply_sdscripts' : 'ControlNetApplyAdvanced'};
    if (!anima) types.controlnet = 'ControlNetLoader';
    if (union) types.union_type = 'SetUnionControlNetType';
    if (!nodes || Object.keys(nodes).length !== Object.keys(types).length) return false;
    const links = { 'steer.image':'reference' };
    if (!anima) links['steer.control_net'] = union ? 'union_type' : 'controlnet';
    if (union) links['union_type.control_net'] = 'controlnet';
    for (const [key,type] of Object.entries(types)) {
        const spec = nodes[key];
        if (spec?.class_type !== type || !spec.inputs || Object.keys(spec).some(k => !['class_type','inputs'].includes(k))) return false;
        for (const [field,value] of Object.entries(spec.inputs)) {
            if (!Array.isArray(value)) continue;
            const input = key + '.' + field;
            if (value.length !== 2 || links[input] !== value[0] || value[1] !== 0) return false;
            delete links[input];
        }
    }
    const model = anima ? nodes.steer.inputs.lllite_name : nodes.controlnet.inputs.control_net_name;
    return !Object.keys(links).length && model === choice.model &&
        (!union || nodes.union_type.inputs.type === UNION_TYPE[wanted]) &&
        PICTURE[wanted].test(nodes.reference.inputs.image);
}

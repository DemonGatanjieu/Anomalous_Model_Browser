/**
 * What a canvas node already read out of a picture: the skeleton a pose node reported, or the picture a depth node sent
 * to a preview. Read from app.nodeOutputs, so nothing runs again. No page, no server: the tests ask with plain objects.
 */

const POSE = new Set(['DWPreprocessor', 'OpenposePreprocessor']);
/** A depth reader of any pack: "depth" in a type that prepares pictures, or a depth model's own node. */
const DEPTH = /depth.*(preprocessor|map|anything|estimat)|(midas|zoe|leres|marigold|metric3d).*depth/i;
const NOT_DEPTH = /controlnet|load|apply|model|save|preview/i;
const VIEWS = new Set(['PreviewImage', 'SaveImage']);
const ROLES = new Set([2, 4]); // muted, bypassed

const typeOf = node => String(node?.comfyClass || node?.type || '');

/** "pose", "depth" or null: what `node` reads out of a picture. */
export function readerKind(node) {
    const type = typeOf(node);
    if (POSE.has(type)) return 'pose';
    return DEPTH.test(type) && !NOT_DEPTH.test(type) && node.outputs?.some(output => output.type === 'IMAGE') ? 'depth' : null;
}

/** ComfyUI keeps a node's last result under its id, in a subgraph under "<subgraph id>:<node id>". */
function resultOf(node, outputs) {
    return outputs?.[`${node.graph?.id}:${node.id}`] || outputs?.[String(node.id)] || null;
}

const picture = item => item?.filename && { type: item.type || 'output', image: [item.subfolder, item.filename].filter(Boolean).join('/') };

function targets(node) {
    const links = node.graph?.links;
    const linkOf = id => (typeof links?.get === 'function' ? links.get(id) : links?.[id]) || node.graph?.getLink?.(id);
    return (node.outputs || []).filter(output => output.type === 'IMAGE').flatMap(output => output.links || [])
        .map(id => node.graph?.getNodeById?.(linkOf(id)?.target_id)).filter(Boolean);
}

/** The picture on its way into `node`: the Load Image it starts from, {type, image}, or null. */
export function sourceOf(node, seen = new Set()) {
    if (!node || seen.has(node) || seen.size > 60) return null;
    seen.add(node);
    if (typeOf(node) === 'LoadImage') return loadedPicture(node);
    const links = node.graph?.links;
    for (const input of node.inputs || []) {
        if (input.type !== 'IMAGE' || input.link == null) continue;
        const link = (typeof links?.get === 'function' ? links.get(input.link) : links?.[input.link]) || node.graph?.getLink?.(input.link);
        const found = sourceOf(node.graph?.getNodeById?.(link?.origin_id), seen);
        if (found) return found;
    }
    return null;
}

/** The picture a Load Image shows, {type, image}, or null when it is none AMB can read. */
export function loadedPicture(node) {
    if (typeOf(node) !== 'LoadImage' || node.inputs?.some(input => input.name === 'image' && input.link != null)) return null;
    const value = node.widgets?.find(widget => widget.name === 'image')?.value;
    const [, image, type = 'input'] = /^(.+?)(?: \[(input|output|temp)\])?$/.exec(typeof value === 'string' ? value : '') || [];
    return image && isPicture(image) ? { type, image: image.replace(/\\/g, '/') } : null;
}

export const isPicture = name => /\.(png|jpe?g|webp|bmp)$/i.test(String(name));

/**
 * What `node` read on its last run: {kind, openpose_json?, image?, source?}, or null when it has not run since the page
 * opened, or is a depth node with no preview to read from.
 */
export function readyResult(node, outputs) {
    const kind = readerKind(node);
    if (!kind) return null;
    const answer = { kind };
    const json = kind === 'pose' && resultOf(node, outputs)?.openpose_json?.[0];
    if (typeof json === 'string' && json) answer.openpose_json = json;
    const view = targets(node).filter(item => VIEWS.has(typeOf(item)) && !ROLES.has(item.mode))
        .map(item => resultOf(item, outputs)?.images?.[0]).find(Boolean);
    const image = picture(view);
    if (image) answer.image = image;
    if (!answer.openpose_json && !image) return null;
    const source = sourceOf(node);
    if (source) answer.source = source;
    return answer;
}

/**
 * What a picture's pixels (RGBA, a small copy) look like already: a "pose" is mostly black with bright colour on it, a
 * "depth" map is grey throughout and not flat. Null for an ordinary picture.
 */
export function controlLook(data) {
    let dark = 0, coloured = 0, grey = 0, low = 255, high = 0;
    const count = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
        const most = Math.max(data[i], data[i + 1], data[i + 2]), least = Math.min(data[i], data[i + 1], data[i + 2]);
        if (most < 24) dark++;
        else if (most - least > 70) coloured++;
        if (most - least < 10) grey++;
        low = Math.min(low, most);
        high = Math.max(high, most);
    }
    if (dark / count > .6 && coloured / count > .002 && (dark + coloured) / count > .85) return 'pose';
    return grey / count > .985 && high - low > 40 ? 'depth' : null;
}

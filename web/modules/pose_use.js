/**
 * What the pose library's one button does on the canvas as it is, and where a new piece goes. No page, no
 * server: ui_pose_actions.js asks, the tests ask with plain node objects.
 *
 * - swap:   a pose picture is already in use (a Load Image holding one of AMB's pose pictures, feeding
 *           something): the new pose goes into that same node, wires untouched.
 * - wire:   a plain text-to-image canvas and a control model for its base: auto-wire the control group.
 * - module: a control model but a canvas AMB cannot wire: the group goes beside the workflow, to connect.
 * - image:  "pose image only" chosen, or no control model here: the picture alone goes beside the workflow.
 */

/** The file name AMB gives every pose picture it renders, and every depth map. */
export const POSE_PICTURE = /^amb_pose_[a-f0-9]{32}\.png$/;
const PICTURES = { pose: POSE_PICTURE, depth: /^amb_depth_[a-f0-9]{32}\.png$/, draft: /^amb_draft_[a-f0-9]{32}\.png$/ };

const fed = node => node.inputs?.some(input => input.name === 'image' && input.link != null);
/** The picture a Load Image has picked. */
export const pictureOf = node => String(node.widgets?.find(w => w.name === 'image')?.value || '').replace(/ \[input\]$/, '');

/** Whether `node` is a Load Image with a skeleton picture of AMB's typed in, no link feeding it. */
export const posePlacedIn = node => node.type === 'LoadImage' && !fed(node) && POSE_PICTURE.test(pictureOf(node));

/** Pictures of `kind` ("pose", "depth" or "draft") in use, newest first: typed into a Load Image (no link feeds it) that feeds another node. */
export function posesInUse(g, kind = 'pose') {
    return (g?._nodes || []).filter(node => node.type === 'LoadImage' && ![2, 4].includes(node.mode)
        && !fed(node)
        && PICTURES[kind].test(pictureOf(node))
        && node.outputs?.some(output => output.links?.length))
        .sort((a, b) => Number(b.id) - Number(a.id));
}

/** Of several in use, the one picked on the canvas (`picked`: the ids of what is selected), else the newest. */
export function poseToSwap(g, picked = new Set(), kind = 'pose') {
    const all = posesInUse(g, kind);
    const node = all.find(item => picked.has(String(item.id))) || all[0] || null;
    return node && { node, count: all.length, picked: picked.has(String(node.id)), picture: pictureOf(node) };
}

/** The same for one certain `node`, wired to something or not, while it is still in `g` with a picture of `kind` in it. */
export function swapAt(g, node, kind = 'pose') {
    if (!node || g?.getNodeById?.(node.id) !== node || fed(node)) return null;
    const picture = pictureOf(node);
    return PICTURES[kind].test(picture) ? { node, count: 1, picked: true, picture } : null;
}

/**
 * `swap`: poseToSwap's answer. `target`: pose_wiring's poseTarget. `control`: the library's choice
 * ({mode: 'loading'|'missing'|'module'|'image', choice, family}). `wireProblem`: why the server would not wire.
 */
export function usePlan({ swap, target, control, wireProblem = '' }) {
    if (swap) return 'swap';
    if (control.mode === 'loading') return 'loading';
    if (control.mode !== 'module' || !control.choice) return 'image';
    if (!target?.problem && !wireProblem && control.choice.family === control.family) return 'wire';
    return 'module';
}

/** A free spot just right of the whole workflow, level with its top: nothing is ever there. */
export function besideWorkflow(g) {
    const nodes = g?._nodes || [];
    if (!nodes.length) return [80, 80];
    let right = -Infinity, top = Infinity;
    for (const node of nodes) {
        right = Math.max(right, node.pos[0] + (node.size?.[0] || 0));
        top = Math.min(top, node.pos[1]);
    }
    return [Math.round(right + 80), Math.round(top)];
}

/** The pose name behind each picture this page placed, so the bar can say which pose the canvas uses. */
const names = new Map();
export const rememberPicture = (picture, title) => {
    if (picture && title) names.set(String(picture).replace(/ \[input\]$/, ''), title);
};
export const pictureTitle = picture => names.get(picture) || '';

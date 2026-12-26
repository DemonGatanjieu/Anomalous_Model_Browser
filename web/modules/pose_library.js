/**
 * The pose library for the pose picker (ui_pose_picker.js): its requests (api/pose_routes.py) and what the
 * picker needs from the canvas, the one sampler's model and size. A checked pose block lands through
 * mcp_canvas_edit.js's add_nodes, wired to that sampler as one Ctrl+Z step; it is the user's own change,
 * so it is not logged as the AI's; Home's box (draw_here.js) puts one into a graph off the canvas. No DOM.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { findRoles, firstSampler, latentSize, positiveWords } from './canvas_roles.js';
import { modelLineStart } from './graph_splice.js';
import { canvasEditActions, groupOnto } from './mcp_canvas_edit.js';
import { translate } from './locales.js';
import { moduleLoader, preferredModule } from './pose_module.js';
import { fitRatio } from './pose_size.js';
import { poseCanvasSize, poseTarget } from './pose_wiring.js';
import { poseToSwap } from './pose_use.js';
import { json, post } from './http_json.js';
import { findModelComboWidget } from './ui_node_model_picker.js';

export const POSE_CATEGORIES = Object.freeze(['standing', 'sitting', 'action', 'portrait', 'couple', 'custom']);
export const POSE_SIZES = Object.freeze([[832, 1216], [1024, 1024], [1216, 832]]);
export const POSE_FAMILIES = Object.freeze(['SDXL', 'SD 1.5', 'Anima']);
const THUMBS = { portrait: [256, 384], landscape: [384, 256], square: [288, 288] };
const ASPECT_SIZE = { portrait: POSE_SIZES[0], square: POSE_SIZES[1], landscape: POSE_SIZES[2] };

export const poseDetail = (id, signal) => json('/anomalous/poses/detail?' + new URLSearchParams({ id }), { signal });
/** The figure a new skeleton starts from (api/pose_presets.py): in no list, never saved to. */
export const BLANK = 'blank';
/** The pose behind a skeleton AMB put on the canvas, by its picture's name (api/pose_render.py placed). */
export const placedPose = image => json('/anomalous/poses/placed?' + new URLSearchParams({ image }));
/** {items, skipped, control}: the assets of one kind, built-in poses first, and which control models each base family has here. */
export const listPoses = (signal, kind = 'pose') => json('/anomalous/poses' + (kind === 'pose' ? '' : '?kind=' + kind), { signal });
/** "pose", "depth" or "draft": what a library id is (api/pose_presets.py kind_of). */
export const kindOf = id => /^(depth|draft):/.exec(String(id))?.[1] || 'pose';
/** A pose rendered into ComfyUI's input folder: {id, image, width, height}. */
export const renderPose = body => post('/anomalous/poses/render', body);
/** The checked block for the canvas model: {image, nodes, roles, after}; a 409 carries `reason` and `family`. */
export const poseBlock = body => post('/anomalous/poses/block', body);
export const poseModule = body => post('/anomalous/poses/module', body);
export const poseModuleLoader = () => moduleLoader(graph(), canvasTarget());
/** A draft for the canvas model: with `check` the ways it can go there, {uses, use}; else the group, {nodes, roles, use, image}. */
export const draftBlock = body => post('/anomalous/drafts/block', body);
export const savePose = body => post('/anomalous/poses/save', body);
export const deletePose = id => json(`/anomalous/poses/${encodeURIComponent(id)}`, { method: 'DELETE' });

/** The preview picture of pose `id` at `w`×`h` (each 16–512). */
export function previewUrl(id, w, h, flip = false) {
    return `/anomalous/poses/preview?${new URLSearchParams({ id, w: String(w), h: String(h), flip: flip ? '1' : '0' })}`;
}

/** A card's thumbnail size for the pose's frame. */
export const thumbSize = aspect => THUMBS[aspect] || THUMBS.portrait;

/** The picture size a pose of `aspect` draws at when the canvas size is unknown. */
export const sizeForAspect = aspect => ASPECT_SIZE[aspect] || POSE_SIZES[0];

/** `width`×`height` brought within `longest` pixels on its long side, for a preview of the same shape. */
export function previewSize(width, height, longest = 384) {
    const ratio = Math.min(1, longest / Math.max(width, height));
    return [Math.max(16, Math.round(width * ratio)), Math.max(16, Math.round(height * ratio))];
}

/** The family name a person reads for base family `family` (model_advice.family on the server). */
export function familyLabel(family) {
    const word = String(family || '');
    if (/^anima/i.test(word)) return 'Anima';
    if (/^sd 1/i.test(word)) return 'SD 1.5';
    return word;
}

/** Plain words for a refused or failed pose: the server's reason code, else its status. */
export function problemText(error, t = translate) {
    const family = familyLabel(error.family);
    if (['poseWrongTarget', 'poseStale', 'poseModuleInvalid'].some(key => t(key) === error.message)) return error.message;
    if (error.reason === 'module_missing') return t('poseModuleMissing');
    if (error.reason === 'module_family') return t('poseUseOtherFamily', { family });
    if (error.reason === 'unknown_base') return t('poseNoBase');
    if (error.reason === 'missing_model') return t('poseNoModel', { family });
    if (error.reason === 'blocked') {
        if (/not installed/i.test(error.message)) return t('poseNeedsPack');
        if (/SetUnionControlNetType/.test(error.message)) return t('poseUpdateComfy');
        if (/turned block/i.test(error.message)) return t('poseTurnedOff');
        return t('poseBlocked');
    }
    if (error.status === 403) return /sandbox/i.test(`${error.reason} ${error.message}`) ? t('poseSandbox') : t('poseLocalOnly');
    if (error.status === 404) return t('poseGone');
    if (error.status === 409 && !error.reason) return t('poseConflict');
    return t('poseFailed', { error: error.message });
}

/** Which of POSE_FAMILIES a recommended model's base belongs to. */
export function familyOfBase(base) {
    const word = String(base || '').toLowerCase();
    if (word.includes('anima')) return 'Anima';
    if (word.includes('sd 1') || word.includes('1.5')) return 'SD 1.5';
    return 'SDXL';
}

/** Stage a picture in ComfyUI's temp folder without adding to LoadImage's input list. */
export async function uploadPosePicture(file) {
    const body = new FormData();
    body.append('image', file);
    body.append('subfolder', 'amb_poses');
    body.append('type', 'temp');
    const response = await api.fetchApi('/upload/image', { method: 'POST', body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.name || data.type !== 'temp') throw new Error(data.error || `HTTP ${response.status}`);
    return [data.subfolder, data.name].filter(Boolean).join('/');
}

/** A safe name for a new asset (the title is what people read); two in one moment still differ. */
export const newPoseName = (kind = 'pose') => `my-${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const graph = () => app.canvas?.graph || app.graph;

export const canvasTarget = () => poseTarget(graph());
/** The ids of what is selected on the canvas. */
export const selectedIds = () => new Set([...(app.canvas?.selectedItems || [])].map(item => String(item.id)));
/** The size an asset follows: of the sampler the picture it would replace steers, else of the canvas's first pass. */
export const canvasSize = (kind = 'pose') => poseCanvasSize(graph(), poseToSwap(graph(), selectedIds(), kind)?.node);
export const canvasEmpty = () => !graph()?._nodes?.length;

/**
 * The sampler a draft goes to with its model, prompt and size, or why there is none: {near, model, words, width, height} or
 * {problem}. On the canvas the one selected, else the only one; `own`, a graph off the canvas: the one that draws first.
 */
export function draftTarget(own = null) {
    const g = own || graph();
    try {
        const picked = own ? firstSampler(own) : [...selectedIds()].map(id => g.getNodeById(Number(id))).find(node => node?.inputs?.some(input => input.name === 'latent_image'));
        const { sampler, decode } = findRoles(g, picked?.id ?? null);
        if (!decode) return { problem: 'structure' };
        return { near: sampler.id, model: findModelComboWidget(modelLineStart(g, sampler))?.value || '',
            words: positiveWords(g, sampler), ...latentSize(g, sampler) };
    } catch {
        return { problem: (g?._nodes || []).some(node => /sampler/i.test(node.type)) ? 'several' : 'no_sampler' };
    }
}

/** Draft `id` wired into `own`, a graph off the canvas, in the way the server finds best for its model; an error when it takes none. */
export async function draftOnto(own, id) {
    const target = draftTarget(own);
    if (target.problem) throw Object.assign(new Error(target.problem), { code: 'no_place' });
    const block = await draftBlock({ id, model: target.model, words: target.words, canvas_width: target.width, canvas_height: target.height });
    await groupOnto(own, { nodes: block.nodes, roles: block.roles || {}, near: own.getNodeById(target.near), replace: true });
}

/**
 * A pose or a depth map for `own`, a graph off the canvas: into the picture of its kind already in use there, else wired to its one plain
 * sampler with the control model chosen for its base in the library, or the first that fits. `asset`: what to render ({id, width,
 * height, …}); `fit`: the workflow's picture takes the asset's shape, not the other way round. Why not comes as an error the
 * server's way (problemText), or with the code "no_place".
 */
export async function controlOnto(own, asset, fit = false) {
    const kind = kindOf(asset.id), used = poseToSwap(own, undefined, kind);
    if (used) {
        const { image } = await renderPose({ ...asset, ...poseCanvasSize(own, used.node) });
        used.node.widgets.find(widget => widget.name === 'image').value = image;
        return;
    }
    const { problem, loader, model, sampler, width, height } = poseTarget(own);
    if (problem) throw Object.assign(new Error(problem), { code: 'no_place' });
    const { choices, family } = await poseModule({ list: true, kind, loader, model });
    const choice = preferredModule(choices, family, undefined, kind).choice || choices.find(row => row.family === family);
    const near = Math.abs(Math.log(asset.width * asset.height / (width * height))) < .15; // of about as many pixels: as it is
    const [wide, high] = !fit ? [width, height] : near ? [asset.width, asset.height] : fitRatio(asset.width, asset.height, width * height);
    const block = await poseBlock({ ...asset, width: wide, height: high, main_base: model, loader, ...(choice ? { key: choice.key } : {}) });
    const size = wide === width && high === height ? {} : { size: { width: wide, height: high } };
    await groupOnto(own, { nodes: block.nodes, roles: { ...block.roles, ...size }, near: sampler, replace: true });
}

/** Recheck the open page after edits, workflow switches, undo and changes made in the dock. */
export function watchPoseCanvas(scope, update) {
    let timer;
    const queue = () => {
        clearTimeout(timer);
        timer = setTimeout(update, 100);
    };
    scope.listen(api, 'graphChanged', queue);
    scope.listen(window, 'graphChanged', queue);
    scope.listen(window, 'focus', queue);
    scope.listen(window, 'pointerup', queue, true);
    scope.listen(window, 'keyup', queue, true);
    scope.onDispose(() => clearTimeout(timer));
}

function nodeById(id) {
    const node = graph()?.getNodeById?.(Number(id)) ?? graph()?.getNodeById?.(id);
    if (!node) throw new Error(`There is no node ${id} on the canvas.`);
    return node;
}

/** `nodes` (an API prompt) laid out in a new workflow tab named `name`, the user's own to change and save. */
export function openAsWorkflow(name, nodes) {
    const userStep = (_owner, _toast, change) => change(graph());
    return canvasEditActions({ recorded: userStep, nodeById }).new_workflow({ name, nodes }, () => null);
}

/** The block's nodes onto the canvas, wired to its sampler (`near` names one of several), as one Ctrl+Z step: {nodes, wired, …}. */
export async function placePoseBlock(nodes, roles, guard, near = null) {
    const userStep = (_owner, _toast, change) => change(graph());
    const { add_nodes: addNodes } = canvasEditActions({ recorded: userStep, nodeById });
    const answer = await addNodes({ nodes, roles: roles || {}, replace: true, pose_wire:guard, near_node_id:near }, () => null);
    delete answer?.toast;
    return answer;
}

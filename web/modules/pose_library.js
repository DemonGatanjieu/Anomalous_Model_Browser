/**
 * The pose library for the pose picker (ui_pose_picker.js): its requests (api/pose_routes.py) and what the
 * picker needs from the canvas, the one sampler's model and size. A checked pose block lands through
 * mcp_canvas_edit.js's add_nodes, wired to that sampler as one Ctrl+Z step; it is the user's own change,
 * so it is not logged as the AI's. No DOM.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { canvasEditActions } from './mcp_canvas_edit.js';
import { findRoles } from './canvas_roles.js';
import { modelLineStart } from './graph_splice.js';
import { findModelComboWidget } from './ui_node_model_picker.js';

export const POSE_CATEGORIES = Object.freeze(['standing', 'sitting', 'action', 'portrait', 'couple', 'custom']);
export const POSE_SIZES = Object.freeze([[832, 1216], [1024, 1024], [1216, 832]]);
export const POSE_FAMILIES = Object.freeze(['SDXL', 'SD 1.5', 'Anima']);
const THUMBS = { portrait: [256, 384], landscape: [384, 256], square: [288, 288] };
const ASPECT_SIZE = { portrait: POSE_SIZES[0], square: POSE_SIZES[1], landscape: POSE_SIZES[2] };

async function json(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data.error || data.message || `HTTP ${response.status}`);
        Object.assign(error, { status: response.status, reason: data.reason || data.code || '', family: data.family || '' });
        throw error;
    }
    return data;
}

const post = (url, body) => json(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** {items, skipped, control}: the poses, built-in first, and which pose models each base family has here. */
export const listPoses = signal => json('/anomalous/poses', { signal });
/** A pose rendered into ComfyUI's input folder: {id, image, width, height}. */
export const renderPose = body => post('/anomalous/poses/render', body);
/** The checked block for the canvas model: {image, nodes, roles, after}; a 409 carries `reason` and `family`. */
export const poseBlock = body => post('/anomalous/poses/block', body);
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

/** Which of POSE_FAMILIES a recommended model's base belongs to. */
export function familyOfBase(base) {
    const word = String(base || '').toLowerCase();
    if (word.includes('anima')) return 'Anima';
    if (word.includes('sd 1') || word.includes('1.5')) return 'SD 1.5';
    return 'SDXL';
}

/** A PNG the user picked, put in ComfyUI's input folder (its own upload): `amb_poses/<name>` as saved. */
export async function uploadPosePng(file) {
    const body = new FormData();
    body.append('image', file);
    body.append('subfolder', 'amb_poses');
    body.append('type', 'input');
    const response = await api.fetchApi('/upload/image', { method: 'POST', body });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.name) throw new Error(data.error || `HTTP ${response.status}`);
    return [data.subfolder, data.name].filter(Boolean).join('/');
}

/** A safe name for a new custom pose (the title is what people read). */
export const newPoseName = () => `my-pose-${Date.now().toString(36)}`;

const graph = () => app.canvas?.graph || app.graph;

function numberWidget(node, name) {
    const value = Number(node?.widgets?.find(widget => widget.name === name)?.value);
    return Number.isInteger(value) && value >= 16 && value <= 4096 ? value : null;
}

/** The size of the empty picture the sampler starts from, when it is a node with width and height. */
function latentSize(g, sampler) {
    const input = (sampler.inputs || []).find(item => item.name === 'latent_image');
    const link = input?.link == null ? null : (g.getLink?.(input.link) ?? g.links?.[input.link]);
    const source = link ? g.getNodeById(link.origin_id) : null;
    const width = numberWidget(source, 'width');
    const height = numberWidget(source, 'height');
    return width && height ? { width, height } : {};
}

/**
 * The canvas the pose goes onto: {model (its loader's value), width?, height?}, or {problem}:
 * 'no_graph', 'no_sampler' or 'several' samplers.
 */
export function canvasTarget() {
    const g = graph();
    if (!g) return { problem: 'no_graph' };
    let roles;
    try {
        roles = findRoles(g);
    } catch (error) {
        return { problem: /Several/.test(error.message) ? 'several' : 'no_sampler' };
    }
    const model = findModelComboWidget(modelLineStart(g, roles.sampler))?.value;
    return { model: typeof model === 'string' ? model : '', ...latentSize(g, roles.sampler) };
}

function nodeById(id) {
    const node = graph()?.getNodeById?.(Number(id)) ?? graph()?.getNodeById?.(id);
    if (!node) throw new Error(`There is no node ${id} on the canvas.`);
    return node;
}

/** The block's nodes onto the canvas, wired to its sampler, as one Ctrl+Z step: {nodes, wired, …}. */
export async function placePoseBlock(nodes, roles) {
    const userStep = (_owner, _toast, change) => change(graph());
    const { add_nodes: addNodes } = canvasEditActions({ recorded: userStep, nodeById });
    const answer = await addNodes({ nodes, roles: roles || {}, replace: true }, () => null);
    delete answer?.toast;
    return answer;
}

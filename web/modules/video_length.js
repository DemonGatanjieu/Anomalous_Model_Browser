/**
 * A video's length in words people use: its frames as seconds at the frame rate the workflow plays them at
 * ("约 2.0 秒（49 帧 · 24fps）"), and, on the canvas, the frame rate found on the node or the nodes its frames
 * reach (the save or "create video" node, often far away), the frames that make a few common lengths on the
 * node's own step (4n + 1 on Wan), and whether the frames there are on that step. A frame rate not found is
 * said, never guessed. Used by the current-node panel (ui_node_size.js) and a workflow's details (its flow,
 * reading view and values).
 */

import { translate as t } from './locales.js';
import { linkOf } from './mcp_canvas_brief.js';
import { limitsOf, numberBox, snap, wired } from './canvas_size.js';

export const FRAME_WIDGETS = ['length', 'frames', 'num_frames', 'video_frames', 'frame_count'];
export const RATE_WIDGETS = ['fps', 'frame_rate'];
export const SECONDS = [2, 3, 5];
const HOPS = 8; // nodes between the frames and the frame rate (decode, upscale, interpolation, save)

const number = value => String(Math.round(value * 100) / 100);

/** "约 2.0 秒（49 帧 · 24fps）"; "49 帧 · 没读到帧率" without a rate; "24fps" without frames; '' without either. */
export function lengthText({ frames, fps } = {}) {
    const hasFrames = Number.isFinite(frames) && frames > 0;
    const hasRate = Number.isFinite(fps) && fps > 0;
    if (hasFrames && hasRate) return t('videoLength', { seconds: (frames / fps).toFixed(1), frames, fps: number(fps) });
    if (hasFrames) return t('videoLengthNoRate', { frames });
    return hasRate ? `${number(fps)}fps` : '';
}

/** A workflow's frames value as seconds at its video's frame rate (readFlow's video), only when they are that video's frames: another node's are said in frames. */
export const framesIn = (frames, video) => lengthText({ frames, fps: video && frames === video.frames ? video.fps : undefined });

/** `node`'s frames box ({ index, widget, value }), or null; a wired one is not its own value. */
export function framesBox(node) {
    const name = FRAME_WIDGETS.find(item => numberBox(node, item) && !wired(node, item));
    return name ? numberBox(node, name) : null;
}

const rateOn = node => RATE_WIDGETS.map(name => numberBox(node, name)?.value).find(value => Number.isFinite(value) && value > 0);
const framesOn = node => framesBox(node)?.value;

function neighbours(graph, node, down) {
    const ids = down ? (node.outputs || []).flatMap(output => output.links || []) : (node.inputs || []).map(input => input.link);
    return ids.filter(id => id != null).map(id => linkOf(graph, id)).filter(Boolean)
        .map(link => graph.getNodeById(down ? link.target_id : link.origin_id)).filter(Boolean);
}

/** The first value `read` finds on `node`, then on the nodes its wires reach (`down`stream or up), nearest first: { value, node } or null. */
function nearest(graph, node, read, down) {
    const seen = new Set();
    let level = [node];
    for (let hop = 0; hop <= HOPS && level.length; hop += 1) {
        const next = [];
        for (const item of level) {
            if (seen.has(item)) continue;
            seen.add(item);
            const value = read(item);
            if (value !== undefined) return { value, node: item };
            next.push(...neighbours(graph, item, down));
        }
        level = next;
    }
    return null;
}

/**
 * The video facts around `node` on the canvas: { frames, fps, box, rateNode }. On a node with frames, the
 * frame rate is its own or the first a node its frames reach has; on a node with only a frame rate, the
 * frames are the first found upstream. null when the node has neither.
 */
export function videoAround(graph, node) {
    const box = framesBox(node);
    if (box) {
        const rate = nearest(graph, node, rateOn, true);
        return { frames: box.value, fps: rate?.value, box, rateNode: rate?.node || null };
    }
    const fps = rateOn(node);
    if (fps === undefined) return null;
    return { frames: nearest(graph, node, framesOn, false)?.value, fps, box: null, rateNode: node };
}

/** The frames on `box`'s step nearest `seconds` at `fps`, and how long they really last: { seconds, frames, real }. */
export function framesFor(seconds, fps, box) {
    const frames = snap(seconds * fps, box.widget);
    return { seconds, frames, real: frames / fps };
}

/** The frames on `box`'s step either side of a value off it ([lower, higher], one at an end of its range), or null when it is on it. */
export function offStep(box) {
    if (snap(box.value, box.widget) === box.value) return null;
    const { min, max, step } = limitsOf(box.widget);
    const lower = min + Math.floor((box.value - min) / step) * step;
    return [lower, lower + step].filter(value => value >= min && value <= max);
}

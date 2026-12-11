/**
 * The current-node panel's picture size and video length (ui_node_assistant.js): on a node with width and
 * height boxes, its size with "swap width and height" and a few common shapes (canvas_size.js); on a node
 * with frames or a frame rate, the video's length in seconds at the frame rate the canvas plays it at, a few
 * common lengths on the node's own step, and a way back onto that step when the frames are off it
 * (video_length.js). A choice writes the node's own boxes as one Ctrl+Z step, with Undo; nothing on a node
 * that has neither, and nothing when the boxes come in by a wire.
 */

import { translate as t } from './locales.js';
import { RATIOS, inRatio, limitsOf, ratioIndex, sizeOf, turned } from './canvas_size.js';
import { SECONDS, framesFor, lengthText, offStep, videoAround } from './video_length.js';
import { applyNodeMaterialValues } from './node_material_actions.js';
import { showApplyReceipt } from './ui_apply_receipt.js';
import { text } from './ui_dom.js';

const nodeName = node => node?.title || node?.type || '';

function chip(parent, label, { title = '', active = false, disabled = false, onClick } = {}) {
    const item = text(parent, 'button', label, `anomalous-node-size-chip${active ? ' is-active' : ''}`);
    item.type = 'button';
    item.disabled = disabled;
    item.setAttribute('aria-pressed', String(active));
    if (title) item.title = title;
    item.onclick = onClick;
    return item;
}

/** A section with its heading and what it says now; `draw(body)` fills its body, again after each change. */
function section(container, title, kind, draw) {
    const box = text(container, 'section', '', `anomalous-node-size is-${kind}`);
    const head = text(box, 'div', '', 'anomalous-node-size-head');
    text(head, 'span', title, 'anomalous-node-size-label');
    const now = text(head, 'strong', '', 'anomalous-node-size-now');
    const body = text(box, 'div', '', 'anomalous-node-size-body');
    const redraw = () => {
        body.replaceChildren();
        box.querySelector('.anomalous-node-size-error')?.remove();
        draw(now, body);
    };
    redraw();
    return { box, redraw };
}

/** Writes `entries` ({ index, value }) into `node`'s boxes as one undoable step, then draws `place` again with a receipt. */
function write(app, node, entries, place) {
    const changed = entries.filter(({ index, value }) => node.widgets[index].value !== value);
    if (!changed.length) return;
    try {
        const result = applyNodeMaterialValues(app, node, changed);
        place.redraw();
        showApplyReceipt(place.box, { undo() { result.undo(); place.redraw(); } }, node);
    } catch (error) {
        text(place.box, 'p', t(error.message), 'anomalous-node-size-error').setAttribute('role', 'status');
    }
}

function sizeSection(app, node, container) {
    const place = section(container, t('nodeSizeTitle'), 'picture', (now, body) => {
        const size = sizeOf(node);
        if (!size) { now.textContent = ""; return; }
        now.textContent = `${size.width.value} × ${size.height.value}`;
        if (size.wired) {
            text(body, 'p', t('nodeSizeWired'), 'anomalous-node-size-note');
            return;
        }
        const to = (width, height) => [{ index: size.width.index, value: width }, { index: size.height.index, value: height }];
        const round = turned(size);
        const square = size.width.value === size.height.value;
        chip(body, `⇄ ${t('nodeSizeTurn')}`, {
            title: square ? t('nodeSizeSquare') : t('nodeSizeTo', round), disabled: square,
            onClick: () => write(app, node, to(round.width, round.height), place),
        }).classList.add('is-turn');
        const shape = ratioIndex(size.width.value, size.height.value);
        RATIOS.forEach((ratio, at) => {
            const sized = inRatio(size, ratio);
            chip(body, ratio.join(':'), {
                title: t('nodeSizeTo', sized), active: at === shape,
                onClick: () => write(app, node, to(sized.width, sized.height), place),
            });
        });
    });
    return place;
}

function videoSection(app, node, container) {
    const place = section(container, t('nodeVideoTitle'), 'video', (now, body) => {
        const video = videoAround(node.graph || app.graph, node);
        now.textContent = lengthText(video || {});
        if (!video) return;
        if (video.rateNode && video.rateNode !== node) text(body, 'p', t('nodeVideoRateFrom', { name: nodeName(video.rateNode) }), 'anomalous-node-size-note');
        const box = video.box;
        if (!box) return;
        const off = offStep(box);
        if (off) {
            const { min, step } = limitsOf(box.widget);
            text(body, 'p', t('nodeVideoOffStep', { frames: box.value, min, step }), 'anomalous-node-size-note is-warning');
            const fixes = text(body, 'div', '', 'anomalous-node-size-row');
            for (const frames of off) chip(fixes, t('nodeVideoUse', { frames }), { onClick: () => write(app, node, [{ index: box.index, value: frames }], place) });
        }
        if (!video.fps) return;
        const picks = text(body, 'div', '', 'anomalous-node-size-row');
        for (const pick of new Map(SECONDS.map(seconds => framesFor(seconds, video.fps, box)).map(item => [item.frames, item])).values()) {
            chip(picks, t('nodeVideoPick', pick), {
                title: t('nodeVideoLasts', { frames: pick.frames, real: pick.real.toFixed(1) }), active: pick.frames === box.value,
                onClick: () => write(app, node, [{ index: box.index, value: pick.frames }], place),
            });
        }
    });
    return place;
}

/** The size and video sections for `node` (on `app`'s canvas) in `container`; none for a node without such boxes. */
export function renderNodeSize(app, node, container, signal) {
    const picture = sizeOf(node) && sizeSection(app, node, container);
    const graph = node.graph || app.graph;
    const video = graph && videoAround(graph, node) && videoSection(app, node, container);
    if (!signal || (!picture && !video)) return;
    const sample = () => {
        const size = picture && sizeOf(node);
        const length = video && videoAround(graph, node);
        return [size && [size.width.value, size.height.value, size.wired].join('/'),
            length && [length.frames, length.fps, length.rateNode?.id, length.rateNode?.title].join('/')];
    };
    let last = sample();
    const timer = setInterval(() => {
        const next = sample();
        if (picture && next[0] !== last[0]) picture.redraw();
        if (video && next[1] !== last[1]) video.redraw();
        last = next;
    }, 220);
    signal.addEventListener('abort', () => clearInterval(timer), { once: true });
}

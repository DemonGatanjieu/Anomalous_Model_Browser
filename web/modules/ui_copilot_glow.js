/**
 * The canvas side of the AI co-pilot (ui_copilot.js): nodes the AI just added or changed glow on the real
 * canvas for a few seconds, and "Show on canvas" brings them into the part of the canvas the co-pilot
 * leaves free. The glow is a layer of outlines over the canvas that follows it as it pans or zooms (the
 * graph itself is never touched: no colour, no selection, nothing saved with the workflow).
 */

import { app } from '../../../scripts/app.js';

const GLOW_MS = 5200;
let layer = null;
let glowing = [];   // {node, until}
let frame = 0;

const canvas = () => app?.canvas || null;
const titleHeight = () => globalThis.LiteGraph?.NODE_TITLE_HEIGHT || 30;

/** The nodes of the canvas shown whose ids are `ids` (strings or numbers), those still there. */
export function nodesOf(ids) {
    const graph = canvas()?.graph || app?.graph;
    if (!graph?.getNodeById) return [];
    return [...new Set(ids || [])].map(id => graph.getNodeById(Number(id)) ?? graph.getNodeById(id)).filter(Boolean);
}

/** A node's box in graph units, its title included: [x, y, width, height]. */
function boxOf(node) {
    const head = titleHeight();
    const collapsed = Boolean(node.flags?.collapsed);
    const width = collapsed ? (node._collapsed_width || 120) : node.size?.[0] || 140;
    const height = collapsed ? head : (node.size?.[1] || 60) + head;
    return [node.pos?.[0] || 0, (node.pos?.[1] || 0) - head, width, height];
}

function draw() {
    frame = 0;
    const view = canvas();
    const element = view?.canvas;
    const now = Date.now();
    glowing = glowing.filter(item => item.until > now && item.node.graph);
    if (!layer || !element?.isConnected || !glowing.length) {
        layer?.replaceChildren();
        return;
    }
    const rect = element.getBoundingClientRect();
    const base = layer.parentElement.getBoundingClientRect(); // the layer sits in the canvas's panel, under the co-pilot
    const { offset, scale } = view.ds;
    const rings = glowing.map(({ node, until }) => {
        const [x, y, width, height] = boxOf(node);
        const ring = document.createElement('div');
        ring.className = 'anomalous-copilot-glow-ring';
        ring.style.left = `${rect.left - base.left + (x + offset[0]) * scale - 4}px`;
        ring.style.top = `${rect.top - base.top + (y + offset[1]) * scale - 4}px`;
        ring.style.width = `${width * scale + 8}px`;
        ring.style.height = `${height * scale + 8}px`;
        ring.style.opacity = String(Math.min(1, (until - now) / 1200));
        return ring;
    });
    layer.replaceChildren(...rings);
    frame = requestAnimationFrame(draw);
}

/** Lets the nodes `ids` glow for `duration` ms (again from the start for those glowing already). */
export function glowNodes(ids, { duration = GLOW_MS } = {}) {
    const nodes = nodesOf(ids);
    if (!nodes.length || !canvas()?.canvas?.isConnected || typeof requestAnimationFrame !== 'function') return 0;
    if (!layer) {
        layer = document.createElement('div');
        layer.className = 'anomalous-copilot-glow';
        layer.setAttribute('aria-hidden', 'true');
    }
    const home = document.querySelector('.graph-canvas-panel') || document.body;
    if (layer.parentElement !== home) home.prepend(layer);
    const until = Date.now() + Math.max(200, Number(duration) || GLOW_MS);
    glowing = [...glowing.filter(item => !nodes.includes(item.node)), ...nodes.map(node => ({ node, until }))];
    if (!frame) frame = requestAnimationFrame(draw);
    return nodes.length;
}

/** Stops glowing `ids` immediately (or every glowing node when `ids` is omitted). */
export function clearGlow(ids = null) {
    if (!glowing.length) return;
    if (!ids) {
        glowing = [];
    } else {
        const drop = new Set(nodesOf(ids));
        glowing = glowing.filter(item => !drop.has(item.node));
    }
    if (!glowing.length) {
        layer?.replaceChildren();
        if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
        frame = 0;
    }
}

/**
 * Brings the nodes `ids` into the middle of the canvas left free beside a docked panel (`covered`: how
 * many pixels it covers on `side`: 'right' for the co-pilot, 'left' for AMB's window) and lets them glow.
 */
export function showNodes(ids, covered = 0, { side = 'right', duration = GLOW_MS } = {}) {
    const view = canvas();
    const nodes = nodesOf(ids);
    const element = view?.canvas;
    if (!nodes.length || !view?.ds || !element) return false;
    const boxes = nodes.map(boxOf);
    const left = Math.min(...boxes.map(box => box[0]));
    const top = Math.min(...boxes.map(box => box[1]));
    const right = Math.max(...boxes.map(box => box[0] + box[2]));
    const bottom = Math.max(...boxes.map(box => box[1] + box[3]));
    const rect = element.getBoundingClientRect();
    const free = Math.max(160, rect.width - covered);
    const centerX = side === 'left' ? covered + free / 2 : free / 2;
    const fit = Math.min(free / Math.max(1, right - left + 160), rect.height / Math.max(1, bottom - top + 160));
    const scale = Math.max(0.35, Math.min(view.ds.scale, fit, 1.25));
    view.ds.scale = scale;
    view.ds.offset[0] = centerX / scale - (left + right) / 2;
    view.ds.offset[1] = rect.height / 2 / scale - (top + bottom) / 2;
    view.setDirty?.(true, true);
    glowNodes(ids, { duration });
    return true;
}

/**
 * Nodes of work done since the task was opened (`openedAt`) glow once, not the old work its details arrive for.
 * `seen`: what was known at the last look (nothing at the first); returns what is known now.
 */
export function glowFresh(events, seen, openedAt) {
    const now = new Map(events.filter(event => event.type === 'work').map(event => [event.key, event.nodes.length]));
    if (seen) {
        const ids = events.filter(event => event.type === 'work' && now.get(event.key) > (seen.get(event.key) || 0) && (event.steps.at(-1)?.at || 0) >= openedAt - 2)
            .flatMap(event => event.nodes);
        if (ids.length) glowNodes(ids);
    }
    return now;
}

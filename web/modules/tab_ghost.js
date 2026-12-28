/**
 * What Tab shows (tab_complete.js): the chosen plan (tab_plan.js) as dashed boxes and wires over the canvas,
 * and the short list to choose from under the node. A layer that follows the canvas as it moves and zooms;
 * the graph itself is not touched. When the dashed nodes would lie out of sight the view moves just enough to
 * show them, and back when nothing is put. Runs only while the list is open.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { nodeLabel } from './node_labels.js';
import { el } from './ui_dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const SLOT = 20;       // LiteGraph's height of a socket row
const MARGIN = 40;     // px kept free around what is shown
const LEAST_SCALE = 0.35;
const head = () => globalThis.LiteGraph?.NODE_TITLE_HEIGHT || 30;

/** What a node is called: AMB's plain name for the common ones, else ComfyUI's. */
export const calledNode = node => nodeLabel(node.type) || node.title || node.type;

/** Where socket `slot` of `node` is, in graph units; a node still off the canvas has its sockets one below the other. */
function socketAt(node, slot, isInput) {
    if (node.graph) {
        const own = isInput ? node.getInputPos?.(slot) : node.getOutputPos?.(slot);
        if (own) return [own[0], own[1]];
        const old = node.getConnectionPos?.(isInput, slot);
        if (old) return [old[0], old[1]];
    }
    const row = isInput ? (node.inputs || []).slice(0, slot).filter(input => !input.widget).length : slot;
    return [node.pos[0] + (isInput ? 0 : node.size[0]), node.pos[1] + (row + 0.7) * SLOT];
}

const boxOf = (pos, size) => [pos[0], pos[1] - head(), pos[0] + size[0], pos[1] + size[1]];

function curve([x, y], [toX, toY]) {
    const bend = Math.max(20, Math.hypot(toX - x, toY - y) / 4); // as ComfyUI bends its own
    return `M${x} ${y}C${x + bend} ${y} ${toX - bend} ${toY} ${toX} ${toY}`;
}

const wireColour = (type) => {
    const colours = globalThis.LGraphCanvas?.link_type_colors || app.canvas?.default_connection_color_byType || {};
    return colours[type] || 'var(--amb-link)';
};

/**
 * The ghost and the list for `anchor`. `onPick(index)` when a row is pressed, `onPoint(index)` when the pointer
 * moves to one. {choices(rows), show(index, plan), moved(): the canvas left this graph, close(kept)}.
 */
export function openGhost(anchor, { onPick, onPoint }) {
    const view = app.canvas;
    const home = document.querySelector('.graph-canvas-panel') || document.body;
    const before = { offset: [...view.ds.offset], scale: view.ds.scale };
    const layer = el('div', 'anomalous-tab-layer');
    layer.setAttribute('aria-hidden', 'true');
    const wires = document.createElementNS(SVG, 'svg');
    layer.append(wires);
    home.prepend(layer);
    const list = el('div', 'anomalous-tab-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('tabTitle'));
    list.append(el('div', 'anomalous-tab-wait', t('tabLooking')));
    document.body.append(list);
    let plan = null, frame = 0, drawn = '', moved = null;
    /** What is seen of the canvas: ComfyUI's side bar lies over the rest. */
    const seen = () => (home === document.body ? view.canvas : home).getBoundingClientRect();

    function put() {
        const area = view.canvas.getBoundingClientRect();
        const base = seen();
        const { offset, scale } = view.ds;
        const state = [area.left, area.top, area.width, area.height, scale, ...offset, ...anchor.pos, ...anchor.size, list.offsetHeight].join();
        frame = requestAnimationFrame(put);
        if (state === drawn) return;
        drawn = state;
        const x = value => (value + offset[0]) * scale + area.left, y = value => (value + offset[1]) * scale + area.top;
        const inLayer = ([left, top]) => [x(left) - base.left, y(top) - base.top];
        wires.replaceChildren(...(plan?.wires || []).map(({ from, slot, to, target }) => {
            const path = document.createElementNS(SVG, 'path');
            path.setAttribute('d', curve(inLayer(socketAt(from, slot, false)), inLayer(socketAt(to, target, true))));
            path.setAttribute('stroke', wireColour(from.outputs[slot].type));
            return path;
        }));
        layer.replaceChildren(wires, ...Object.values(plan?.nodes || {}).map((node) => {
            const [left, top] = inLayer([node.pos[0], node.pos[1] - head()]);
            const box = el('div', 'anomalous-tab-node');
            Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${node.size[0] * scale}px`, height: `${(node.size[1] + head()) * scale}px`,
                fontSize: `${Math.min(15, Math.max(11, 14 * scale))}px` });
            box.append(el('span', '', calledNode(node)));
            return box;
        }));
        // Under the node, on the side the new nodes are not on; kept in the canvas.
        const { offsetWidth: width, offsetHeight: height } = list;
        const after = Object.values(plan?.nodes || {}).some(node => node.pos[0] > anchor.pos[0]);
        const left = after ? x(anchor.pos[0] + anchor.size[0]) - width : x(anchor.pos[0]);
        list.style.left = `${Math.max(base.left + 8, Math.min(left, base.right - width - 8))}px`;
        list.style.top = `${Math.max(base.top + 8, Math.min(y(anchor.pos[1] + anchor.size[1]) + 10, base.bottom - height - 8))}px`;
    }

    /** Brings the node and the plan's new ones into sight: moved as little as that takes, smaller only when they do not fit. */
    function bring() {
        view.ds.scale = before.scale;
        [view.ds.offset[0], view.ds.offset[1]] = before.offset;
        const nodes = Object.values(plan?.nodes || {});
        if (nodes.length) {
            const boxes = [boxOf(anchor.pos, anchor.size), ...nodes.map(node => boxOf(node.pos, node.size))];
            const [left, top] = [0, 1].map(at => Math.min(...boxes.map(box => box[at])));
            const [right, bottom] = [2, 3].map(at => Math.max(...boxes.map(box => box[at])));
            const area = seen(), canvas = view.canvas.getBoundingClientRect();
            const edge = [area.left - canvas.left, area.top - canvas.top];
            const fits = Math.min((area.width - 2 * MARGIN) / (right - left), (area.height - 2 * MARGIN) / (bottom - top));
            view.ds.scale = Math.min(before.scale, Math.max(LEAST_SCALE, fits));
            const into = (at, low, high, room) => {
                const [from, to] = [(low + view.ds.offset[at]) * view.ds.scale, (high + view.ds.offset[at]) * view.ds.scale];
                const least = edge[at] + MARGIN, most = edge[at] + room - MARGIN;
                const shift = from < least ? least - from : to > most ? Math.max(most - to, least - from) : 0;
                view.ds.offset[at] += shift / view.ds.scale;
            };
            into(0, left, right, area.width);
            into(1, top, bottom, area.height);
        }
        moved = `${view.ds.scale},${view.ds.offset.join()}`;
        view.setDirty?.(true, true);
    }

    frame = requestAnimationFrame(put);
    return {
        list,
        /** The rows [{name, note, lacks}] to choose from. */
        choices(rows) {
            const items = rows.map(({ name, note, lacks }, index) => {
                const item = el('div', 'anomalous-tab-row');
                item.setAttribute('role', 'option');
                if (lacks) item.setAttribute('aria-disabled', 'true');
                item.append(el('strong', '', name), el('small', '', note));
                item.onclick = () => onPick(index);
                item.onpointermove = event => (event.movementX || event.movementY) && onPoint(index); // not when the list comes up under the pointer
                return item;
            });
            list.replaceChildren(...items, el('div', 'anomalous-tab-foot', t('tabFoot')));
            drawn = '';
        },
        /** Draws `next` (null: nothing to draw) as the choice `index`; `hint`: what stays for the user to do; `can`: whether Tab puts it. */
        show(index, next, hint = '', can = true) {
            plan = next;
            for (const [key, node] of Object.entries(plan?.nodes || {})) node.pos = plan.spots[key];
            [...list.querySelectorAll('.anomalous-tab-row')].forEach((item, at) => item.setAttribute('aria-selected', String(at === index)));
            const foot = list.querySelector('.anomalous-tab-foot');
            foot.replaceChildren(...(hint ? [el('span', '', hint)] : []), t(can ? 'tabFoot' : 'tabFootLacks'));
            bring();
            drawn = '';
        },
        /** `kept`: something was put; else the view goes back where it was, unless the user has moved it since. */
        close(kept) {
            cancelAnimationFrame(frame);
            layer.remove();
            list.remove();
            if (kept || moved !== `${view.ds.scale},${view.ds.offset.join()}`) return;
            view.ds.scale = before.scale;
            [view.ds.offset[0], view.ds.offset[1]] = before.offset;
            view.setDirty?.(true, true);
        },
    };
}

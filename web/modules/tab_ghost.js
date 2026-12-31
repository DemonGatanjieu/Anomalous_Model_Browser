/**
 * What Tab shows (tab_complete.js): the chosen plan (tab_plan.js) over the canvas, its nodes as ComfyUI draws
 * them (tab_paint.js), half clear and in a dashed frame, its wires dashed, and the short list to choose from by
 * the node, off every node there (tab_view.js says where). A layer that follows the canvas as it moves and zooms;
 * the graph itself is not touched. Going through the list the view stays, unless what is chosen lies out of sight or
 * there is no place left for the list; it goes back when nothing is put. Runs only while the list is open.
 */

import { app } from '../../../scripts/app.js';
import { calledNode, say as t } from './tab_names.js';
import { paintNode } from './tab_paint.js';
import { socketSpot } from './tab_port.js';
import { alike, glide, standing, stopGlide, viewGoal, viewWith } from './tab_view.js';
import { el } from './ui_dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const head = () => globalThis.LiteGraph?.NODE_TITLE_HEIGHT || 30;

/** Where socket `slot` of `node` is, in graph units. */
function socketAt(node, slot, isInput) {
    if (node.graph) {
        const own = isInput ? node.getInputPos?.(slot) : node.getOutputPos?.(slot);
        if (own) return [own[0], own[1]];
        const old = node.getConnectionPos?.(isInput, slot);
        if (old) return [old[0], old[1]];
    }
    const [x, y] = socketSpot(node, slot, isInput);
    return [node.pos[0] + x, node.pos[1] + y];
}

/** Where a wire begins: at the socket, or at the bend it goes on from. */
const startOf = ({ from, slot, via }) => (via != null && from.graph?.getReroute?.(via)?.pos) || socketAt(from, slot, false);

const boxOf = ({ pos, size, flags, _collapsed_width: folded }) => [pos[0], pos[1] - head(), pos[0] + ((flags?.collapsed && folded) || size[0]), pos[1] + (flags?.collapsed ? 0 : size[1])];

function curve([x, y], [toX, toY]) {
    const bend = Math.max(20, Math.hypot(toX - x, toY - y) / 4); // as ComfyUI bends its own
    return `M${x} ${y}C${x + bend} ${y} ${toX - bend} ${toY} ${toX} ${toY}`;
}

const wireColour = (type) => {
    const colours = globalThis.LGraphCanvas?.link_type_colors || app.canvas?.default_connection_color_byType || {};
    return colours[type] || 'var(--amb-link)';
};

/**
 * The ghost and the list for `anchor`, the list off `beside` (nodes) too. `onPick(index)` when a row is pressed, `onPoint(index)`
 * when the pointer moves to one. {list, choices(rows), show(index, plan), close({kept, still})}.
 */
export function openGhost(anchor, { onPick, onPoint, beside = [] }) {
    const view = app.canvas;
    const home = document.querySelector('.graph-canvas-panel') || document.body;
    const before = viewGoal(view);
    const layer = el('div', 'anomalous-tab-layer');
    layer.setAttribute('aria-hidden', 'true');
    const wires = document.createElementNS(SVG, 'svg'), sheet = el('canvas');
    layer.append(wires, sheet);
    home.prepend(layer);
    const list = el('div', 'anomalous-tab-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('tabTitle'));
    list.append(el('div', 'anomalous-tab-wait', t('tabLooking')));
    document.body.append(list);
    let plan = null, frame = 0, drawn = '', goal = before;
    let stood = null; // where the list stands, px from the anchor
    let held = false; // the pointer has moved on it: it stays there, or that would be on another row
    list.onpointerleave = () => { held = false; };
    const shown = new Map(); // the boxes of the choices shown so far
    /** What is seen of the canvas: ComfyUI's side bar lies over the rest. */
    const seen = () => (home === document.body ? view.canvas : home).getBoundingClientRect();
    const boxes = () => Object.values(plan?.nodes || {}).map(boxOf);

    /** The view from `from` with the node and what is chosen in sight, and the list off them. */
    function showing(from, earlier = []) {
        if (!boxes().length) return from;
        const area = seen(), canvas = view.canvas.getBoundingClientRect();
        return viewWith(from, [boxOf(anchor), ...boxes()],
            [area.left - canvas.left, area.top - canvas.top, area.right - canvas.left, area.bottom - canvas.top], [list.offsetWidth, list.offsetHeight], earlier);
    }

    /** The plan's nodes on the sheet: for each, whether its name is there to read. Zoomed far out ComfyUI draws no words. */
    function paint(ratio, x, y, scale) {
        const { clientWidth: width, clientHeight: height } = layer;
        const [wide, high] = [Math.round(width * ratio), Math.round(height * ratio)];
        if (sheet.width !== wide || sheet.height !== high) Object.assign(sheet, { width: wide, height: high });
        const ctx = sheet.getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, wide, high);
        ctx.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * x, ratio * y);
        return Object.values(plan?.nodes || {}).map(node => paintNode(view, ctx, node) && !view.low_quality);
    }

    function put() {
        const area = view.canvas.getBoundingClientRect();
        const base = layer.getBoundingClientRect();
        const { offset, scale } = view.ds;
        const state = [area.left, area.top, area.width, area.height, scale, ...offset, ...anchor.pos, ...anchor.size, list.offsetHeight].join();
        frame = requestAnimationFrame(put);
        if (state === drawn) return;
        drawn = state;
        const x = value => (value + offset[0]) * scale + area.left, y = value => (value + offset[1]) * scale + area.top;
        const inLayer = ([left, top]) => [x(left) - base.left, y(top) - base.top];
        wires.replaceChildren(...(plan?.wires || []).map((wire) => {
            const path = document.createElementNS(SVG, 'path');
            path.setAttribute('d', curve(inLayer(startOf(wire)), inLayer(socketAt(wire.to, wire.target, true))));
            path.setAttribute('stroke', wireColour(wire.from.outputs[wire.slot].type));
            return path;
        }));
        const painted = paint(window.devicePixelRatio || 1, ...inLayer([0, 0]), scale);
        layer.replaceChildren(wires, sheet, ...Object.values(plan?.nodes || {}).map((node, at) => {
            const [left, top] = inLayer([node.pos[0], node.pos[1] - head()]);
            const box = el('div', 'anomalous-tab-node');
            box.dataset.type = node.type;
            Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${node.size[0] * scale}px`, height: `${(node.size[1] + head()) * scale}px`,
                fontSize: `${Math.min(15, Math.max(11, 14 * scale))}px` });
            if (!painted[at]) box.append(el('span', '', calledNode(node)));
            return box;
        }));
        if (!held || !list.querySelector('[aria-selected="true"]:hover')) placeList(area);
    }

    /** The list by the node, off all others and off the choices shown so far; at once where it stands when the view has come to rest. */
    function placeList(canvas) {
        const area = seen(), { offset, scale } = viewGoal(view);
        const onPage = box => box.map((value, at) => (value + offset[at % 2]) * scale + (at % 2 ? canvas.top : canvas.left));
        const by = onPage(boxOf(anchor)), main = [by, ...[...beside.map(boxOf), ...boxes()].map(onPage)];
        const rest = [...(view.graph?._nodes || []).filter(node => node !== anchor && !beside.includes(node)).map(boxOf), ...[...shown.values()].flat()].map(onPage);
        const { spot } = standing([list.offsetWidth, list.offsetHeight], [area.left, area.top, area.right, area.bottom], by, main, rest, stood);
        stood = [spot[0] - by[0], spot[1] - by[1]];
        [list.style.left, list.style.top] = spot.map(value => `${value}px`);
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
                // Not when the list comes up under the pointer, nor while the button is still down from drawing a wire.
                item.onpointermove = (event) => {
                    if (event.buttons || !(event.movementX || event.movementY)) return;
                    held = true;
                    onPoint(index);
                };
                return item;
            });
            list.replaceChildren(...items, el('div', 'anomalous-tab-foot', t('tabFoot')));
            drawn = '';
        },
        /** Draws `next` (null: nothing to draw) as the choice `index`; `hint`: what stays for the user to do; `can`: whether Tab puts it. */
        show(index, next, hint = '', can = true) {
            plan = next;
            for (const [key, node] of Object.entries(plan?.nodes || {})) {
                node.pos = plan.spots[key];
                for (const [widget, value] of plan.values?.[key] || []) widget.value = value; // seen as they will be put on
            }
            [...list.querySelectorAll('.anomalous-tab-row')].forEach((item, at) => item.setAttribute('aria-selected', String(at === index)));
            const foot = list.querySelector('.anomalous-tab-foot');
            foot.replaceChildren(...(hint ? [el('span', '', hint)] : []), t(can ? 'tabFoot' : 'tabFootLacks'));
            glide(view, goal = showing(viewGoal(view), [...shown.values()].flat()));
            shown.set(index, boxes());
            drawn = '';
        },
        /** The view goes back where it was, `kept` (the choice was put): with that in sight. `still`, or once the user has moved it, it stays. */
        close({ kept = false, still = false } = {}) {
            cancelAnimationFrame(frame);
            layer.remove();
            list.remove();
            if (still) stopGlide();
            else if (alike(viewGoal(view), goal)) glide(view, kept ? showing(before) : before);
        },
    };
}

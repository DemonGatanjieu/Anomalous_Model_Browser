/**
 * The wire the user is drawing with the button still down, for Tab (tab_complete.js): from which socket, and how to let go of it
 * as if it had never been taken. ComfyUI's own drag is only read until Tab asks for it; without Tab a release goes its usual way.
 * Letting go is the browser's own word for "this press is off" (pointercancel), which both of ComfyUI's canvases, the classic one
 * and Nodes 2.0, take back their wire on: nothing is dropped, so no search box opens, and the button's later release finds nothing
 * to end. The pointer is followed only from a press on the canvas to its release.
 */

import { app } from '../../../scripts/app.js';

let held = null; // the press under way: { pointerId, clientX, clientY }, where the pointer is now

function follow(event) {
    if (event.pointerId !== held?.pointerId) return;
    if (event.type === 'pointermove' && event.buttons & 1) Object.assign(held, { clientX: event.clientX, clientY: event.clientY });
    else release();
}

const EVENTS = ['pointermove', 'pointerup', 'pointercancel'];

function release() {
    held = null;
    for (const type of EVENTS) window.removeEventListener(type, follow, true);
}

/** Follows the press `event` (a pointerdown on the canvas) until it ends. */
export function followPress(event) {
    release();
    if (event.button) return;
    held = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    for (const type of EVENTS) window.addEventListener(type, follow, true);
}

const connector = () => app.canvas?.linkConnector;

/** Whether a wire is being drawn: with the button down, for ComfyUI keeps one while its search box is open too. */
export const drawingWire = () => Boolean(held && connector()?.isConnecting);

/**
 * The socket that wire goes from: { node, slot, side: 'out' | 'in', type, via, at: { clientX, clientY } }, or null for several at
 * once and for a subgraph's own edge. A wire taken off an input it was in goes from the output it came from, as ComfyUI has it.
 */
export function drawnPort() {
    const links = connector().renderLinks, [link] = links;
    const side = link?.toType === 'input' ? 'out' : 'in';
    const socket = link?.node?.[side === 'out' ? 'outputs' : 'inputs']?.[link.fromSlotIndex];
    if (links.length !== 1 || !socket || link.node.graph !== app.canvas.graph) return null;
    return { node: link.node, slot: link.fromSlotIndex, side, type: String(socket.type), via: side === 'out' ? link.fromReroute?.id : undefined,
        at: { clientX: held.clientX, clientY: held.clientY } };
}

/** Lets go of the wire; whether it is gone. */
export function dropWire() {
    app.canvas.canvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: held.pointerId, pointerType: 'mouse', isPrimary: true, bubbles: true }));
    return !connector().isConnecting;
}

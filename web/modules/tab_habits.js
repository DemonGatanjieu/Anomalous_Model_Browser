/**
 * The wires the user draws by hand, told to the server (api/wire_habits.py) so Tab soon offers what they do: drawn from socket to
 * socket, let go on ComfyUI's search box, or put on by Tab as the very thing chosen. ComfyUI says so itself (its link connector's
 * events, heard for a hand on the mouse only), so what a workflow, a template, a combo or an AI brings on is never among them.
 * A wire counts once it has stood for a while: one pulled out or taken back at once is none, nor is the same one plugged in again.
 * Sent are two node types, what the wire carries and the input's own name; no title, no value. Nothing while Tab is switched off.
 */

import { app } from '../../../scripts/app.js';
import { linkOf } from './mcp_canvas_brief.js';

const STAY = 8000;    // ms a wire has to stand
const MOST_KEPT = 2000;
const QUERY = 1000;   // characters of a question to the server (its limit is 1024)
const waiting = new Map(); // the place a wire goes into -> the wire, with when it came
const counted = new Set(); // the wires that were counted already
let timer = 0, enabled = () => true, refused = false;

const root = () => app.rootGraph || app.graph;
/** The graph a wire was drawn in, by its number: Ctrl+Z makes a subgraph anew. */
const graphOf = id => [root(), ...(root()?.subgraphs?.values?.() || [])].find(g => g?.id === id);

/** What the wire `link` of graph `g` is: { place, key, wire }, or null for one that ends at a subgraph's edge. */
function read(g, link) {
    const from = g?.getNodeById(link?.origin_id), to = from && g.getNodeById(link.target_id);
    const output = from?.outputs?.[link.origin_slot], input = to?.inputs?.[link.target_slot];
    if (!output || !input) return null;
    const place = JSON.stringify([root().id, g.id, to.id, input.name]);
    return { place, key: JSON.stringify([place, to.type, from.id, from.type, output.name]),
        wire: { from: from.type, kind: String(output.type), to: to.type, input: input.name, ...(input.widget && { box: true }) } };
}

/** Whether what was noted still stands. */
function stands({ graph, link, key }) {
    const g = graphOf(graph), now = g && linkOf(g, link);
    return Boolean(now) && read(g, now)?.key === key;
}

function note(g, link) {
    const found = enabled() && !refused && read(g, link);
    if (!found) return;
    waiting.delete(found.place);
    if (counted.has(found.key)) return;
    waiting.set(found.place, { ...found, graph: g.id, link: link.id, since: performance.now() });
    timer ||= setTimeout(settle, STAY);
}

async function settle() {
    const ripe = [...waiting].filter(([, item]) => performance.now() - item.since >= STAY - 50);
    ripe.forEach(([place]) => waiting.delete(place));
    const first = Math.min(...[...waiting.values()].map(item => item.since));
    timer = waiting.size ? setTimeout(settle, Math.max(50, first + STAY - performance.now())) : 0;
    const stood = ripe.map(([, item]) => item).filter(stands);
    if (!stood.length) return;
    if (counted.size > MOST_KEPT) counted.clear();
    stood.forEach(item => counted.add(item.key));
    try {
        const response = await fetch('/anomalous/wire_habits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ wires: stood.map(item => item.wire) }) });
        refused = response.status === 403; // another device looking on: nothing is kept for it
        if (!response.ok && !refused) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
        console.warn('[AMB] Tab: could not keep what was wired by hand:', error);
    }
}

/** The wires that stand and are not told yet, the newest, for a question to the server: it counts them for its answer only. */
export function freshWires() {
    const wires = [];
    for (const item of [...waiting.values()].reverse()) {
        if (stands(item) && JSON.stringify([...wires, item.wire]).length <= QUERY) wires.push(item.wire);
    }
    return wires.length ? { fresh: JSON.stringify(wires) } : {};
}

/** Notes the wires at `node` that came with the choice Tab put on: those the user chose, not what was fed along with them. */
export function noteChosen(g, node, wires) {
    for (const { from, to, target } of wires) {
        if (from === node || to === node) note(g, linkOf(g, to.inputs[target].link));
    }
}

/** Listens from now on; `on()`: whether Tab is switched on. */
export function watchHabits(on) {
    enabled = on;
    const events = app.canvas?.linkConnector?.events;
    events?.addEventListener('link-created', ({ detail }) => note(app.canvas.graph, detail));
    // The end of a wire that was there, put elsewhere: ComfyUI names what was dragged, the wire is the newest at its other end.
    for (const type of ['input-moved', 'output-moved']) {
        events?.addEventListener(type, ({ detail: { node, fromSlotIndex: slot, toType } }) => {
            const id = toType === 'input' ? node.outputs?.[slot]?.links?.at(-1) : node.inputs?.[slot]?.link;
            if (id != null) note(app.canvas.graph, linkOf(app.canvas.graph, id));
        });
    }
}

// Which wires count as drawn by hand for Tab (web/modules/tab_habits.js): the ones ComfyUI says a hand has put in and that are still
// there a while later, each once; what they are told by is node types and socket names, nothing the user wrote.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mock } from 'node:test';

registerHooks({
    resolve(specifier, context, next) {
        return specifier.endsWith('scripts/app.js') ? { url: 'virtual:app.js', shortCircuit: true } : next(specifier, context);
    },
    load(url, context, next) {
        return url === 'virtual:app.js' ? { format: 'module', source: 'export const app = globalThis.testApp;', shortCircuit: true } : next(url, context);
    },
});

let clock = 0;
globalThis.performance = { now: () => clock };
mock.timers.enable({ apis: ['setTimeout'] });
const pass = async (ms) => { clock += ms; mock.timers.tick(ms); await new Promise(resolve => setImmediate(resolve)); };

class Graph {
    constructor(id) { Object.assign(this, { id, nodes: new Map(), links: new Map(), serial: 0 }); }
    getNodeById(id) { return this.nodes.get(id) || null; }
    getLink(id) { return this.links.get(id); }
    add(id, type) {
        const node = { id, type, title: 'my secret title', graph: this, outputs: [{ name: 'IMAGE', label: 'my label', type: 'IMAGE', links: [] }],
            inputs: [{ name: 'images', label: 'my label', type: 'IMAGE', link: null }, { name: 'text', type: 'STRING', link: null, widget: { name: 'text' } }] };
        this.nodes.set(id, node);
        return node;
    }
    cut(node, slot) { this.links.delete(node.inputs[slot].link); node.inputs[slot].link = null; }
    wire(from, to, slot = 0) {
        const link = { id: ++this.serial, origin_id: from.id, origin_slot: 0, target_id: to.id, target_slot: slot };
        this.links.set(link.id, link);
        from.outputs[0].links.push(link.id);
        to.inputs[slot].link = link.id;
        return link;
    }
}
const g = new Graph('one'), events = new EventTarget();
globalThis.testApp = { graph: g, canvas: { graph: g, linkConnector: { events } } };
const sent = [];
let status = 200;
globalThis.fetch = async (_url, { body }) => { sent.push(JSON.parse(body).wires); return { ok: status === 200, status }; };
const drawn = link => events.dispatchEvent(Object.assign(new Event('link-created'), { detail: link }));

const { freshWires, noteChosen, watchHabits } = await import('../web/modules/tab_habits.js');
let on = true;
watchHabits(() => on);
const [decode, save, blur] = [g.add(1, 'VAEDecode'), g.add(2, 'SaveImage'), g.add(3, 'ImageBlur')];
const one = { from: 'VAEDecode', kind: 'IMAGE', to: 'SaveImage', input: 'images' };

// Told once it has stood; a question before that takes it along. No word the user wrote is in it.
drawn(g.wire(decode, save));
assert.deepEqual(freshWires(), { fresh: JSON.stringify([one]) });
await pass(4000);
assert.deepEqual(sent, []);
await pass(4000);
assert.deepEqual(sent.splice(0), [[one]]);
assert.deepEqual(freshWires(), {});

// The same one pulled out and plugged in again, as often as may be: not again.
for (let times = 3; times; times -= 1) { g.cut(save, 0); drawn(g.wire(decode, save)); await pass(9000); }
assert.deepEqual(sent, []);

// Pulled out at once, or another put in its place: only what stands.
drawn(g.wire(blur, save));
await pass(1000);
g.cut(save, 0);
assert.deepEqual(freshWires(), {});
drawn(g.wire(decode, blur));
await pass(2000);
g.cut(blur, 0);
drawn(g.wire(save, blur));
await pass(9000);
assert.deepEqual(sent.splice(0), [[{ from: 'SaveImage', kind: 'IMAGE', to: 'ImageBlur', input: 'images' }]]);

// Ctrl+Z makes every node anew: the wire is looked up by its numbers. On another workflow it is not there to be looked up.
const other = g.add(4, 'SaveImage');
drawn(g.wire(decode, other));
g.nodes.set(1, { ...decode });
g.nodes.set(4, { ...other });
await pass(9000);
assert.deepEqual(sent.splice(0), [[one]]);
drawn(g.wire(decode, g.add(5, 'SaveImage')));
globalThis.testApp.graph = new Graph('two');
await pass(9000);
assert.deepEqual(sent, []);
globalThis.testApp.graph = g;

// The end of a wire put elsewhere: ComfyUI names what was dragged.
const third = g.add(6, 'SaveImage');
g.wire(decode, third);
events.dispatchEvent(Object.assign(new Event('input-moved'), { detail: { node: decode, fromSlotIndex: 0, toType: 'input' } }));
await pass(9000);
assert.deepEqual(sent.splice(0), [[one]]);

// What Tab put on: the wires at the node it was asked for, not those fed along with it; a box of a node says so.
const [text, more] = [g.add(7, 'ImageBlur'), g.add(8, 'VAELoader')];
const plan = [{ from: decode, to: text, target: 1 }, { from: more, to: text, target: 0 }];
g.wire(decode, text, 1);
g.wire(more, text);
noteChosen(g, decode, plan);
await pass(9000);
assert.deepEqual(sent.splice(0), [[{ from: 'VAEDecode', kind: 'IMAGE', to: 'ImageBlur', input: 'text', box: true }]]);

// Switched off, or an end at a subgraph's edge: nothing. Another device looking on is refused once and says no more.
on = false;
drawn(g.wire(decode, g.add(9, 'SaveImage')));
on = true;
drawn({ id: 99, origin_id: -10, origin_slot: 0, target_id: 2, target_slot: 0 });
drawn(null);
await pass(9000);
assert.deepEqual(sent, []);
status = 403;
drawn(g.wire(decode, g.add(10, 'SaveImage')));
await pass(9000);
assert.equal(sent.splice(0).length, 1);
drawn(g.wire(decode, g.add(11, 'SaveImage')));
await pass(9000);
assert.deepEqual(sent, []);

console.log('tab_habits ok');

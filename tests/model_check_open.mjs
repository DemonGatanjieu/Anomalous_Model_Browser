import assert from 'node:assert/strict';
import './load_order/page.mjs';

const host = {};
globalThis.__loadOrderStand = host;
globalThis.window = { addEventListener() {}, anomalous_hash_cache: {} };
globalThis.localStorage = { getItem: () => null };
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
let banner;
const body = { append(node) { banner = node; } };
const element = () => ({ children: [], append(...items) { this.children.push(...items); },
    setAttribute() {}, remove() {}, replaceChildren(...items) { this.children = items; } });
globalThis.document = { createElement: element, querySelector: () => null, body, documentElement: { lang: 'en' } };
let disk = null;
host.getUserData = async () => disk ? { ok: true, json: async () => structuredClone(disk) } : { status: 404 };
host.storeUserData = async (_, data) => { disk = structuredClone(data); };
const { beforeWorkflowConfigure, checkOpenWorkflow, currentIdentity, loadMemory } = await import('../web/modules/model_check_open.js');

const makeNode = (id, name, hash, choices) => ({
    id, type: 'CheckpointLoaderSimple', properties: { models: [{ name, hash, hash_type: 'SHA256' }] },
    widgets: [{ name: 'ckpt_name', type: 'combo', value: name, options: { values: choices } }],
});
const makeGraph = (id, nodes) => ({ id, _nodes: nodes, getNodeById: key => nodes.find(node => node.id === key) });
const hit = 'a'.repeat(64);
const missing = 'b'.repeat(64);
const nodes = [makeNode(1, 'old.gguf', hit, ['new.gguf']), makeNode(2, 'missing.gguf', missing, [])];
host.graph = makeGraph('first', nodes);
let calls = 0;
globalThis.fetch = async (url, { body }) => {
    assert.equal(url, '/anomalous/resolve_hash_batch');
    calls++;
    const results = JSON.parse(body).items.map(item => ({ key: item.key, result: item.hash === hit
        ? { found: true, matched_by_hash: true, filename: 'new.gguf' } : { found: false } }));
    return { ok: true, json: async () => ({ results }) };
};
await checkOpenWorkflow(() => null);
assert.equal(nodes[0].widgets[0].value, 'new.gguf');
assert.equal(nodes[1].widgets[0].value, 'missing.gguf');
assert.equal(currentIdentity().key, 'first');
assert.equal(calls, 1);
console.log('mixed workflow batch requests:', calls);

const run = () => checkOpenWorkflow(() => null);
const select = (node, value) => {
    const widget = node.widgets[0];
    widget.value = value;
    widget.callback(value);
};
const duplicates = () => [1, 2].map(id => makeNode(id, 'missing.gguf', missing, ['mine.gguf', 'other.gguf']));
const open = (key, rows) => {
    beforeWorkflowConfigure({ id: key });
    host.graph = makeGraph(key, rows);
    return run();
};
const rows = duplicates();
await open('twins', rows);
// A pending reread must keep the newest choice and unrelated data already on disk.
const readGate = Promise.withResolvers();
const getUserData = host.getUserData;
disk = { workflows: { prior: { sig: 'previous', picks: { from: { to: 'kept.gguf' } } } } };
host.getUserData = async () => { await readGate.promise; return getUserData(); };
select(rows[0], 'other.gguf');
select(rows[0], 'mine.gguf');
const latest = loadMemory();
readGate.resolve();
await latest;
host.getUserData = getUserData;
assert.equal(disk.workflows.prior.picks.from.to, 'kept.gguf');
assert.equal(disk.workflows.twins.picks['missing.gguf'].to, 'mine.gguf');
const restored = duplicates();
await open('twins', restored);
assert.deepEqual(restored.map(row => row.widgets[0].value), ['mine.gguf', 'mine.gguf']);
const undo = banner.children[2].children[0].onclick;
select(restored[1], 'other.gguf'); // Undo touches only the widget still holding the automatic choice.
await undo();
assert.deepEqual(restored.map(row => row.widgets[0].value), ['missing.gguf', 'other.gguf']);
const again = duplicates();
await open('twins', again);
assert.deepEqual(again.map(row => row.widgets[0].value), ['missing.gguf', 'other.gguf']);
const independent = duplicates();
await open('different', independent);
assert.ok(independent.every(row => row.widgets[0].value === 'missing.gguf'));
await undo(); // an old banner cannot act on the new graph
assert.equal(currentIdentity().key, 'different');

const fetchNow = globalThis.fetch;
const pending = Promise.withResolvers();
globalThis.fetch = async (...args) => { await pending.promise; return fetchNow(...args); };
const old = open('slow', duplicates());
globalThis.fetch = fetchNow;
await open('quick', []);
pending.resolve();
await old;
assert.equal(currentIdentity().key, 'quick');
assert.equal(currentIdentity().originals.size, 0);

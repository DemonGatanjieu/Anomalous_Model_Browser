// ComfyUI's page opens without waiting for every model's fingerprint (web/hash_resolver.js): what is saved before they
// are read keeps the fingerprints the workflow had, and gets this computer's own once they are there.
import assert from 'node:assert/strict';
import './load_order/page.mjs';

class Graph {
    constructor(data) {
        this.data = data;
        this._nodes = data.nodes;
    }
    serialize() {
        return structuredClone(this.data);
    }
}
const kept = { hash: 'a'.repeat(64), size: 5 };
const graph = new Graph({
    nodes: [{ id: 1, type: 'LoraLoader', widgets_values: ['kept.safetensors'] }, { id: 2, type: 'LoraLoader', widgets_values: ['own.safetensors'] }],
    extra: { anomalous_hashes: { '1_kept.safetensors': kept } },
});
let extension;
globalThis.window = {};
globalThis.localStorage = { getItem: () => null };
globalThis.__loadOrderStand = { graph, registerExtension: (made) => { extension = made; } };
let answer;
globalThis.fetch = () => new Promise((resolve) => { answer = resolve; });
await import('../web/hash_resolver.js');

assert.equal(extension.setup(), undefined, 'nothing for ComfyUI to wait for');
assert.deepEqual(graph.serialize().extra.anomalous_hashes, { '1_kept.safetensors': kept }, 'before they are read: what the workflow had');

const own = { hash: 'b'.repeat(64), size: 7 };
answer({ json: async () => ({ hashes: { 'own.safetensors': own } }) });
await window.anomalous_hashes_ready;
assert.deepEqual(graph.serialize().extra.anomalous_hashes, { '1_kept.safetensors': kept, '2_own.safetensors': own }, 'then this computer’s own too');
console.log('hash_start: ok');

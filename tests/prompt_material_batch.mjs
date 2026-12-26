import assert from 'node:assert/strict';
import { loadPromptSourceCards } from '../web/modules/prompt_material_source.js';

const signal = new AbortController().signal;
const requests = [];
const rows = Array.from({ length: 121 }, (_, i) => ({
    filename: 'frame-' + i + '.json', name: 'Frame ' + i, tags: ['Comic'],
    positive: 'Full positive prompt ' + i, negative: i === 0 ? 'Full negative prompt' : '',
}));

function response(materials, next_prompt_offset) {
    return { ok: true, json: async () => ({ status: 'success', materials, next_prompt_offset }) };
}
globalThis.fetch = async (url, options) => {
    assert.equal(options.signal, signal);
    requests.push(url);
    return response(rows, null);
};
const cards = await loadPromptSourceCards(signal);
assert.deepEqual(requests, ['/anomalous/materials?category=prompts&prompt_texts=1&prompt_offset=0']);
assert.equal(cards.length, 122);
assert.deepEqual(cards[1], { id: 'mat_negative_frame-0.json', filename: 'frame-0.json',
    title: 'Frame 0', content: 'Full negative prompt', role: 'negative', group: 'Comic', timestamp: 0 });
assert.equal(cards.at(-1).content, 'Full positive prompt 120');

requests.length = 0;
globalThis.fetch = async (url) => {
    requests.push(url);
    return requests.length === 1 ? response(rows.slice(0, 2), 2) : response(rows.slice(1), null);
};
assert.deepEqual(await loadPromptSourceCards(signal), cards);
assert.equal(requests.length, 2);
assert.match(requests[1], /prompt_offset=2$/);

globalThis.fetch = async () => response([], 0);
await assert.rejects(loadPromptSourceCards(signal), /materialLoadError/);

const stopped = new AbortController();
stopped.abort();
globalThis.fetch = async () => assert.fail('Aborted loads must make no request');
await assert.rejects(loadPromptSourceCards(stopped.signal), { name: 'AbortError' });
console.log('prompt_material_batch: ok');

// A job sheet frame kept in the prompt library (web/modules/prompt_material_source.js savePromptFrame): its first
// positive and first negative as one prompt, every other box as one more named after it, all under the workflow's
// name (the prompt's tag, its group in Prompt Studio), the main one saved last so it is listed first; counted in cards,
// a prompt saved before counted apart. Only the server is stood in for.
import assert from 'node:assert/strict';
import { savePromptFrame } from '../web/modules/prompt_material_source.js';

const posted = [];
let duplicateNames = new Set();
globalThis.fetch = async (url, options) => {
    assert.equal(url, '/anomalous/save_prompt_plan');
    const body = JSON.parse(options.body);
    posted.push(body);
    if (duplicateNames.has(body.name)) {
        return { ok: false, status: 409, json: async () => ({ status: 'duplicate', name: body.name, filename: 'old.json' }) };
    }
    return { ok: true, status: 200, json: async () => ({ status: 'success', filename: `material_${posted.length}.json` }) };
};

const cards = [
    { role: 'positive', text: 'comic, 1girl, jumping', label: '正向 #6' },
    { role: 'negative', text: 'lowres', label: '反向 #7' },
    { role: 'positive', text: 'detailed face, smiling', label: '文本 #10' },
];
const counts = await savePromptFrame({ name: '雪夜 · 第 1 格', group: '雪夜', cards });
assert.deepEqual(counts, { saved: 3, duplicate: 0 }, 'three cards: the pair is two');
assert.deepEqual(posted.map(body => body.name), ['雪夜 · 第 1 格 · 文本 #10', '雪夜 · 第 1 格'], 'the other box first, the main pair last');
assert.deepEqual(posted.map(body => body.tags), [['雪夜'], ['雪夜']], 'under the workflow\'s name');
assert.equal(posted[1].plan.positive, 'comic, 1girl, jumping');
assert.equal(posted[1].plan.negative, 'lowres');
assert.equal(posted[0].plan.positive, 'detailed face, smiling');
assert.equal(posted[0].plan.negative, '');

// Saved before: counted apart; a frame with only a negative; no workflow name: no group.
posted.length = 0;
duplicateNames = new Set(['雪夜 · 第 2 格']);
assert.deepEqual(await savePromptFrame({ name: '雪夜 · 第 2 格', group: '', cards: [cards[1]] }), { saved: 0, duplicate: 1 });
assert.deepEqual(posted[0].tags, []);
assert.equal(posted[0].plan.positive, '');

// A long workflow name is cut to what a tag holds.
posted.length = 0;
duplicateNames = new Set();
await savePromptFrame({ name: 'x', group: 'w'.repeat(80), cards: [cards[0]] });
assert.equal(posted[0].tags[0].length, 60);
console.log('prompt_frame_keep: ok');

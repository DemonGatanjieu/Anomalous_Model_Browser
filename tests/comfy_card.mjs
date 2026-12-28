// node tests/comfy_card.mjs — ComfyUI's own workflow on a details page (comfy_card.js): shown without a card; made one
// once something is saved with it, with what was changed on the page going along and ComfyUI's file never written. And
// the list (ui_comfy_cards.js): AMB's card of the very same is told from one that only has the name.
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)) };
await import('./load_order/page.mjs');
const { cardName, comfyPath, pageToCard, readComfyPage } = await import('../web/modules/comfy_card.js');
const { editsOf, putEdits } = await import('../web/modules/page_edits.js');
const { comfyPlaces } = await import('../web/modules/ui_comfy_cards.js');
const { twinsOf } = await import('../web/modules/comfy_twins.js');
const { cardFile } = await import('../web/modules/ui_recipe_metadata.js');

const workflow = { nodes: [{ id: 3, type: 'KSampler', widgets_values: [7, 'fixed', 20, 5] }], links: [] };
const calls = [];
let readable = true;
globalThis.fetch = async (url, options = {}) => {
    const { pathname, searchParams } = new URL(url, 'http://x');
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push([options.method || 'GET', pathname.split('/').pop(), body]);
    const answers = {
        comfy_workflow: () => ({ status: 'success', data: { workflow, timestamp: 1000, node_signature: 'n', parameter_signature: { value: `of ${searchParams.get('path')}` } } }),
        save_recipe: () => ({ status: 'success', filename: 'made.json' }),
        save_parameter: () => ({ status: 'success' }),
        recipe_full: () => (readable ? { status: 'success', data: { name: '两遍', tags: [], workflow, presentation: { made: true } } } : null),
    };
    const answer = answers[pathname.split('/').pop()]?.();
    return { ok: Boolean(answer), status: answer ? 200 : 500, json: async () => answer || {} };
};

// 1. A page's key says whose it is; a card's name has its limit.
assert.deepEqual([comfyPath('comfy:人像/两遍.json'), comfyPath('card.json'), comfyPath(null)], ['人像/两遍.json', '', '']);
assert.equal(cardName(`  ${'长'.repeat(200)} `).length, 120);

// 2. Looking makes nothing.
const page = await readComfyPage('人像/两遍.json', '两遍');
assert.deepEqual([page.filename, page.history, page.recipe.name, page.recipe.workflow_scope, page.recipe.node_signature], ['comfy:人像/两遍.json', [], '两遍', 'complete', 'n']);
assert.deepEqual(page.recipe.workflow.nodes, workflow.nodes);
assert.deepEqual(calls.map(([method, name]) => `${method} ${name}`), ['GET comfy_workflow']);

// 3. The first thing saved makes the card; the page's changes are the card's from then on.
const edit = { node: 3, type: 'KSampler', index: 2, name: 'steps', value: 33 };
putEdits(page.filename, null, [edit]);
calls.length = 0;
assert.equal(await pageToCard(page.filename, page.recipe, null), 'made.json');
const [, , saved] = calls.find(([, name]) => name === 'save_recipe');
assert.deepEqual([saved.name, saved.workflow_scope, saved.workflow.nodes[0].widgets_values[2], saved.thumbnail], ['两遍', 'complete', 20, null], 'as the file has it, not as changed');
assert.deepEqual([editsOf('made.json', null), editsOf(page.filename, null)], [[edit], []]);
assert.deepEqual(page.recipe.presentation, { made: true }, 'the page goes on with what the card holds');
assert.ok(!calls.some(([method, name]) => method !== 'GET' && !['save_recipe', 'save_parameter'].includes(name)), 'only AMB\'s own is written');
readable = false; // the card is there: that is no reason to make another
assert.equal(await pageToCard('comfy:x.json', { ...page.recipe }, null), 'made.json');

// 4. What saves asks the open page for its card; a card's page answers at once.
assert.equal(await cardFile({ recipeDetailFilename: 'a.json' }), 'a.json');
assert.equal(await cardFile({ recipeDetailFilename: null, recipeDetailCard: async () => 'made.json' }), 'made.json');

// 5. The list: one of the same name and values, or with those AMB's card had before it was changed, is there once; one changed in ComfyUI stands beside AMB's.
{
    const press = place => ({ dataset: { place }, children: [{}, {}], setAttribute(name, value) { this[name] = value; } });
    const presses = ['all', 'amb', 'comfy'].map(press);
    const amb = (name, value) => ({ data: { name, parameter_signature: { value } } });
    const row = (name, signature) => ({ path: `${name}.json`, name, signature, modified: 1 });
    const records = [amb('同一个', 's1'), amb('改过', 's2'), amb('只在 AMB', 's3')];
    const owner = { recipeRecords: records, comfyFlows: [row('同一个', 's1'), row('改过', 's9'), row('只在 ComfyUI', 's4'), row('读不出')], recipePlaces: { children: presses, setAttribute() {} } };
    const counts = () => presses.map(({ children }) => children[1].textContent);
    const all = comfyPlaces(owner, records);
    assert.deepEqual([all.place, all.cards.length, all.flows.map(({ row: { name } }) => name)], ['all', 3, ['改过', '只在 ComfyUI', '读不出']]);
    assert.deepEqual(counts(), [6, 3, 4]);
    assert.deepEqual([all.twins.get(records[0]).row.name, all.twins.get(records[0]).apart], ['同一个', false]);
    records[1].data.earlier_signatures = ['s0', 's9']; // changed in AMB since it was ComfyUI's
    const once = comfyPlaces(owner, records);
    assert.deepEqual([once.flows.map(({ row: { name } }) => name), once.twins.get(records[1]).row.name, counts()], [['只在 ComfyUI', '读不出'], '改过', [5, 3, 4]]);
    owner.comfyFlows[0].name = '同一个 (2)'; // the copy's number
    records.push(amb('同一个', 's0'));
    records[3].data.earlier_signatures = ['s1'];
    assert.equal(comfyPlaces(owner, records).twins.get(records[0]).row.name, '同一个 (2)', 'the card with its values now, not one that had them');
    records.pop();
    owner.comfyFlows[0].name = '同一个';
    delete records[1].data.earlier_signatures;
    // changed in ComfyUI, and by its name and its own id still that workflow: there once, and said to be changed
    owner.comfyFlows[1].id = records[1].data.workflow_id = 'w1';
    records[2].data.workflow_id = 'w1'; // made from it, of another name
    const apart = comfyPlaces(owner, records);
    assert.deepEqual([apart.flows.map(({ row: { name } }) => name), apart.twins.get(records[1])], [['只在 ComfyUI', '读不出'], { row: owner.comfyFlows[1], apart: true }]);
    assert.deepEqual(twinsOf(records, owner.comfyFlows, 'b.json'), [], 'which card is asked by its file');
    records[1].filename = 'b.json';
    assert.deepEqual(twinsOf(records, owner.comfyFlows, 'b.json').map(({ row: { path }, state }) => [path, state]), [['改过.json', 'apart']]);
    assert.deepEqual(twinsOf(records, null, 'b.json'), [], 'ComfyUI\'s list not read yet');
    owner.comfyFlows.push({ ...row('改过', 's2'), path: '夹/改过.json', id: 'w1' }); // and one of another folder as the card is
    const both = comfyPlaces(owner, records).twins.get(records[1]);
    assert.deepEqual([both.row.path, both.apart], ['夹/改过.json', true]);
    owner.comfyFlows.pop();
    delete records[1].data.workflow_id;
    owner.recipePlace = 'comfy';
    const own = comfyPlaces(owner, records);
    assert.deepEqual([own.cards.length, own.flows.map(({ card }) => card?.data.name)], [0, ['同一个', undefined, undefined, undefined]], 'ComfyUI\'s own list has them all, the same one with its card');
    owner.recipeSearchQuery = 'comfyui';
    assert.deepEqual(comfyPlaces(owner, []).flows.map(({ row: { name } }) => name), ['只在 ComfyUI']);
    owner.recipeSearchQuery = '同一';
    owner.recipePlace = 'all';
    assert.equal(comfyPlaces(owner, []).flows.length, 1, 'its card not found by the search, it stands itself');
    owner.recipeSearchQuery = '';
    owner.recipeSelectedTags = new Set(['标签']);
    assert.equal(comfyPlaces(owner, records).flows.length, 0, 'tags are AMB\'s');
    Object.assign(owner, { comfyFlows: [], recipePlace: 'comfy', recipeSelectedTags: null });
    assert.deepEqual([comfyPlaces(owner, records).place, owner.recipePlaces.hidden], ['all', true], 'none in ComfyUI: no switch, AMB\'s cards');
}
console.log('comfy_card: ok');

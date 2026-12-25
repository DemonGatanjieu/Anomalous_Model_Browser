// node tests/compare_plan.mjs — 比一比 on a workflow's page (compare_plan.js): what was changed is offered whole and each
// change alone, over what is saved and without touching it; which sets are chosen when the page opens; what is written under
// each set; the pairs of the two at a time and who comes out best; and the pictures kept by values and seeds, each made
// once (compare_runs.js).
import assert from 'node:assert/strict';

const picture = (filename, stamp) => ({ filename, subfolder: '', folder: 'output', stamp });
const kept = new Map([['anomalous_compare_pictures', JSON.stringify({ pictures: [['same', picture('a.png', '"1-10"')], ['renumbered', picture('b.png', '"2-10"')], ['gone', picture('c.png', '"3-10"')]], seeds: [] })]]);
globalThis.localStorage = { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)) };
await import('./load_order/page.mjs');
const { MAX_SETS, chosenSets, firstChoice, hasWinner, pairsOf, seedsAt, setsOf, standings, valuesUnder } = await import('../web/modules/compare_plan.js');
const { editedOver } = await import('../web/modules/page_edits.js');
const { cellOf, missingOf } = await import('../web/modules/compare_runs.js');

const card = () => ({ workflow: { nodes: [
    { id: 3, type: 'KSampler', widgets_values: [7, 'randomize', 20, 5] },
    { id: 4, type: 'Power Lora Loader (rgthree)', widgets_values: [{}, { on: true, lora: 'old.safetensors', strength: 1 }] },
] }, params: {} });
const place = (node, index, name, a, b, part) => ({ scope: '', node: String(node), row: { index, name, a, b }, ...(part ? { part } : {}) });

// 1. Two changes: the saved ones, each alone, both. One change: it stands alone already.
const own = card();
const steps = { node: 3, type: 'KSampler', index: 2, name: 'steps', value: 33 };
const lora = { node: 4, type: 'Power Lora Loader (rgthree)', index: 1, name: 'lora_1', value: { on: true, lora: 'new.safetensors', strength: 0.5 } };
const both = editedOver(own, [steps, lora]);
const changes = [{ kind: 'value', label: '步数' }, { kind: 'model', to: 'new.safetensors' }];
const found = { changes, places: new Map([
    [changes[0], [place(3, 2, 'steps', 20, 33)]],
    [changes[1], [place(4, 1, 'lora_1', { on: true, lora: 'old.safetensors', strength: 1 }, lora.value, 'lora')]],
]) };
const presets = [{ filename: 'p.json', name: '快一点', data: card() }];
const words = change => `只改${change.label || change.to}`;
const all = () => setsOf({ own, ownName: '默认参数', presets, draft: { data: both, saved: null }, draftName: '几处都改', savedData: own, found, words });
{
    const sets = all();
    assert.deepEqual(sets.map(set => [set.name, set.change]), [['默认参数', ''], ['快一点', ''], ['只改步数', 'one'], ['只改new.safetensors', 'one'], ['几处都改', 'all']]);
    const [, , onlySteps, onlyLora, whole] = sets.map(set => set.data.workflow.nodes);
    assert.deepEqual([onlySteps[0].widgets_values[2], onlySteps[1].widgets_values[1].lora], [33, 'old.safetensors']);
    assert.deepEqual([onlyLora[0].widgets_values[2], onlyLora[1].widgets_values[1]], [20, { on: true, lora: 'new.safetensors', strength: 1 }], 'only the file of a LoRA row, its strength is another change');
    assert.equal(whole[0].widgets_values[2], 33);
    assert.equal(own.workflow.nodes[0].widgets_values[2], 20, 'what is saved stays as it is');
    assert.equal(all()[2].data, sets[2].data, 'the same object each time, so its picture and its values are looked up once');
    const one = setsOf({ own, ownName: 'own', presets: [], draft: { data: editedOver(card(), [steps]), saved: null }, draftName: '改过的', savedData: own, found: { changes: [changes[0]], places: found.places }, words });
    assert.deepEqual(one.map(set => set.id), ['own', 'draft']);
    const alike = setsOf({ own, ownName: 'own', presets: [], draft: { data: editedOver(card(), [steps, lora]), saved: null }, draftName: 'all', savedData: own, found, words: () => '只改 LoRA' });
    assert.deepEqual(alike.slice(1, 3).map(set => set.name), ['只改 LoRA', '只改 LoRA (2)']);
}

// 2. What is chosen when the page opens, and what others are measured against.
{
    const sets = all();
    assert.deepEqual(firstChoice(sets, null), ['own', sets[2].id, sets[3].id, 'draft']);
    assert.deepEqual(firstChoice(sets.slice(0, 2), null), ['own', 'set:p.json']);
    assert.deepEqual(firstChoice(sets.slice(0, 2), 'p.json'), ['own', 'set:p.json']);
    assert.deepEqual(firstChoice(sets.slice(0, 1), null), ['own'], 'a workflow with no preset and nothing changed');
    const many = [...sets.slice(0, 1), ...['a', 'b', 'c', 'd'].map(id => ({ id: `change:${id}`, change: 'one' })), { id: 'draft', change: 'all' }];
    assert.deepEqual(firstChoice(many, null), ['own', 'draft'], 'four changes alone would be too many pictures: one picks them');
    assert.deepEqual(chosenSets(sets, ['draft', 'own']).map(set => set.id), ['draft', 'own'], 'the first one chosen is compared with');
    assert.ok(MAX_SETS >= 5, 'the saved ones, three changes alone and all together fit');
}

// 3. Under each set what differs; the first one's own values of the same.
{
    const lists = { b: [{ kind: 'value', label: '步数', from: '20', to: '33' }, { kind: 'text', label: '提示词', was: 'a', now: 'b' }], c: [{ kind: 'value', label: '步数', from: '20', to: '12' }, { kind: 'switch', file: 'x', on: false }] };
    const [first, b, c] = valuesUnder([{ data: 'a' }, { data: 'b' }, { data: 'c' }], (_, data) => lists[data]);
    assert.deepEqual(first.map(change => change.to ?? change.on), ['20', true], 'each value once, and which way a switch stood');
    assert.deepEqual([b, c], [lists.b, lists.c]);
    assert.deepEqual(valuesUnder([], () => []), []);
}

// 4. Two at a time: two sets meet at every seed; more meet once each; the sides change; the best is told, or that there is none.
{
    assert.deepEqual(seedsAt([5, 90], 2), [7, 92]);
    const two = pairsOf(2, 3);
    assert.deepEqual(two.map(pair => pair.time).sort(), [0, 1, 2]);
    const four = pairsOf(4, 3);
    assert.equal(new Set(four.map(pair => [...pair.sides].sort().join())).size, 6);
    assert.deepEqual([...new Set(four.map(pair => pair.time))].sort(), [0, 1, 2], 'the seeds take turns');
    const sides = new Set(Array.from({ length: 60 }, () => pairsOf(2, 1)[0].sides.join()));
    assert.equal(sides.size, 2, 'a set is not always on the same side');
    const pairs = [{ time: 0, sides: [0, 1] }, { time: 1, sides: [1, 0] }, { time: 2, sides: [0, 1] }];
    const rows = standings(2, pairs, [1, 0, null]);
    assert.deepEqual(rows.map(row => [row.set, row.wins, row.points, row.met]), [[1, 2, 2.5, 3], [0, 0, 0.5, 3]]);
    assert.equal(hasWinner(rows), true);
    assert.equal(hasWinner(standings(2, pairs, [null, null, null])), false);
    assert.equal(hasWinner(standings(3, pairs, [])), false, 'left before a single answer');
    assert.equal(standings(3, pairs, [1])[0].set, 1, 'one not shown yet does not lead');
}

// 5. Two sets with the same values are one picture to make.
assert.deepEqual(missingOf([{ key: 'a', name: '1' }, { key: 'a', name: '2' }, { key: 'b', name: '3' }]).map(cell => cell.key), ['a', 'b']);


// 6. A picture remembered from another visit is shown only while its file is the one made then: ComfyUI gives a deleted
//    picture's number to a later one.
{
    const files = { 'a.png': '"1-10"', 'b.png': '"9-10"' };
    globalThis.fetch = async (url, { method }) => {
        const tag = files[new URL(url, 'http://localhost').searchParams.get('filename')];
        assert.equal(method, 'HEAD', 'the picture itself is not read for it');
        return { ok: Boolean(tag), headers: { get: name => (name === 'ETag' ? tag : null) } };
    };
    const keys = ['same', 'renumbered', 'gone'];
    assert.deepEqual(keys.map(cellOf), [{}, {}, {}], 'not before it is known');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(keys.map(key => cellOf(key).image?.filename), ['a.png', undefined, undefined]);
    assert.deepEqual(missingOf(keys.map(key => ({ key }))).map(cell => cell.key), ['renumbered', 'gone']);
}

console.log('compare_plan ok');

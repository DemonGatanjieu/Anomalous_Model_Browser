// node tests/page_edits.mjs — values changed on a workflow's page and not saved (page_edits.js): kept in the browser by
// the card and the preset, laid over what is saved without touching it, gone when they say what is saved anyway or
// their node is gone, asked back as they were; a value typed held to its box's limits (ui_value_edit.js typedValue); the
// newer version of a model that is here, of the same page and base model only (newerHere); the presets a swapped
// model leaves behind (save_back.js presetsLeftOn); and when the old model is asked about (ui_save_back_bar.js).
import assert from 'node:assert/strict';

const kept = new Map();
globalThis.localStorage = { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)) };
await import('./load_order/page.mjs');
const { dropEdits, editedOver, editsOf, pageValues, putEdits } = await import('../web/modules/page_edits.js');
const { newerHere, typedValue } = await import('../web/modules/ui_value_edit.js');
const { presetsLeftOn } = await import('../web/modules/save_back.js');
const { keepQuestion } = await import('../web/modules/ui_save_back_bar.js');

const workflow = () => ({ nodes: [
    { id: 1, type: 'UNETLoader', widgets_values: ['old.safetensors', 'default'] },
    { id: 3, type: 'KSampler', widgets_values: [7, 'randomize', 20, 5], widgets_values_named: { steps: 20, cfg: 5 } },
    { id: 4, type: 'Power Lora Loader (rgthree)', widgets_values: [{}, { on: true, lora: 'old.safetensors', strength: 1 }] },
] });
const params = () => ({ nodes: [{ id: 3, type: 'KSampler', widgets: [{ name: 'steps', value: 20, index: 2 }] }] });
const steps = value => ({ node: 3, type: 'KSampler', index: 2, name: 'steps', value });

// 1. Over what is saved, which stays as it is; by the card and the preset.
{
    const recipe = { name: 'card', workflow: workflow(), params: params(), parameter_signature: { value: 'abc' } };
    const ctx = { filename: 'card.json', recipe };
    assert.equal(pageValues(ctx, null), null, 'nothing changed: the page shows what is saved');
    putEdits('card.json', null, [steps(33)]);
    const shown = pageValues(ctx, null);
    assert.equal(shown.data.workflow.nodes[1].widgets_values[2], 33);
    assert.equal(shown.data.workflow.nodes[1].widgets_values_named.steps, 33);
    assert.equal(shown.data.params.nodes[0].widgets[0].value, 33, 'the words read from the summary follow');
    assert.equal(shown.data.parameter_signature, undefined, 'no picture was made with these values yet');
    assert.equal(recipe.workflow.nodes[1].widgets_values[2], 20);
    assert.equal(pageValues(ctx, null), shown, 'one object for one state, so what was read of it is read once');
    assert.deepEqual([shown.filename, shown.draft, shown.saved], [null, true, null]);
    const preset = { filename: 'p.json', name: 'preset', data: { workflow: workflow(), params: params() } };
    assert.equal(pageValues(ctx, preset), preset, 'the preset has changes of its own, none here');
    putEdits('card.json', 'p.json', [steps(12)]);
    assert.deepEqual([pageValues(ctx, preset).name, pageValues(ctx, preset).saved], ['preset', preset]);
    assert.equal(JSON.parse(kept.get('anomalous_page_edits')).length, 2, 'kept in the browser');
}

// 1b. Inside a subgraph: beside the change of the workflow's own node of the same number.
{
    const packed = () => ({ ...workflow(), definitions: { subgraphs: [{ id: 'pack', nodes: [{ id: 3, type: 'KSampler', widgets_values: [7, 'fixed', 8, 1] }] }] } });
    const data = { workflow: packed(), params: params() };
    putEdits('packed.json', null, [steps(33), { ...steps(12), scope: 'pack' }]);
    putEdits('packed.json', null, [{ ...steps(14), scope: 'pack' }]);
    const over = editedOver(data, editsOf('packed.json', null));
    assert.deepEqual([over.workflow.nodes[1], over.workflow.definitions.subgraphs[0].nodes[0]].map(node => node.widgets_values[2]), [33, 14]);
    assert.equal(over.params.nodes[0].widgets[0].value, 33, 'the summary is of the workflow\'s own node');
    assert.equal(data.workflow.definitions.subgraphs[0].nodes[0].widgets_values[2], 8);
    assert.equal(editedOver(data, [{ ...steps(8), scope: 'pack' }]), null);
    assert.equal(editedOver(data, [{ ...steps(9), scope: 'gone' }]), null);
}

// 2. Set back to what is saved, or of a node that is gone or another type: no change. Dropped, and asked back.
{
    const data = { workflow: workflow(), params: params() };
    assert.equal(editedOver(data, [steps(20)]), null);
    assert.equal(editedOver(data, [{ ...steps(33), node: 99 }]), null);
    assert.equal(editedOver(data, [{ ...steps(33), type: 'Other' }]), null);
    putEdits('b.json', '', [steps(30)]);
    putEdits('b.json', '', [steps(31), { ...steps(6), index: 3, name: 'cfg' }]);
    const edits = editsOf('b.json', '');
    assert.deepEqual(edits.map(edit => edit.value), [31, 6], 'a box has one change, the last');
    dropEdits('b.json', '');
    assert.deepEqual(editsOf('b.json', ''), []);
    dropEdits('b.json', '', edits);
    assert.deepEqual(editsOf('b.json', ''), edits);
    for (let at = 0; at < 40; at += 1) putEdits(`many${at}.json`, '', [steps(at)]);
    assert.equal(editsOf('many0.json', '').length, 0, 'the oldest pages go');
    assert.equal(editsOf('many39.json', '').length, 1);
}

// 3. What is typed, as the box takes it.
assert.equal(typedValue('33', 20, { whole: true, min: 1, max: 30 }), 30);
assert.equal(typedValue('4.6', 20, { whole: true }), 5);
assert.equal(typedValue('0.35', 1), 0.35);
for (const typed of ['', '  ', 'abc']) assert.equal(typedValue(typed, 20), undefined, 'no number: the value stays');
assert.equal(typedValue('a cat', 'a dog'), 'a cat');

// 4. A newer version here: the same page, kind and base model.
{
    const model = (filename, version, more = {}) => ({ filename, page: 5, version, type: 'loras', base: 'Anima', ...more });
    const here = [model('v1.safetensors', 10), model('v2.safetensors', 20), model('v3.safetensors', 30), model('flux.safetensors', 90, { base: 'Flux.1 D' }), model('other.safetensors', 99, { page: 6 })];
    const found = { byPath: new Map(here.map(item => [item.filename, item])) };
    assert.equal(newerHere(found, 'v1.safetensors').filename, 'v3.safetensors');
    assert.equal(newerHere(found, 'v3.safetensors'), null);
    assert.equal(newerHere(found, 'unknown.safetensors'), null);
}

// 5. The presets a swap leaves on the old model: in the same boxes, a LoRA row keeping its strength.
{
    const swap = { kind: 'model', from: 'old.safetensors', to: 'new.safetensors' };
    const cfg = { kind: 'value', from: '5', to: '6' };
    const places = new Map([[swap, [{ node: '1', row: { name: 'unet_name', index: 0 } }, { node: '4', row: { name: 'lora_1', index: 1 } }]], [cfg, [{ node: '3', row: { name: 'cfg', index: 3 } }]]]);
    const own = workflow();
    own.nodes[0].widgets_values[0] = 'mine.safetensors';
    own.nodes[2].widgets_values[1].lora = 'mine.safetensors';
    const left = presetsLeftOn([{ filename: 'a', data: { workflow: workflow() } }, { filename: 'b', data: { workflow: own } }], { changes: [swap, cfg], places });
    assert.deepEqual(left.map(item => item.set.filename), ['a']);
    assert.deepEqual(left[0].edits.map(edit => edit.value), ['new.safetensors', { on: true, lora: 'new.safetensors', strength: 1 }]);

    // 6. The old model is asked about when it is here, has pictures, and models are all that was changed.
    const index = { byPath: new Map([['old.safetensors', { name: 'Old', filename: 'old.safetensors' }]]) };
    assert.ok(keepQuestion({ changes: [swap] }, index, true).includes('Old'));
    assert.equal(keepQuestion({ changes: [swap] }, index, false), '', 'no picture was made with it');
    assert.equal(keepQuestion({ changes: [swap] }, { byPath: new Map() }, true), '', 'it is not here any more');
    assert.equal(keepQuestion({ changes: [swap, cfg] }, index, true), '');
}
console.log('page edits: ok');

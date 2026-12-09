import assert from 'node:assert/strict';
import {
    findWorkflowHashRecord,
    mergeRecipeHashRecords,
    workflowWithOutputModels,
    remapWorkflowHashRecords,
} from '../web/modules/recipe_provenance.js';

import { isSelectedModelFile } from '../web/modules/recipe_widgets.js';

const hash = 'a'.repeat(64);
const workflow = {
    nodes: [{ id: 4, type: 'LoraLoader', widgets_values: ['styles\\detail.safetensors', 0.8, 0.8] }],
    extra: {
        anomalous_hashes: {
            '4_styles\\detail.safetensors': { hash, size: 12345 },
        },
    },
};

assert.deepEqual(
    findWorkflowHashRecord(workflow, 4, 'styles/detail.safetensors'),
    { hash, size: 12345 },
    'path separators do not break recipe provenance lookup',
);

const remapped = remapWorkflowHashRecords(workflow, new Map([['4', 19]]));
assert.deepEqual(remapped['19_styles/detail.safetensors'], { hash, size: 12345 });
assert.deepEqual(remapped['19_styles\\detail.safetensors'], { hash, size: 12345 });

const graph = { extra: { anomalous_hashes: { '1_host.safetensors': { hash: 'b'.repeat(64), size: 9 } } } };
const mergedCount = mergeRecipeHashRecords(graph, workflow, new Map([['4', 19]]));
assert.equal(mergedCount, 2);
assert.ok(graph.extra.anomalous_hashes['1_host.safetensors'], 'host provenance is preserved');
assert.ok(graph.extra.anomalous_hashes['19_styles/detail.safetensors'], 'appended node gets remapped provenance');

for (const [name, selected] of [['face.pth', true], ['face.pth.txt', false]]) {
    const record = { hash, size: 12345 };
    const saved = { nodes: [{ id: 4, type: 'LoraLoader', widgets_values: [name, 1, 1] }],
        extra: { anomalous_hashes: { ['4_' + name]: record } } };
    const target = {};
    assert.equal(isSelectedModelFile(name), selected, name);
    mergeRecipeHashRecords(target, saved, new Map([['4', 19]]));
    assert.deepEqual(findWorkflowHashRecord(target, 19, name), selected ? record : null, name);
}

const stack = { nodes: [{ id: 5, type: 'Power Lora Loader (rgthree)', widgets_values: [
    { on: true, lora: 'old.gguf', strength: 0, strengthTwo: -0.35 }, { on: false, lora: 'old.gguf', strength: 1.8 },
] }], extra: { anomalous_hashes: { '5_old.gguf': { hash, size: 18 } } } };
const choice = { node_id: 5, widget_index: 0, original: 'old.gguf', widget_value: 'set/new.gguf', sha256: hash };
const copy = workflowWithOutputModels(stack, [choice]);
assert.deepEqual(copy.nodes[0].widgets_values, [
    { on: true, lora: 'set/new.gguf', strength: 0, strengthTwo: -0.35 }, { on: false, lora: 'old.gguf', strength: 1.8 },
]);
assert.equal(stack.nodes[0].widgets_values[0].lora, 'old.gguf');
assert.deepEqual(remapWorkflowHashRecords(copy, new Map([['5', 9]]))['9_set/new.gguf'], { hash, size: 18 });
assert.throws(() => workflowWithOutputModels(stack, [{ ...choice, widget_index: 1 }]), /output_selection_changed/);
assert.throws(() => workflowWithOutputModels(stack, [{ ...choice, sha256: 'b'.repeat(64) }]), /output_selection_changed/);
const named = structuredClone(stack);
named.nodes[0].widgets_values_named = { active: { ...stack.nodes[0].widgets_values[0], detail: 'keep' }, off: 'old.gguf' };
const namedCopy = workflowWithOutputModels(named, [choice], () => 'active');
assert.deepEqual(namedCopy.nodes[0].widgets_values_named, {
    active: { on: true, lora: 'set/new.gguf', strength: 0, strengthTwo: -0.35, detail: 'keep' }, off: 'old.gguf',
});
assert.throws(() => workflowWithOutputModels(named, [choice], () => null), /output_selection_changed/);
console.log('recipe provenance roundtrip: ok');

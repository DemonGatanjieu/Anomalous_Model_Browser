// GGUF model files are model files too: Current node's model card and Change button (ui_node_assistant.js),
// the model picker's context (model_picker.js) and workflow cards' model names (ui_recipe_cards.js) all
// go by MODEL_FILE_PATTERN / modelFileStem. Before, the three missed ".gguf" (a Wan 2.2 5B GGUF loader
// showed no model card).
import assert from 'node:assert/strict';
import { MODEL_FILE_PATTERN, collectMainModelContextRequests, inferPickerModelType, modelFileStem } from '../web/modules/model_picker.js';

for (const name of ['a.safetensors', 'b.ckpt', 'c.pt', 'd.bin', 'e.pth', 'f.sft', 'Wan\\wan2.2_ti2v_5B_Q8_0.gguf', 'g.GGUF']) {
    assert.ok(MODEL_FILE_PATTERN.test(name), name);
}
for (const value of ['euler', 'karras', 'model.gguf.txt', 'gguf', '']) assert.ok(!MODEL_FILE_PATTERN.test(value), value);

assert.equal(modelFileStem('Wan\\wan2.2_ti2v_5B_Q8_0.gguf'), 'wan2.2_ti2v_5B_Q8_0');
assert.equal(modelFileStem('flux/dev/flux1-dev-Q4_K_S.GGUF'), 'flux1-dev-Q4_K_S');
assert.equal(modelFileStem('sdxl/base.safetensors'), 'base');
assert.equal(modelFileStem('old.pth'), 'old');
assert.equal(modelFileStem('notes.txt'), 'notes.txt');
assert.equal(modelFileStem(null), '');

// A GGUF UNet loader feeding a sampler: the picker finds it as the main model, in the UNet folders.
const unet = { id: 1, type: 'UnetLoaderGGUF', widgets: [{ name: 'unet_name', type: 'combo', value: 'Wan\\wan2.2_ti2v_5B_Q8_0.gguf' }], inputs: [] };
const sampler = { id: 2, type: 'KSampler', widgets: [{ name: 'sampler_name', value: 'euler' }], inputs: [{ type: 'MODEL', link: 7 }] };
const graph = { _nodes: [unet, sampler], links: { 7: { origin_id: 1 } } };
assert.deepEqual(collectMainModelContextRequests(graph, sampler),
    [{ path: 'Wan\\wan2.2_ti2v_5B_Q8_0.gguf', folder_types: ['diffusion_models', 'unet'] }]);
assert.equal(inferPickerModelType(unet, unet.widgets[0]).label, 'UNET');

console.log('model_file_pattern: ok');

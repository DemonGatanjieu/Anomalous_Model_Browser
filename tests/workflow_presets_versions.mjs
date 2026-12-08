// node tests/workflow_presets_versions.mjs — a workflow's details around its presets: the 阅读 | 参数 mode remembered
// in this browser (ui_reading_view.js createReading: the last choice wins, a saved reading view only decides before
// any), the model a preset puts in a reading view's models item (ui_preset_models.js presetItem: the same node's same
// slot, a Power Lora Loader row too), and which values of a new preset are model cards picked from which folders
// (ui_preset_model_slot.js slotFolders over recipe_identity.js modelSlotFolders) and which stay typed.
import assert from 'node:assert/strict';
import './load_order/page.mjs';

const kept = new Map();
globalThis.localStorage = { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)) };

const { createReading, rememberedMode } = await import('../web/modules/ui_reading_view.js');
const { presetItem } = await import('../web/modules/ui_preset_models.js');
const { slotFolders } = await import('../web/modules/ui_preset_model_slot.js');

// 1. The mode: before any choice a saved reading view opens 阅读, else 参数; then the last choice, for every workflow.
{
    const saved = { reading_view: { version: 1, blocks: [] } };
    assert.equal(rememberedMode(), null);
    assert.equal(createReading(saved).mode, 'read');
    assert.equal(createReading({}).mode, 'params');
    kept.set('anomalous_wfd_mode', 'read');
    assert.equal(createReading({}).mode, 'read', 'left on 阅读: a workflow without a saved view opens on 阅读 too (its draft)');
    kept.set('anomalous_wfd_mode', 'params');
    assert.equal(createReading(saved).mode, 'params', 'left on 参数: even a saved view opens on 参数');
    kept.set('anomalous_wfd_mode', 'something else');
    assert.equal(createReading(saved).mode, 'read', 'an unknown memory is no choice');
}

// 2. A preset's model in a reading view's models item: the file in the same node's same slot, marked; else the item as it was.
{
    const nodes = entries => new Map(entries.map(node => [node.id, node]));
    const own = { nodes: nodes([
        { id: '1', type: 'UNETLoader', widgets_values: ['anima/base.safetensors', 'default'] },
        { id: '3', type: 'Power Lora Loader (rgthree)', widgets_values: [{}, { on: true, lora: 'style.safetensors', strength: 1 }, { on: true, lora: 'keep.safetensors' }, {}] },
    ]) };
    const flow = { nodes: nodes([
        { id: '1', type: 'UNETLoader', widgets_values: ['anima/harem.safetensors', 'default'] },
        { id: '3', type: 'Power Lora Loader (rgthree)', widgets_values: [{}, { on: true, lora: 'other-style.safetensors', strength: 0.6 }, { on: true, lora: 'keep.safetensors' }, {}] },
    ]) };
    const ctx = { view: { filename: 'preset.json' } };
    const shown = { flow, own };
    assert.deepEqual(presetItem(ctx, { node: '1', value: 'anima/base.safetensors', why: 'w' }, shown),
        { node: '1', value: 'anima/harem.safetensors', why: 'w', was: 'anima/base.safetensors', changed: true });
    assert.equal(presetItem(ctx, { node: '3', value: 'style.safetensors' }, shown).value, 'other-style.safetensors', 'a Power Lora Loader row by its place');
    const same = { node: '3', value: 'keep.safetensors' };
    assert.equal(presetItem(ctx, same, shown), same, 'the same file: nothing marked');
    const gone = { node: '9', value: 'x.safetensors' };
    assert.equal(presetItem(ctx, gone, shown), gone, 'a node the preset lacks');
    const ownItem = { node: '1', value: 'anima/base.safetensors' };
    assert.equal(presetItem({ view: { filename: null } }, ownItem, { flow: own, own }), ownItem, "the workflow's own values: as saved");
    // an item naming the node fed (a control apply) while a loader holds the file: that loader, when it is the only one
    const patchOwn = { nodes: nodes([{ id: '2', type: 'ModelPatchLoader', widgets_values: ['dedup\\tile (2).safetensors'] }, { id: '4', type: 'AnimaLLLiteApply', widgets_values: [0.8] }]) };
    const patchMine = { nodes: nodes([{ id: '2', type: 'ModelPatchLoader', widgets_values: ['tilePlus.safetensors'] }, { id: '4', type: 'AnimaLLLiteApply', widgets_values: [0.8] }]) };
    const patchItem = { node: '4', value: 'dedup\\tile (2).safetensors' };
    assert.equal(presetItem(ctx, patchItem, { flow: patchMine, own: patchOwn }).value, 'tilePlus.safetensors', 'the loader holding the file');
    const twice = { nodes: nodes([...patchOwn.nodes.values(), { id: '7', type: 'ModelPatchLoader', widgets_values: ['dedup\\tile (2).safetensors'] }]) };
    assert.equal(presetItem(ctx, patchItem, { flow: patchMine, own: twice }), patchItem, 'two loaders hold it: unsure, as saved');
}

// 3. A new preset's model values are cards picked from the slot's folders; other values are typed.
{
    const node = (type, values) => ({ type, widgets_values: values });
    assert.deepEqual(slotFolders(node('CheckpointLoaderSimple', ['sdxl/a.safetensors']), 0, 'sdxl/a.safetensors'), ['checkpoints']);
    assert.deepEqual(slotFolders(node('LoraLoader', ['a.safetensors', 1, 1]), 0, 'a.safetensors'), ['loras']);
    assert.equal(slotFolders(node('LoraLoader', ['a.safetensors', 1, 1]), 1, 1), null, 'its strength is typed');
    assert.deepEqual(slotFolders(node('Power Lora Loader (rgthree)', [{}, { on: true, lora: 'b.safetensors' }]), 1, { on: true, lora: 'b.safetensors' }), ['loras']);
    assert.deepEqual(slotFolders(node('ModelPatchLoader', ['tile.safetensors']), 0, 'tile.safetensors'), ['model_patches']);
    assert.deepEqual(slotFolders(node('VAELoader', ['ae.safetensors']), 0, 'ae.safetensors'), ['vae']);
    assert.ok(slotFolders(node('UNETLoader', ['anima/a.safetensors', 'default']), 0, 'anima/a.safetensors').includes('diffusion_models'));
    assert.ok(slotFolders(node('CLIPLoader', ['qwen.safetensors', 'stable_diffusion']), 0, 'qwen.safetensors').includes('text_encoders'));
    assert.equal(slotFolders(node('CLIPLoader', ['qwen.safetensors', 'stable_diffusion']), 1, 'stable_diffusion'), null);
    assert.deepEqual(slotFolders(node('AnimaLLLiteApply_sdscripts', ['lllite/a.safetensors', 1]), 0, 'lllite/a.safetensors'), ['controlnet']);
    assert.equal(slotFolders(node('KSampler', [7, 'fixed', 20]), 0, 7), null);
    assert.equal(slotFolders(node('CLIPTextEncode', ['a fox']), 0, 'a fox'), null);
}

console.log('workflow_presets_versions: ok');

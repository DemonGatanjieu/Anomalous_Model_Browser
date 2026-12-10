// The bar after a LoRA went on the canvas or was swapped (ui_lora_sync_bar.js), with the real module
// and texts: the new LoRA's words in, the swapped-out one's out (a word both use stays), its recommended
// strength, as one Ctrl+Z step and Undo from the toast; "Not now" and unticked items change nothing; a LoRA
// with no words and no strength shows no bar; a LoRA wired to no prompt offers only copying. The page,
// the canvas and the server are stand-ins, and no native dialog may open.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

const META = {
    'new.safetensors': { prompt_words: 'newword, shared', prompt_weight: 0.7, custom_name: '新的' },
    'old.safetensors': { trainedWords: ['oldword', 'shared'], custom_name: '旧的' },
    'plain.safetensors': {},
};
const server = recordingFetch(call => {
    if (!call.url.startsWith('/anomalous/resolve_paths_to_previews')) return {};
    const { paths } = JSON.parse(call.body);
    return { models: Object.fromEntries(paths.filter(name => META[name]).map(name => [name, { type: 'loras', filename: name, metadata: META[name] }])) };
});
installPage({ fetch: server.fetch });

// The canvas, and ComfyUI's app standing for it (read by the page's modules through scripts/app.js).
const multiline = ['STRING', { multiline: true }];
globalThis.LiteGraph = { registered_node_types: { CLIPTextEncode: { nodeData: { input: { required: { text: multiline } } } } } };
const steps = [];
const nodes = [];
const links = new Map();
const graph = { _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null,
    beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
const app = { graph, canvas: { setDirty() {} },
    extensionManager: { workflow: { activeWorkflow: { changeTracker: { captureCanvasState: () => steps.push('step') } } } } };
globalThis.__loadOrderStand = new Proxy(app, { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined) });
let nextLink = 1;
const add = (id, type, inputs, outputs, widgets = []) => {
    const node = { id, type, graph, mode: 0, inputs: inputs.map(name => ({ name })), outputs: outputs.map(kind => ({ type: kind, links: [] })), widgets };
    node.widgets_values = widgets.map(widget => widget.value);
    nodes.push(node);
    return node;
};
const connect = (from, slot, to, input) => {
    links.set(nextLink, { target_id: to.id, target_slot: to.inputs.findIndex(item => item.name === input) });
    from.outputs[slot].links.push(nextLink++);
};
const names = ['new.safetensors', 'old.safetensors', 'plain.safetensors'];
const lora = add(2, 'LoraLoader', ['model', 'clip'], ['MODEL', 'CLIP'], [
    { name: 'lora_name', value: 'new.safetensors', options: { values: names } }, { name: 'strength_model', value: 1 }, { name: 'strength_clip', value: 1 }]);
const pos = add(3, 'CLIPTextEncode', ['clip'], ['CONDITIONING'], [{ name: 'text', value: '' }]);
const neg = add(4, 'CLIPTextEncode', ['clip'], ['CONDITIONING'], [{ name: 'text', value: 'blurry, oldword' }]);
const ks = add(5, 'KSampler', ['model', 'positive', 'negative'], ['LATENT']);
connect(lora, 0, ks, 'model');
connect(pos, 0, ks, 'positive');
connect(neg, 0, ks, 'negative');

const { translate: t } = await import('../web/modules/locales.js');
const { offerLoraSync } = await import('../web/modules/ui_lora_sync_bar.js');
const bar = () => document.querySelector('.anomalous-lorasync');
const toast = () => document.querySelectorAll('.anomalous-mixer-toast').at(-1);
const reset = () => {
    pos.widgets[0].value = 'girl, oldword, shared';
    lora.widgets[0].value = 'new.safetensors';
    lora.widgets[1].value = 1;
    lora.widgets[2].value = 1;
    steps.length = 0;
};
const swap = () => offerLoraSync(graph, { added: [{ node: lora, name: 'new.safetensors' }], removed: ['old.safetensors'] });

// Swapped: three ticks, Apply writes all three as one step; the toast's Undo puts it back.
reset();
await swap();
assert.ok(bar(), 'the bar shows');
const text = bar().textContent;
for (const words of [t('loraSyncTitleOne', { name: '新的' }), t('loraSyncAdd', { words: 'newword' }),
    t('loraSyncRemove', { name: '旧的', words: 'oldword' }), t('loraSyncWeight', { weight: 0.7, now: 1 }), t('loraSyncTarget', { node: 'CLIPTextEncode #3' })]) {
    assert.ok(text.includes(words), `missing: ${words}`);
}
assert.equal(pos.widgets[0].value, 'girl, oldword, shared', 'nothing before Apply');
fire(buttonNamed(bar(), t('loraSyncApply')), 'click');
assert.equal(bar(), null);
assert.equal(pos.widgets[0].value, 'girl, shared, newword', 'old word out, the shared one kept, the new one in once');
assert.equal(neg.widgets[0].value, 'blurry, oldword', 'the negative prompt is left alone');
assert.deepEqual([lora.widgets[1].value, lora.widgets[2].value], [0.7, 0.7]);
assert.deepEqual(steps, ['step'], 'one Ctrl+Z step');
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
assert.equal(pos.widgets[0].value, 'girl, oldword, shared');
assert.deepEqual([lora.widgets[1].value, lora.widgets[2].value], [1, 1]);

// "Not now", × and Esc change nothing.
for (const close of [() => fire(buttonNamed(bar(), t('loraSyncSkip')), 'click'), () => fire(bar().querySelector('.anomalous-lorasync-x'), 'click'),
    () => fire(bar(), 'keydown', { key: 'Escape' })]) {
    reset();
    await swap();
    close();
    assert.equal(bar(), null);
    assert.equal(pos.widgets[0].value, 'girl, oldword, shared');
    assert.equal(lora.widgets[1].value, 1);
    assert.deepEqual(steps, []);
}

// Unticked items stay as they were.
reset();
await swap();
for (const label of [t('loraSyncRemove', { name: '旧的', words: 'oldword' }), t('loraSyncWeight', { weight: 0.7, now: 1 })]) {
    bar().querySelectorAll('label').find(row => row.textContent === label).querySelector('input').checked = false;
}
fire(buttonNamed(bar(), t('loraSyncApply')), 'click');
assert.equal(pos.widgets[0].value, 'girl, oldword, shared, newword');
assert.equal(lora.widgets[1].value, 1);

// Already in the prompt, strength already the one recommended: no bar.
pos.widgets[0].value = 'newword, shared';
lora.widgets[1].value = 0.7;
lora.widgets[2].value = 0.7;
await offerLoraSync(graph, { added: [{ node: lora, name: 'new.safetensors' }] });
assert.equal(bar(), null);

// A LoRA with no words and no strength: no bar.
lora.widgets[0].value = 'plain.safetensors';
await offerLoraSync(graph, { added: [{ node: lora, name: 'plain.safetensors' }] });
assert.equal(bar(), null);

// Wired to no prompt: copy only, nothing written.
const lone = add(9, 'LoraLoader', ['model', 'clip'], ['MODEL', 'CLIP'], [
    { name: 'lora_name', value: 'old.safetensors', options: { values: names } }, { name: 'strength_model', value: 1 }, { name: 'strength_clip', value: 1 }]);
reset();
await offerLoraSync(graph, { added: [{ node: lone, name: 'old.safetensors' }] });
assert.ok(bar().textContent.includes(t('loraSyncNoTarget')));
assert.ok(buttonNamed(bar(), t('loraSyncCopy')));
assert.ok(!bar().querySelectorAll('button').some(button => button.textContent === t('loraSyncApply')), 'nothing to apply');
fire(buttonNamed(bar(), t('loraSyncSkip')), 'click');
assert.equal(pos.widgets[0].value, 'girl, oldword, shared');

await settle();
assert.deepEqual(nativeCalls, []);
console.log('lora_sync_bar: ok');
process.exit(0);

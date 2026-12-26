// Prompt Studio's words to add (ui_prompt_materials.js), in the studio as it runs: the sets of a model (the user's
// packs, then its own trigger words); a pack put in with one press and out with the next, leaving a word another
// pack still in has, and the studio's Undo; only the models feeding the prompt edited listed, one line for a model
// without packs and a pack made from it; a LoRA bypassed whose words are left cleaned up; the packs' words marked.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const META = {
    'main.safetensors': { custom_name: '主', trainedWords: ['best quality', 'own word'], prompt_packs: [{ name: '质量', words: 'masterpiece, best quality' }, { name: '夜景', words: 'night, neon glow' }] },
    'ink.safetensors': { custom_name: '水墨', prompt_packs: [{ name: '默认', words: '@ink, thick outline' }, { name: '线稿', words: '@ink, lineart' }] },
    'bare.safetensors': { custom_name: '没有词' },
    'far.safetensors': { custom_name: '别处的', prompt_words: 'far away' },
};
const server = recordingFetch(call => {
    if (call.url.startsWith('/anomalous/resolve_paths_to_previews')) {
        const { paths, folder_types: types } = JSON.parse(call.body);
        return { models: Object.fromEntries(paths.filter(name => META[name]).map(name => [name, { type: types[0], path_idx: 1, subfolder: '/', filename: name, metadata: META[name] }])) };
    }
    if (call.url === '/anomalous/update_metadata') {
        const body = JSON.parse(call.body);
        META[body.filename] = { ...META[body.filename], prompt_packs: body.prompt_packs };
        return { status: 'success', prompt_packs: body.prompt_packs };
    }
    if (call.url.startsWith('/anomalous/materials')) return { status: 'success', materials: [{ filename: 'a.json', name: '雨天', positive: 'rain, umbrella' }], next_prompt_offset: null };
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
globalThis.Option = function Option(label, value) {
    return Object.assign(document.createElement('option'), { textContent: label, value });
};

const multiline = ['STRING', { multiline: true }];
globalThis.LiteGraph = { registered_node_types: { CLIPTextEncode: { nodeData: { input: { required: { text: multiline } } } } } };
const nodes = [];
const links = new Map();
const graph = { _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null,
    beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
const app = { graph, canvas: { graph, setDirty() {}, selected_nodes: {} } };
globalThis.__loadOrderStand = new Proxy(app, { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined) });
let nextLink = 1;
const add = (id, type, inputs, outputs, widgets = []) => {
    const node = { id, type, graph, mode: 0, inputs: inputs.map(name => ({ name })), outputs: outputs.map(kind => ({ type: kind, links: [] })), widgets };
    node.widgets_values = widgets.map(widget => widget.value);
    nodes.push(node);
    return node;
};
const connect = (from, to, input) => {
    links.set(nextLink, { target_id: to.id, target_slot: to.inputs.findIndex(item => item.name === input) });
    from.outputs[0].links.push(nextLink++);
};
const base = (id, name) => add(id, 'UNETLoader', [], ['MODEL'], [{ name: 'unet_name', value: name }]);
const loader = (id, name) => add(id, 'LoraLoaderModelOnly', ['model'], ['MODEL'], [{ name: 'lora_name', value: name }, { name: 'strength_model', value: 1 }]);
const text = (id, value) => add(id, 'CLIPTextEncode', ['clip'], ['CONDITIONING'], [{ name: 'text', value }]);
const sampler = id => add(id, 'KSampler', ['model', 'positive', 'negative'], ['LATENT']);
const [main, ink, bare, pos, neg, ks] = [base(1, 'main.safetensors'), loader(2, 'ink.safetensors'), loader(3, 'bare.safetensors'), text(4, 'girl, (night:1.2), neon glow'), text(5, 'blurry'), sampler(6)];
connect(main, ink, 'model'); connect(ink, bare, 'model'); connect(bare, ks, 'model'); connect(pos, ks, 'positive'); connect(neg, ks, 'negative');
const [far, pos2, ks2] = [base(7, 'far.safetensors'), text(8, 'another'), sampler(9)];
connect(far, ks2, 'model'); connect(pos2, ks2, 'positive');
app.canvas.selected_nodes = { 4: pos };

const { translate: t } = await import('../web/modules/locales.js');
const { hasSet, putSet, takeSet, wordSets } = await import('../web/modules/prompt_model_words.js');
const { modelsFor } = await import('../web/modules/lora_canvas.js');
const { createViewScope } = await import('../web/modules/ui_lifecycle.js');
const { createPromptWorkbench } = await import('../web/modules/ui_prompt_workbench.js');

// ---- the sets and the text ----
assert.deepEqual(wordSets(META['main.safetensors']).map(set => [set.index, set.words.join('|')]), [[0, 'masterpiece|best quality'], [1, 'night|neon glow'], [-1, 'own word']], 'trigger words no pack has come last');
assert.deepEqual(wordSets({}), []);
assert.ok(hasSet('girl, (Night:1.2), neon glow', ['night', 'neon glow']), 'whatever the weight or case');
assert.ok(!hasSet('night sky, neon glow', ['night', 'neon glow']), 'a longer tag is not the word');
assert.equal(putSet('night sky', ['night']), 'night sky, night');
assert.equal(takeSet('a, (b:1.2), c,\nd', ['b', 'd'], ['D']), 'a, c,\nd', 'one kept, the line break as it was');

// ---- the models of the prompt edited ----
assert.deepEqual(modelsFor(graph, pos).map(entry => entry.name), ['main.safetensors', 'ink.safetensors', 'bare.safetensors'], 'not the other line\'s');
assert.deepEqual(modelsFor(graph, pos2).map(entry => entry.name), ['far.safetensors']);
assert.equal(modelsFor(graph).length, 4, 'no prompt node: all');
assert.equal(modelsFor({ _nodes: [], rootGraph: graph }).length, 4, 'a subgraph with no model of its own: the whole workflow\'s');

// ---- the studio ----
const host = document.createElement('div');
document.body.append(host);
const scope = createViewScope();
createPromptWorkbench({}, host, scope, { mode: 'page', onDock() {} });
const look = async () => { await new Promise(resolve => setTimeout(resolve, 560)); await settle(); };
await settle();
const value = () => pos.widgets[0].value;
const packs = () => host.querySelectorAll('.anomalous-ps-pack');
const pack = name => packs().find(node => node.querySelector('.anomalous-ps-pack-name').textContent === name);
const on = name => pack(name).getAttribute('aria-pressed') === 'true';
const tab = key => host.querySelectorAll('.anomalous-ps-tab').find(node => node.dataset.tab === key);

assert.equal(tab('model').getAttribute('aria-pressed'), 'true', 'a canvas with a model: its words first');
assert.deepEqual(packs().map(node => node.querySelector('.anomalous-ps-pack-name').textContent), ['质量', '夜景', t('loraPackOfficial'), '默认', '线稿']);
assert.ok(on('夜景') && !on('质量'));
assert.deepEqual(host.querySelectorAll('.anomalous-ps-tag.is-pack').map(node => node.querySelector('.anomalous-ps-tag-text').textContent), ['night', 'neon glow'], 'the words of the pack that is in marked in the box');
fire(pack('默认'), 'click');
fire(pack('线稿'), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline, lineart');
assert.ok(on('默认') && on('线稿'));
assert.equal(host.querySelectorAll('.anomalous-ps-tag.is-pack').length, 5, 'and of those put in');
fire(pack('线稿'), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline', 'the other pack keeps @ink');
fire(buttonNamed(host, t('promptStudioUndo')), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline, lineart', 'the studio\'s Undo');
fire(pack('夜景'), 'click');
assert.equal(value(), 'girl, @ink, thick outline, lineart', 'out, weight and all');

// A LoRA bypassed: its packs go, its words left are offered to clean up.
ink.mode = 4;
await look();
assert.equal(pack('默认'), undefined);
fire(buttonNamed(host, t('loraDeckClean')), 'click');
assert.equal(value(), 'girl');
assert.equal(host.querySelector('.anomalous-ps-model.is-stale'), null);
ink.mode = 0;
await look();

// A model without packs: one line, and a pack made there.
const line = host.querySelector('.anomalous-ps-model.is-bare');
assert.ok(line.textContent.includes('没有词'));
fire(buttonNamed(line, t('promptWordsNew')), 'click');
const dialog = document.querySelector('.anomalous-pack-dialog');
dialog.querySelector('.anomalous-lorapack-words').value = 'soft light, haze';
fire(dialog.querySelector('.anomalous-lorapack-form') || dialog, 'submit');
await look();
assert.deepEqual(META['bare.safetensors'].prompt_packs.map(item => item.words), ['soft light, haze']);
assert.equal(JSON.parse(server.writes('/anomalous/update_metadata')[0].body).path_idx, 1, 'saved where the model is');
assert.equal(host.querySelector('.anomalous-ps-model.is-bare'), null);

// Another prompt picked on the canvas: its own model.
app.canvas.selected_nodes = { 8: pos2 };
await look();
await look();
assert.deepEqual(host.querySelectorAll('.anomalous-ps-model-name').map(node => node.textContent), ['别处的']);

// The other two lists, one at a time; the tab is remembered.
fire(tab('saved'), 'click');
assert.ok(host.querySelector('.anomalous-ps-models').hidden);
assert.deepEqual(host.querySelectorAll('.anomalous-ps-card-title').map(node => node.textContent), ['雨天']);
fire(tab('presets'), 'click');
assert.equal(host.querySelectorAll('.anomalous-ps-card').length, 3);
assert.ok(host.querySelector('.anomalous-ps-deck-top').hidden, 'nothing to search among three');
assert.equal(JSON.parse(localStorage.getItem('anomalous_prompt_studio_prefs')).tab, 'presets');
assert.equal(JSON.parse(localStorage.getItem('anomalous_prompt_studio_prefs')).packWords, undefined);
scope.dispose();
console.log('prompt_model_words: ok');
process.exit(0);

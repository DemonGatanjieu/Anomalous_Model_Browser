// Prompt Studio's words to add (ui_prompt_materials.js), in the studio as it runs: the sets of a model (the user's
// packs, then its own trigger words); a pack put in with one press and out with the next, leaving a word another
// pack still in has, and the studio's Undo; only the models feeding the prompt edited listed, one line for a model
// without packs and a pack made from it; a LoRA bypassed whose words are left cleaned up; the packs' words marked
// with their model's cover; the row of covers of a narrow studio: whose words are in said unopened, one thing open.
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
        return { models: Object.fromEntries(paths.filter(name => META[name]).map(name => [name, { type: types[0], path_idx: 1, subfolder: '/', filename: name, metadata: META[name],
            preview_url: name === 'ink.safetensors' ? '' : `/anomalous/preview?filename=${name}.png` }])) };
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
const tagCovers = () => host.querySelectorAll('.anomalous-ps-tag').map(node => node.querySelector('.anomalous-ps-cover'));
assert.deepEqual(tagCovers().map(cover => cover?.dataset.cover.includes('main.safetensors')), [undefined, true, true, undefined], 'each with the cover of the model it is from');
assert.ok(host.querySelector('.anomalous-ps-tag.is-pack').title.includes('主') && host.querySelector('.anomalous-ps-tag.is-pack').title.includes('夜景'));

// ---- the row of covers ----
const covers = () => host.querySelectorAll('.anomalous-ps-covers-model');
const states = () => covers().map(node => `${node.querySelector('.anomalous-ps-covers-name').textContent} ${node.dataset.state}`);
const cover = name => covers().find(node => node.querySelector('.anomalous-ps-covers-name').textContent === name);
const deck = host.querySelector('.anomalous-ps-deck');
const open = () => [...covers().filter(node => node.getAttribute('aria-expanded') === 'true').map(node => node.querySelector('.anomalous-ps-covers-name').textContent),
    ...host.querySelector('.anomalous-ps-shelf-lists').children.filter(node => node.getAttribute('aria-expanded') === 'true').map(node => node.dataset.tab)];
const shownModels = () => host.querySelectorAll('.anomalous-ps-model.is-picked').map(node => node.querySelector('.anomalous-ps-model-name').textContent);
const listButton = key => host.querySelector('.anomalous-ps-shelf-lists').children.find(node => node.dataset.tab === key);
assert.deepEqual(states(), ['主 in', '水墨 out', '没有词 none'], 'said without opening one');
assert.ok(cover('没有词').textContent.includes(t('promptCoverNone')) && cover('主').title.includes(t('promptCoverIn')));
assert.equal(cover('水墨').querySelector('.anomalous-ps-cover').textContent, '水', 'no picture: its first letter');
assert.ok(!deck.classList.contains('is-open'));
fire(cover('水墨'), 'click');
assert.deepEqual([open(), shownModels(), deck.classList.contains('is-open')], [['水墨'], ['水墨'], true]);
const [mainCover, drawnTag] = [cover('主'), tagCovers()[1]];
fire(pack('默认'), 'click');
fire(pack('线稿'), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline, lineart');
assert.ok(on('默认') && on('线稿'));
assert.deepEqual(states(), ['主 in', '水墨 in', '没有词 none']);
assert.ok(cover('主') === mainCover && tagCovers()[1] === drawnTag, 'the covers there stay as they are, nothing blinks');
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
assert.deepEqual([states(), open()], [['主 out', '水墨 left', '没有词 none'], ['水墨']], 'still open, now what is left of it');
assert.ok(cover('水墨').textContent.includes(t('promptCoverLeft')) && host.querySelector('.anomalous-ps-model.is-stale').classList.contains('is-picked'));
fire(buttonNamed(host, t('loraDeckClean')), 'click');
assert.equal(value(), 'girl');
assert.equal(host.querySelector('.anomalous-ps-model.is-stale'), null);
assert.deepEqual([states(), open(), deck.classList.contains('is-open')], [['主 out', '没有词 none'], [], false], 'nothing left of it: folded');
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
assert.deepEqual(states(), ['别处的 out']);

// A list opened from the row, another in its place, and folded again; the tab remembered is the column's own.
fire(cover('别处的'), 'click');
fire(listButton('saved'), 'click');
assert.deepEqual([open(), shownModels(), host.querySelector('.anomalous-ps-models').hidden], [['saved'], [], true]);
fire(cover('别处的'), 'click');
assert.deepEqual([open(), host.querySelector('.anomalous-ps-models').hidden], [['别处的'], false]);
fire(cover('别处的'), 'click');
localStorage.setItem('anomalous_model_names', 'file');
app.canvas.selected_nodes = { 4: pos };
await look();
await look();
assert.ok(covers().some(node => node.textContent.includes('ink')), 'with "Show file names" on, the file\'s name');
localStorage.setItem('anomalous_model_names', 'name');
assert.ok(!deck.classList.contains('is-open') && !JSON.parse(localStorage.getItem('anomalous_prompt_studio_prefs') || '{}').tab);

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

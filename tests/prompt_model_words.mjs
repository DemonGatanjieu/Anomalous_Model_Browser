// Prompt Studio's words to add (ui_prompt_materials.js), in the studio as it runs: the sets of a model (the user's
// packs, then its own trigger words, whole prompts among them apart); a pack put in with one press and out with the
// next, leaving a word another pack still in has, and the studio's Undo; only the models feeding the prompt edited
// listed, one line for a model without packs and a pack made from it; a LoRA bypassed whose words are left cleaned up;
// a pack's words framed in the box under its name, taken out together, put back when one is gone, never in the
// negative box; the row of covers of a narrow studio: whose words are in said unopened, one thing open; a LoRA taken off
// the canvas said to be, not one of the workflow opened before, nor one moved into another pack's node.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const META = {
    'main.safetensors': { custom_name: '主', trainedWords: ['best quality', 'own word'], prompt_packs: [{ name: '质量', words: 'masterpiece, best quality' }, { name: '夜景', words: 'night, neon glow' }] },
    'ink.safetensors': { custom_name: '水墨', prompt_packs: [{ name: '默认', words: '@ink, thick outline' }, { name: '线稿', words: '@ink, lineart' }] },
    'bare.safetensors': { custom_name: '没有词' },
    'far.safetensors': { custom_name: '别处的', prompt_words: 'far away' },
    'gloss.safetensors': { custom_name: '画质', trainedWords: ['masterpiece'] },
    'moon.safetensors': { custom_name: '月亮', prompt_words: '@moon, best quality' },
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
const { fillPack, packRuns, packsIn, putSet, takePack, takeSet, wordSets } = await import('../web/modules/prompt_model_words.js');
const { modelsFor } = await import('../web/modules/lora_canvas.js');
const { createViewScope } = await import('../web/modules/ui_lifecycle.js');
const { createPromptWorkbench } = await import('../web/modules/ui_prompt_workbench.js');

// ---- the sets and the text ----
assert.deepEqual(wordSets(META['main.safetensors']).map(set => [set.index, set.words.join('|')]), [[0, 'masterpiece|best quality'], [1, 'night|neon glow'], [-1, 'own word']], 'trigger words no pack has come last');
assert.deepEqual(wordSets({}), []);
assert.deepEqual(wordSets({ trainedWords: ['aka', 'red hair, dress', 'ao', 'blue hair, coat, hat'] }).map(set => [set.nth, set.loose, set.words.join('|')]),
    [[1, true, 'aka|ao'], [2, false, 'red hair|dress'], [3, false, 'blue hair|coat|hat']], 'single trigger words together, each whole prompt a set');
assert.deepEqual(wordSets({ ai_note: '触发词：one, two', trainedWords: ['x'] }).map(set => [set.nth, set.loose, set.words.join('|')]), [[0, false, 'one|two']]);
{
    const [set] = wordSets({ prompt_words: '(red hair, long hair:1.2), hat' });
    assert.deepEqual(set.words, ['(red hair, long hair:1.2)', 'hat'], 'what brackets hold together is one tag');
    assert.deepEqual(packsIn(putSet('girl', set.words), [{ id: 'S', ...set }]).map(pack => pack.missing), [[]], 'so it is known once it is in');
}

// ---- which packs a text has, and which tags are theirs ----
const P = (id, words, loose = false) => ({ id, words: words.split('|'), loose });
const inText = (text, packs, before) => packsIn(text, packs, before && new Set(before)).map(pack => `${pack.id}:${pack.missing.join('|')}`);
const runsOf = (text, packs, before) => packRuns(text.split(', '), packsIn(text, packs, before && new Set(before))).map(run => `${run.pack?.id || '-'}${run.from}-${run.to}`).join(' ');
const [A, B, LONG, ANY] = [P('A', 'fine|best|night'), P('B', 'fine|best|day'), P('L', 'a|b|c|d|e'), P('T', 'x|y|z', true)];
assert.deepEqual(inText('girl, (Night:1.2), FINE, best', [A]), ['A:'], 'whatever the order, the weight or the case');
assert.deepEqual(inText('night sky, fine, best', [A]), [], 'a longer tag is not the word, and two common words are no pack');
assert.deepEqual(inText('fine, best', [A], ['A']), ['A:night'], 'one that was in is known without a word of it');
assert.deepEqual(inText('girl', [A], ['A']), []);
assert.deepEqual(inText('fine, best, night', [A, B], ['A', 'B']), ['A:'], 'not by words a whole one has');
assert.deepEqual([inText('a, b, c, e', [LONG]), inText('a, b, c', [LONG])], [['L:d'], []], 'one word of many missing');
assert.deepEqual(inText('y', [ANY]), ['T:x|z'], 'any one of its single trigger words will do');
assert.equal(runsOf('girl, fine, best, night, day', [A, B]), '-0-0 A1-3 B4-4', 'a shared word goes with the words beside it');
assert.equal(runsOf('night, day, fine, best', [A, B]), 'A0-0 B1-3');
assert.equal(runsOf('night, girl, fine, best', [A]), 'A0-0 -1-1 A2-3', 'apart: a frame each');
{
    const text = 'girl, night, fine, moon';
    const found = packsIn(text, [A], new Set(['A']));
    assert.equal(fillPack(text, found[0], found), 'girl, night, fine, best, moon', 'put back beside its own');
    const both = packsIn('fine, best, night, day', [A, B]);
    assert.equal(takePack('fine, best, night, day', both[0], both), 'fine, best, day', 'what the other one has stays');
}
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
assert.deepEqual(packs().map(node => node.querySelector('.anomalous-ps-pack-name').textContent), ['质量', '夜景', t('promptWordsOwn'), '默认', '线稿']);
assert.ok(on('夜景') && !on('质量'));
const groups = () => host.querySelectorAll('.anomalous-ps-group');
const framed = () => groups().map(node => `${node.querySelector('.anomalous-ps-group-name').children.map(line => line.textContent).join(' · ')}: ${node.querySelectorAll('.anomalous-ps-tag-text').map(word => word.textContent).join('|')}`);
const group = name => groups().find(node => node.querySelector('.anomalous-ps-group-name').textContent.startsWith(name));
assert.deepEqual(framed(), ['夜景 · 主: night|neon glow'], 'the words of the pack that is in framed, with its name and its model\'s');
assert.ok(group('夜景').querySelector('.anomalous-ps-cover').dataset.cover.includes('main.safetensors'));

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
assert.deepEqual(covers().map(node => node.querySelector('.anomalous-ps-covers-note').textContent), ['夜景', t('promptCoverOut'), t('promptCoverNone')], 'which pack is in named');
assert.equal(cover('水墨').querySelector('.anomalous-ps-cover').textContent, '水', 'no picture: its first letter');
assert.ok(!deck.classList.contains('is-open'));
fire(cover('水墨'), 'click');
assert.deepEqual([open(), shownModels(), deck.classList.contains('is-open')], [['水墨'], ['水墨'], true]);
const [mainCover, drawn] = [cover('主'), group('夜景').querySelector('.anomalous-ps-cover')];
fire(pack('默认'), 'click');
fire(pack('线稿'), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline, lineart');
assert.ok(on('默认') && on('线稿'));
assert.deepEqual(states(), ['主 in', '水墨 in', '没有词 none']);
assert.ok(cover('主') === mainCover && group('夜景').querySelector('.anomalous-ps-cover') === drawn, 'the covers there stay as they are, nothing blinks');
assert.deepEqual(framed(), ['夜景 · 主: night|neon glow', '默认 · 水墨: @ink|thick outline', '线稿 · 水墨: lineart']);
assert.equal(cover('水墨').querySelector('.anomalous-ps-covers-note').textContent, t('promptCoverMany', { count: 2 }));
assert.ok(['默认', '线稿'].every(name => cover('水墨').title.includes(name)), 'which ones, on it');
fire(pack('线稿'), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline', 'the other pack keeps @ink');
fire(buttonNamed(host, t('promptStudioUndo')), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline, lineart', 'the studio\'s Undo');

// A word of a pack gone: still known, said, and put back where the others are; its × takes the whole pack.
const chip = word => host.querySelectorAll('.anomalous-ps-tag').find(node => node.querySelector('.anomalous-ps-tag-text').textContent === word);
fire(chip('neon glow').querySelector('.anomalous-ps-tag-x'), 'click');
assert.equal(value(), 'girl, (night:1.2), @ink, thick outline, lineart');
const short = t('promptPackShort', { count: 1 });
assert.ok(group('夜景').classList.contains('is-short') && group('夜景').textContent.includes(t('promptPackFill', { count: 1 })));
await look();
assert.deepEqual([pack('夜景').getAttribute('aria-pressed'), pack('夜景').querySelector('.anomalous-ps-pack-said').textContent], ['mixed', short]);
assert.deepEqual([cover('主').dataset.state, cover('主').querySelector('.anomalous-ps-covers-note').textContent], ['short', short]);
fire(group('夜景').querySelector('.anomalous-ps-group-fill'), 'click');
assert.equal(value(), 'girl, (night:1.2), neon glow, @ink, thick outline, lineart');
assert.ok(!group('夜景').classList.contains('is-short'));
fire(chip('night').querySelector('.anomalous-ps-tag-x'), 'click');
fire(pack('夜景'), 'click');
assert.equal(value(), 'girl, neon glow, night, @ink, thick outline, lineart', 'or from the list');
fire(group('夜景').querySelector('.anomalous-ps-group-x'), 'click');
assert.equal(value(), 'girl, @ink, thick outline, lineart', 'out, weight and all');
assert.equal(group('夜景'), undefined);
neg.widgets[0].value = 'night, neon glow';
await look();
assert.ok(!on('夜景') && !group('夜景'), 'the negative box has no packs');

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
assert.equal(JSON.parse(localStorage.getItem('anomalous_prompt_studio_prefs')).wordPacks, undefined);

// ---- taken off the canvas, or not ----
// ComfyUI opens each workflow on the one graph object: `openWorkflow` does as it does, another tab and other nodes on it.
const tabs = { workflow: {} };
app.extensionManager = tabs;
const openWorkflow = (tabNow, id, lora, words) => {
    nodes.length = 0;
    links.clear();
    graph.id = id;
    const [model, prompt, ksNow] = [base(1, 'main.safetensors'), text(2, words), sampler(3)];
    const loras = lora ? [loader(4, lora)] : [];
    [model, ...loras].forEach((node, index, all) => connect(node, all[index + 1] || ksNow, 'model'));
    connect(prompt, ksNow, 'positive');
    tabs.workflow.activeWorkflow = tabNow;
    app.canvas.selected_nodes = { 2: prompt };
    return { prompt, lora: loras[0] };
};
const lookTwice = async () => { await look(); await look(); };
const stale = () => host.querySelectorAll('.anomalous-ps-model.is-stale').map(node => node.querySelector('.anomalous-ps-model-name').textContent);
const [tabA, tabB] = [{}, {}];
openWorkflow(tabA, 'a', 'moon.safetensors', 'girl, @moon');
await lookTwice();
assert.deepEqual(stale(), []);
openWorkflow(tabB, 'b', 'ink.safetensors', 'girl, @moon, @ink');
await lookTwice();
assert.deepEqual(stale(), [], 'the LoRA of the workflow opened before was never on this one');
assert.ok(!states().some(line => line.startsWith('月亮')));

const first = openWorkflow(tabA, 'a', '', 'girl, @moon, best quality');
await lookTwice();
assert.deepEqual(stale(), ['月亮'], 'taken off this one');
assert.equal(host.querySelector('.anomalous-ps-model.is-stale .anomalous-ps-pack-words').textContent, '@moon', 'a quality word is anyone\'s');
add(9, 'Lora Loader Stack (rgthree)', ['model'], ['MODEL'], [{ name: 'lora_01', value: 'moon.safetensors' }]);
await lookTwice();
assert.deepEqual(stale(), [], 'back, in another pack\'s node');
nodes.at(-1).widgets[0] = { name: 'text', value: '<lora:moon:1>' };
await lookTwice();
assert.deepEqual(stale(), [], 'or in a text');
nodes.pop();
await lookTwice();
fire(buttonNamed(host, t('loraDeckClean')), 'click');
assert.equal(first.prompt.widgets[0].value, 'girl, best quality');

const { lora: gloss } = openWorkflow(tabB, 'b', 'gloss.safetensors', 'girl, masterpiece');
await lookTwice();
gloss.widgets[0].value = 'ink.safetensors';
await lookTwice();
assert.deepEqual(stale(), [], 'nothing left but a quality word: nothing to clean up');
scope.dispose();
console.log('prompt_model_words: ok');
process.exit(0);

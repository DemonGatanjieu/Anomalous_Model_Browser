// The prompt boxes of Prompt Studio as it runs (ui_prompt_target.js, ui_prompt_box_editor.js): the positive and the
// negative box of one sampler together, whichever is picked on the canvas, one Undo for both; the other one gone or
// wired elsewhere; typing after the last tag, kept while the tags are redrawn, added when the box is left; Backspace;
// a job sheet frame's box shown when a pack goes into it.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const META = { 'main.safetensors': { custom_name: '主', prompt_packs: [{ name: '夜景', words: 'night, neon glow' }] } };
let answer = null; // the translation asked for, answered by hand
const server = recordingFetch(call => {
    if (call.url === '/anomalous/translate') return new Promise(resolve => { answer = resolve; });
    if (!call.url.startsWith('/anomalous/resolve_paths_to_previews')) return {};
    const { paths, folder_types: types } = JSON.parse(call.body);
    return { models: Object.fromEntries(paths.filter(name => META[name]).map(name => [name, { type: types[0], filename: name, metadata: META[name] }])) };
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
globalThis.Option = function Option(label, value) {
    return Object.assign(document.createElement('option'), { textContent: label, value });
};
globalThis.LiteGraph = { registered_node_types: { CLIPTextEncode: { nodeData: { input: { required: { text: ['STRING', { multiline: true }] } } } } } };

const nodes = [];
const links = new Map();
const graph = { _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null,
    beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
const app = { graph, canvas: { graph, setDirty() {}, selected_nodes: {} } };
globalThis.__loadOrderStand = new Proxy(app, { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined) });
const add = (id, type, inputs, outputs, widgets = []) => {
    const node = { id, type, graph, mode: 0, inputs: inputs.map(name => ({ name })), outputs: outputs.map(kind => ({ type: kind, links: [] })), widgets };
    nodes.push(node);
    return node;
};
let nextLink = 1;
const connect = (from, to, input) => {
    links.set(nextLink, { target_id: to.id, target_slot: to.inputs.findIndex(item => item.name === input) });
    from.outputs[0].links = [nextLink++];
};
const text = (id, value) => add(id, 'CLIPTextEncode', ['clip'], ['CONDITIONING'], [{ name: 'text', value }]);
const sampler = id => add(id, 'KSampler', ['model', 'positive', 'negative'], ['LATENT']);
const main = add(1, 'UNETLoader', [], ['MODEL'], [{ name: 'unet_name', value: 'main.safetensors' }]);
const [pos, neg, ks, other] = [text(4, 'girl, rain'), text(5, 'blurry'), sampler(6), sampler(7)];
connect(main, ks, 'model'); connect(pos, ks, 'positive'); connect(neg, ks, 'negative');
app.canvas.selected_nodes = { 5: neg };

const { translate: t } = await import('../web/modules/locales.js');
const { linkFrame, unlinkFrame } = await import('../web/modules/job_sheet_link.js');
const { createViewScope } = await import('../web/modules/ui_lifecycle.js');
const { createPromptWorkbench } = await import('../web/modules/ui_prompt_workbench.js');

const host = document.createElement('div');
document.body.append(host);
const scope = createViewScope();
createPromptWorkbench({}, host, scope, { mode: 'page', onDock() {} });
const look = async () => { await new Promise(resolve => setTimeout(resolve, 560)); await settle(); };
await look();
const boxes = () => host.querySelectorAll('.anomalous-ps-box').filter(box => !box.hidden);
const names = () => boxes().map(box => `${box.querySelector('.anomalous-ps-role').textContent} ${box.querySelector('.anomalous-ps-box-name')?.textContent || ''}`.trim());
const chips = box => box.querySelectorAll('.anomalous-ps-tag');
const typing = box => box.querySelector('.anomalous-ps-add');
const both = [`${t('recipePromptRolePositive')} #4`, `${t('recipePromptRoleNegative')} #5`];

// ---- the two together ----
assert.deepEqual(names(), both, 'the negative picked on the canvas: the positive with it, first');
assert.ok(host.querySelector('.anomalous-ps-target-name').textContent.includes('#4') && host.querySelector('.anomalous-ps-target-name').textContent.includes('#5'));
assert.ok(host.querySelector('.anomalous-ps-pack'), 'the packs are those of the positive one\'s model');
const [first] = boxes();
app.canvas.selected_nodes = { 4: pos };
await look();
assert.equal(boxes()[0], first, 'the other of the two picked: nothing drawn anew');

// ---- typing after the last tag ----
const leave = async (box) => { document.activeElement = document.body; fire(typing(box), 'focusout'); await settle(); await settle(); };
const pick = chip => { fire(chip, 'click'); };
typing(first).value = 'umbrella';
pick(chips(first)[0]);
assert.equal(typing(first).value, 'umbrella', 'the tags drawn again, what is typed stays');
assert.equal(typing(first).parentNode.children.at(-1), typing(first), 'after the last tag');
await leave(first);
assert.equal(pos.widgets[0].value, 'girl, rain, umbrella', 'left without Enter: added all the same');
assert.equal(typing(first).value, '');
typing(boxes()[1]).value = 'text';
fire(typing(boxes()[1]), 'keydown', { key: 'Enter' });
await settle();
assert.equal(neg.widgets[0].value, 'blurry, text');
fire(typing(first), 'keydown', { key: 'Backspace' });
assert.equal(first.querySelector('.is-selected').dataset.index, '2', 'nothing typed: Backspace goes to the last tag');
fire(first.querySelector('.is-selected'), 'keydown', { key: 'Backspace' });
assert.equal(pos.widgets[0].value, 'girl, rain');
assert.equal(document.activeElement, typing(first), 'and typing goes on');
for (let left = 3; left; left--) fire(buttonNamed(host, t('promptStudioUndo')), 'click');
assert.deepEqual([pos.widgets[0].value, neg.widgets[0].value], ['girl, rain', 'blurry'], 'one Undo for both boxes, newest first');

// ---- typed in Chinese: said while it is translated, put in as tags are written ----
typing(first).value = '金色晨光';
fire(typing(first), 'keydown', { key: 'Enter' });
await settle();
assert.ok(first.querySelector('.anomalous-ps-box-head').textContent.includes(t('promptStudioTranslating')));
answer({ status: 'success', translated: 'Golden Morning Light' });
await settle(); await settle();
assert.equal(pos.widgets[0].value, 'girl, rain, golden morning light');
assert.ok(!first.querySelector('.anomalous-ps-box-head').textContent.includes(t('promptStudioTranslating')));

// ---- the other one wired elsewhere, back, and taken off the canvas ----
document.activeElement = document.body;
connect(neg, other, 'negative');
await look();
assert.deepEqual(names(), [t('recipePromptRolePositive')], 'on another sampler: not with this one');
connect(neg, ks, 'negative');
await look();
assert.deepEqual(names(), both);
nodes.splice(nodes.indexOf(pos), 1);
pos.graph = null;
app.canvas.selected_nodes = {};
await look();
assert.deepEqual(names(), [t('recipePromptRoleNegative')], 'the one left stays, not the draft');

// ---- a job sheet frame: a pack goes into the box shown ----
const frame = { '4:text': 'girl', '5:text': 'blurry' };
const link = {
    boxes: () => [{ key: '4:text', role: 'positive', name: '#4', short: '+4' }, { key: '5:text', role: 'negative', name: '#5', short: '-5' }],
    read: key => frame[key], write(key, value) { frame[key] = value; }, number: () => 1, keep: () => ({ cards: [] }),
};
linkFrame(link, '5:text');
assert.deepEqual(names(), [`${t('recipePromptRoleNegative')} #5`], 'one box of a frame at a time');
await look();
fire(host.querySelector('.anomalous-ps-pack'), 'click');
assert.equal(frame['4:text'], 'girl, night, neon glow');
assert.deepEqual(names(), [`${t('recipePromptRolePositive')} #4`], 'the box the words went into is the one shown');
unlinkFrame(link);
scope.dispose();
console.log('prompt_studio_boxes: ok');
process.exit(0);

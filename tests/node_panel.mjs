// Current node (ui_node_assistant.js and its sections): a node that is all prompt lists saved prompts by their words,
// from the first the node lacks on, the Prompts page's among them and the newest first; putting one in changes that
// box alone; saving one keeps it on the Prompts page. A node with one model has its LoRA buttons beside the model, only
// the ways it has. Other nodes keep the values' cards with their two views.
// The real modules and texts are loaded; only the page, the canvas and the server's answers are stand-ins.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, settle, topDialog } from './fake_page/dom.mjs';

const sent = [];
const CARD = { filename: 'mine.json', name: '海边', positive: 'a pier, morning', negative: '', tags: [], timestamp: 300 };
const saved = {
    CLIPTextEncode: [
        { name: '雪山', filename: 'snow.json', timestamp: 100, blocks: [{ type: 'CLIPTextEncode', role: 'positive', context: { promptRole: 'positive' }, widgets_values: ['best quality, a castle, snow, night'] }] },
        { name: '城堡', filename: 'castle.json', timestamp: 200, blocks: [{ type: 'CLIPTextEncode', role: 'positive', context: { promptRole: 'positive' }, widgets_values: ['best quality, a castle'] }] },
        { name: '去杂质', filename: 'clean.json', timestamp: 50, blocks: [{ type: 'CLIPTextEncode', role: 'negative', context: { promptRole: 'negative' }, widgets_values: ['lowres'] }] },
    ],
    KSampler: [{ name: '慢一点', filename: 'slow.json', timestamp: 100, blocks: [{ type: 'KSampler', widgets_values: [30, 7] }] },
        { name: '快一点', filename: 'fast.json', timestamp: 90, blocks: [{ type: 'KSampler', widgets_values: [12, 7] }] }],
};
const document = installPage({
    fetch: async (url, init) => {
        sent.push([url, init?.body ? JSON.parse(init.body) : null]);
        const type = new URL(url, 'http://x').searchParams.get('type');
        const answer = url.startsWith('/anomalous/materials/by_node_type') ? { materials: saved[type] || [] }
            : url.startsWith('/anomalous/materials?category=prompts') ? { status: 'success', materials: [CARD], next_prompt_offset: null }
                : url === '/anomalous/save_prompt_plan' ? { status: 'success', filename: 'new.json' } : {};
        return { ok: true, status: 200, json: async () => answer };
    },
});

const TEXT = { input: { required: { text: ['STRING', { multiline: true }] } } };
const byId = new Map();
const links = new Map();
const graph = { _nodes: [], links, getNodeById: id => byId.get(id) || null, getLink: id => links.get(id), serialize: () => ({ nodes: graph._nodes.map(({ id, type, widgets, inputs, outputs }) => ({ id, type, inputs, outputs, widgets_values: widgets.map(widget => widget.value) })),
    links: [...links.values()].map(link => [link.id, link.origin_id, link.origin_slot, link.target_id, link.target_slot, '*']) }), beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
const listeners = {};
globalThis.LiteGraph = { registered_node_types: { CLIPTextEncode: { nodeData: TEXT } } };
globalThis.__loadOrderStand = new Proxy({}, { get: (_, key) => ({ graph, rootGraph: graph, addEventListener: (type, run) => { (listeners[type] = listeners[type] || []).push(run); } })[key] ?? (key === 'then' ? undefined : () => undefined) });
const changed = () => (listeners.graphChanged || []).forEach(run => run());

const { translate: t } = await import('../web/modules/locales.js');
const { withCards, promptPairOf } = await import('../web/modules/node_prompt_cards.js');
const { parameterRow } = await import('../web/modules/ui_node_param_rows.js');
const { diagnoseNode, initAssistantPanel } = await import('../web/modules/ui_node_assistant.js');

/** A node on the canvas; `into`: [node, input] its first output goes to. */
function add(id, type, widgets, { inputs = [], outputs = [], into = null } = {}) {
    const node = { id, type, title: type, widgets, graph, inputs: inputs.map(slot => ({ name: slot.toLowerCase(), type: slot, link: null })), outputs: outputs.map(slot => ({ name: slot, type: slot, links: [] })), setDirtyCanvas() {} };
    node.widgets_values = widgets.map(widget => widget.value);
    byId.set(id, node);
    graph._nodes.push(node);
    if (into) {
        const [target, slot] = into;
        links.set(id, { id, origin_id: id, origin_slot: 0, target_id: target.id, target_slot: slot });
        node.outputs[0].links.push(id);
        target.inputs[slot].link = id;
    }
    return node;
}
const number = (name, value) => ({ name, value, type: 'number', options: {} });
const sampler = add(1, 'KSampler', [number('steps', 20), number('cfg', 7)], { inputs: ['MODEL', 'positive', 'negative'], outputs: ['LATENT'] });
const text = (id, value, slot) => add(id, 'CLIPTextEncode', [{ name: 'text', value, type: 'customtext' }], { outputs: ['CONDITIONING'], into: [sampler, slot] });
const positive = text(2, 'best quality, a castle, night', 1);
const negative = text(3, 'blurry', 2);
const loader = add(4, 'UNETLoader', [{ name: 'unet_name', value: 'base.safetensors', type: 'combo', options: { values: ['base.safetensors'] } }], { outputs: ['MODEL'], into: [sampler, 0] });
const lora = add(5, 'LoraLoaderModelOnly', [{ name: 'lora_name', value: 'ink.safetensors', type: 'combo', options: { values: ['ink.safetensors'] } }], { inputs: ['MODEL'], outputs: ['MODEL'] });

const owner = { diagnoseNode, initAssistantPanel, assistantPanel: document.createElement('div'), _loadAssistantHistory() {}, openPromptStudio() { this.opened = true; } };
document.body.append(owner.assistantPanel);
const panel = async (node) => { owner.diagnoseNode(node); for (let i = 0; i < 4; i++) await settle(); return owner.assistantPanel; };
const texts = (root, selector) => root.querySelectorAll(selector).map(node => node.textContent.trim());

// --- A prompt node: saved prompts by their words.
{
    const root = await panel(positive);
    assert.deepEqual(texts(root, 'h3'), [t('currentNodePrompts'), t('currentNodeSavedPrompts')]);
    assert.equal(root.querySelector('.anomalous-node-prompt-text').textContent, 'best quality, a castle, night');
    assert.equal(root.querySelector('.anomalous-node-prompt-name'), null, 'one box of a known role has no line of its own');
    assert.deepEqual(texts(root, '.anomalous-node-param-name'), ['海边', '城堡', '雪山'], "the Prompts page's too, the newest first");
    assert.equal(root.querySelector('.anomalous-node-param-viewbox').hidden, true, 'words are not compared in a table');
    assert.equal(root.querySelector('.anomalous-node-param-filterbox').hidden, true);

    const snow = root.querySelectorAll('.anomalous-node-param')[2].querySelector('.anomalous-node-param-text');
    assert.equal(snow.textContent, '… snow, night', 'from the first words the node lacks');
    assert.deepEqual(texts(snow, '.is-same'), ['night'], 'words the node has as well are faint');

    positive.widgets[0].value = 'typed on the canvas';
    changed();
    assert.equal(root.querySelector('.anomalous-node-prompt-text').textContent, 'typed on the canvas');
    root.querySelector('.anomalous-node-prompt').click();
    assert.equal(owner.opened, true, 'a press on the box edits it');

    buttonNamed(root.querySelectorAll('.anomalous-node-param')[0], t('currentNodeUsePrompt')).click();
    assert.equal(positive.widgets[0].value, 'a pier, morning');
    assert.equal(negative.widgets[0].value, 'blurry');
    const same = (await panel(positive)).querySelectorAll('.anomalous-node-param')[0];
    assert.deepEqual(texts(same, '.anomalous-node-param-actions button'), [], 'nothing to put in or compare when it is the same');
}

// --- Saving one keeps it with the Prompts page's prompts, on its own side.
{
    const root = await panel(negative);
    assert.deepEqual(texts(root, '.anomalous-node-param-name'), ['去杂质'], 'positive prompts wait under a folding line');
    buttonNamed(root, t('currentNodeSavePrompt')).click();
    await settle();
    const dialog = topDialog();
    const name = dialog.querySelector('input');
    name.value = '别糊';
    fire(name, 'keydown', { key: 'Enter' });
    for (let i = 0; i < 4; i++) await settle();
    const body = sent.find(([url]) => url === '/anomalous/save_prompt_plan')?.[1];
    assert.equal(body.name, '别糊');
    assert.deepEqual([body.plan.positive, body.plan.negative], ['', 'blurry']);
}

// --- The two lists as one, without a page.
{
    const boxes = [{ index: 0, role: 'positive', widget: { value: ' red hair ' } }, { index: 1, role: 'negative', widget: { value: 'blurry' } }];
    const entry = { name: 'x', values: ['a pier'], sources: [{ kind: 'material' }], timestamp: 5 };
    const card = (role, content, timestamp) => ({ id: `mat_${role}`, filename: 'f.json', title: 'T', content, role, timestamp });
    const all = withCards([entry], [card('positive', 'a pier', 9), card('negative', 'lowres', 7)], boxes);
    assert.deepEqual(all.map(item => [item.values.filter(Boolean), item.sources.length]), [[['lowres'], 1], [['a pier'], 2]], 'the same words are one card with both sources');
    assert.equal(entry.sources.length, 1, 'the list given is not changed');
    assert.deepEqual(withCards([], [card('negative', 'lowres', 7)], [{ index: 2, role: '' }])[0].values, [undefined, undefined, 'lowres'], 'a lone box of no known role takes either side');
    assert.deepEqual(promptPairOf(boxes), { positive: 'red hair', negative: 'blurry', title: 'red hair' });
    assert.equal(promptPairOf([boxes[0], boxes[0]]), null, 'two boxes of one side do not fit in one saved prompt');
}

// --- A node with two boxes: each text says which it is.
{
    const row = { index: 1, label: 'negative', from: 'blurry', to: 'blurry, lowres', status: 'change' };
    assert.equal(parameterRow(row, null, new Set([0, 1])).textContent, 'negative … lowres');
    assert.equal(parameterRow(row, null, new Set([1])).textContent, '… lowres');
}

// --- A model node: the LoRA buttons are the model's, only the ways it has.
{
    const card = (await panel(loader)).querySelector('.anomalous-node-model');
    assert.deepEqual(texts(card, '.anomalous-node-model-acts button'), [t('assistantChangeCurrent'), t('assistantAddLora')]);
    const acts = (await panel(lora)).querySelector('.anomalous-node-model-acts');
    assert.equal(buttonNamed(acts, t('assistantInsertBefore')).disabled, true, 'nothing is wired into it yet');
    assert.equal(buttonNamed(acts, t('assistantInsertAfter')).disabled, false);
}

// --- Another model put in on the canvas shows; a node with values keeps its views.
{
    const root = await panel(loader);
    assert.equal(root.querySelector('.anomalous-node-model-name').title, 'base.safetensors');
    loader.widgets[0].value = 'other.safetensors';
    changed();
    assert.equal(root.querySelector('.anomalous-node-model-name').title, 'other.safetensors');

    await panel(sampler);
    assert.deepEqual(texts(root, 'h3'), [t('currentNodeParams')]);
    assert.equal(root.querySelector('.anomalous-node-param-viewbox').hidden, false);
    assert.equal(root.querySelectorAll('.anomalous-node-param-text').length, 0);
    owner.diagnoseNode(null);
    assert.equal(document.getElementById('anomalous-assistant-placeholder').hidden, false);
    assert.equal(document.getElementById('anomalous-assistant-node-content').hidden, true);
}
console.log('node_panel ok');
process.exit(0);

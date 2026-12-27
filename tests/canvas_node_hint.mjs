import assert from 'node:assert/strict';
import test from 'node:test';
import { installPage, settle } from './fake_page/dom.mjs';

installPage({ lang: 'zh' });
const fakeCanvas = { selected_nodes: {}, onNodeSelected: null, onNodeDeselected: null };
globalThis.__loadOrderStand = { canvas: fakeCanvas, graph: { _nodes: [] } };
globalThis.window.anomalous_browser_lang = 'zh';

const { describeCanvasNodeHint, selectedSingleNode, shouldShowCanvasNodeHint } = await import('../web/modules/canvas_node_hint.js');
const { createCanvasHintReturnBar, installCanvasNodeHint } = await import('../web/modules/ui_canvas_node_hint.js');

const makePromptNode = (id = 10, title = '正向提示词') => ({
    id,
    type: 'CLIPTextEncode',
    title,
    constructor: { nodeData: { input: { required: { text: ['STRING', { multiline: true }] } } } },
    widgets: [{ name: 'text', type: 'customtext', value: '1girl' }],
    outputs: [{ name: 'CONDITIONING', type: 'CONDITIONING', links: [] }],
});

const makeLoraNode = (id = 11, title = 'LoRA加载器') => ({
    id,
    type: 'LoraLoaderModelOnly',
    title,
    widgets: [{ name: 'lora_name', type: 'combo', value: 'style/demo.safetensors' }],
    outputs: [{ name: 'MODEL', type: 'MODEL', links: [] }],
});

const makeBaseModelNode = (id = 12, title = 'UNET加载器') => ({
    id,
    type: 'UNETLoader',
    title,
    widgets: [{ name: 'unet_name', type: 'combo', value: 'anima_v1.safetensors' }],
    outputs: [{ name: 'MODEL', type: 'MODEL', links: [] }],
});

const makeVaeNode = (id = 13, title = 'VAE加载器') => ({
    id,
    type: 'VAELoader',
    title,
    widgets: [{ name: 'vae_name', type: 'combo', value: 'ae.safetensors' }],
    outputs: [{ name: 'VAE', type: 'VAE', links: [] }],
});

const makeSizeNode = (id = 14, title = '空Latent图像') => ({
    id,
    type: 'EmptyLatentImage',
    title,
    widgets: [
        { name: 'width', type: 'number', value: 1024, options: { min: 64, max: 4096, step: 8 } },
        { name: 'height', type: 'number', value: 1024, options: { min: 64, max: 4096, step: 8 } },
    ],
    inputs: [],
});

const makeVideoSizeNode = (id = 15, title = 'Wan视频空画布') => ({
    id,
    type: 'EmptyHunyuanLatentVideo',
    title,
    widgets: [
        { name: 'width', type: 'number', value: 832, options: { min: 64, max: 4096, step: 16 } },
        { name: 'height', type: 'number', value: 480, options: { min: 64, max: 4096, step: 16 } },
        { name: 'length', type: 'number', value: 49, options: { min: 1, max: 201, step: 4 } },
    ],
    inputs: [],
});

const makeSamplerNode = (id = 16, title = 'K采样器') => ({
    id,
    type: 'KSampler',
    title,
    widgets: [{ name: 'steps', type: 'number', value: 20 }],
    inputs: [],
});

test('canvas_node_hint classifies every node family and ignores multi-selection', () => {
    assert.equal(selectedSingleNode({ selected_nodes: {} }), null);
    assert.equal(selectedSingleNode({ selected_nodes: { 11: makeLoraNode(), 16: makeSamplerNode() } }), null);
    assert.equal(selectedSingleNode({ selected_nodes: { 11: makeLoraNode() } }).id, 11);

    assert.deepEqual(describeCanvasNodeHint(makeLoraNode()), {
        id: 11, name: 'LoRA加载器', page: 'assistant', kind: 'lora', actionKey: 'canvasHintLora',
    });
    assert.deepEqual(describeCanvasNodeHint(makeBaseModelNode()), {
        id: 12, name: 'UNET加载器', page: 'assistant', kind: 'base-model', actionKey: 'canvasHintBaseModel',
    });
    assert.deepEqual(describeCanvasNodeHint(makeVaeNode()), {
        id: 13, name: 'VAE加载器', page: 'assistant', kind: 'model', actionKey: 'canvasHintModel',
    });
    assert.deepEqual(describeCanvasNodeHint(makePromptNode()), {
        id: 10, name: '正向提示词', page: 'prompts', kind: 'prompt', actionKey: 'canvasHintPrompt',
    });
    assert.deepEqual(describeCanvasNodeHint(makeSizeNode()), {
        id: 14, name: '空Latent图像', page: 'assistant', kind: 'size', actionKey: 'canvasHintSize',
    });
    assert.deepEqual(describeCanvasNodeHint(makeVideoSizeNode()), {
        id: 15, name: 'Wan视频空画布', page: 'assistant', kind: 'size-video', actionKey: 'canvasHintSizeVideo',
    });
    assert.deepEqual(describeCanvasNodeHint(makeSamplerNode()), {
        id: 16, name: 'K采样器', page: 'assistant', kind: 'node', actionKey: 'canvasHintNode',
    });

    assert.equal(shouldShowCanvasNodeHint({ page: 'assistant' }, 'models'), true);
    assert.equal(shouldShowCanvasNodeHint({ page: 'assistant' }, 'prompts'), true);
    assert.equal(shouldShowCanvasNodeHint({ page: 'assistant' }, 'assistant'), false);
    assert.equal(shouldShowCanvasNodeHint({ page: 'prompts' }, 'models'), true);
    assert.equal(shouldShowCanvasNodeHint({ page: 'prompts' }, 'assistant'), false, 'Current node has its own button to the Prompts page');
    assert.equal(shouldShowCanvasNodeHint({ page: 'prompts' }, 'prompts'), false);
});

test('header pill offers non-intrusive jump, lights the dot on Prompts, and returns cleanly to previous page + detail', async () => {
    const modal = document.createElement('div');
    modal.classList.add('visible');
    const rightGroup = document.createElement('div');
    const headerTools = document.createElement('div');
    rightGroup.appendChild(headerTools);

    const promptsBtn = document.createElement('button');
    promptsBtn.id = 'anomalous-prompts-btn';
    promptsBtn.dataset.ambTooltip = '提示词';
    document.body.append(modal, rightGroup, promptsBtn);

    let currentPage = 'models';
    const detailModel = { filename: 'demo.safetensors', name: 'Demo' };
    const opened = [];
    const owner = {
        modal,
        detailPanel: { style: { display: 'flex' } },
        currentDetailModel: detailModel,
        modelView: '',
        shownShellPage: () => currentPage,
        pageDisplayName: page => ({ models: '模型库', prompts: '提示词', assistant: '当前节点' }[page] || page),
        goTo(page) {
            owner.clearCanvasHintReturn?.();
            currentPage = page;
            opened.push(['goTo', page]);
            owner.refreshCanvasNodeHint?.();
        },
        openCurrentNode() {
            owner.clearCanvasHintReturn?.();
            currentPage = 'assistant';
            opened.push(['openCurrentNode']);
            owner.refreshCanvasNodeHint?.();
        },
        showDetail(model) {
            opened.push(['showDetail', model.filename]);
        },
    };

    const { pill } = installCanvasNodeHint(owner, { rightGroup, before: headerTools });
    assert.equal(pill.hidden, true);
    assert.equal(rightGroup.firstChild, pill);

    // Selecting a LoRA node on the canvas shows the pill without changing pages; Prompts is not its page.
    const lora = makeLoraNode();
    fakeCanvas.selected_nodes = { [lora.id]: lora };
    fakeCanvas.onNodeSelected(lora);
    await settle();

    assert.equal(currentPage, 'models', 'selecting a canvas node must never steal focus away from Models');
    assert.equal(pill.hidden, false);
    assert.equal(pill.querySelector('.anomalous-canvas-node-name').textContent, 'LoRA加载器');
    assert.equal(pill.querySelector('.anomalous-canvas-node-action').textContent, '词包 / 换模型');
    assert.equal(promptsBtn.classList.contains('has-canvas-node'), false);

    // Clicking the pill jumps to Current node, hides the pill, and offers one-click return.
    pill.onclick({ stopPropagation() {} });
    assert.equal(currentPage, 'assistant');
    assert.equal(pill.hidden, true);

    const returnBar = createCanvasHintReturnBar(owner, 'assistant');
    assert.ok(returnBar, 'return bar appears when entered via the canvas node pill');
    assert.equal(returnBar.querySelector('button').textContent, '← 回到 模型库');

    // Clicking return restores Models and the previously open model detail.
    returnBar.querySelector('button').onclick();
    assert.equal(currentPage, 'models');
    assert.deepEqual(opened, [
        ['openCurrentNode'],
        ['goTo', 'models'],
        ['showDetail', 'demo.safetensors'],
    ]);
    assert.equal(createCanvasHintReturnBar(owner, 'assistant'), null, 'return state is cleared after returning');

    // Selecting a pure prompt node offers Prompt Studio instead.
    const promptNode = makePromptNode();
    fakeCanvas.selected_nodes = { [promptNode.id]: promptNode };
    fakeCanvas.onNodeSelected(promptNode);
    await settle();
    assert.equal(pill.hidden, false);
    assert.equal(pill.querySelector('.anomalous-canvas-node-action').textContent, '去提示词工坊');
    assert.equal(promptsBtn.classList.contains('has-canvas-node'), true);
    assert.match(promptsBtn.dataset.ambTooltip, new RegExp(promptNode.title || promptNode.type));

    // Box-selecting two nodes hides the pill cleanly, and the dot with it.
    fakeCanvas.selected_nodes = { [promptNode.id]: promptNode, [lora.id]: lora };
    fakeCanvas.onNodeSelected(lora);
    await settle();
    assert.equal(promptsBtn.classList.contains('has-canvas-node'), false);
    assert.equal(promptsBtn.dataset.ambTooltip, '提示词');
    assert.equal(pill.hidden, true);
});

/**
 * The current-node panel (Node Assistant): what the selected node is, then what can be done with it: a LoRA beside it,
 * the models it loads (ui_node_model_card.js), its picture size and video length (ui_node_size.js), its prompts
 * (ui_node_prompts.js) and the values saved for its type (ui_node_parameters.js). It follows the canvas: the node
 * selected, and another model put in the node.
 */

import { api } from "../../../scripts/api.js";
import { app } from "../../../scripts/app.js";
import { translate as t } from "./locales.js";
import { loraInsertionCapabilities, planLoraInsertion } from "./graph_splice.js";
import { MODEL_FILE_PATTERN } from "./model_picker.js";
import { findModelComboWidget, getNativeWidgetValues } from "./ui_node_model_picker.js";
import { renderModelCard } from "./ui_node_model_card.js";
import { renderNodeParameters } from "./ui_node_parameters.js";
import { renderNodePrompts } from "./ui_node_prompts.js";
import { renderNodeSize } from "./ui_node_size.js";
import { anomalousAlert } from "./ui_dialog.js";
import { createCanvasHintReturnBar } from "./ui_canvas_node_hint.js";
import { button, el } from "./ui_dom.js";
import { promptBoxes } from "./prompt_boxes.js";

/** Follows the canvas's selection while the panel is shown (once for the page). */
function hookSelection(owner) {
    if (owner._assistantPanelHooked) return;
    owner._assistantPanelHooked = true;
    const shown = () => owner.assistantPanel && owner.assistantPanel.style.display !== 'none';
    const { onNodeSelected, onNodeDeselected } = app.canvas;
    app.canvas.onNodeSelected = function (node) {
        onNodeSelected?.apply(this, arguments);
        if (shown()) owner.diagnoseNode(node);
    };
    app.canvas.onNodeDeselected = function () {
        onNodeDeselected?.apply(this, arguments);
        if (shown()) owner.diagnoseNode(Object.values(app.canvas.selected_nodes || {})[0] || null);
    };
}

export function initAssistantPanel() {
    this.assistantPanelInitialized = true;
    this.assistantPanel.style.padding = '0';
    this.assistantPanel.style.overflow = 'hidden';
    hookSelection(this);
    const none = el('div', 'anomalous-node-none');
    none.id = 'anomalous-assistant-placeholder';
    none.append(el('strong', '', t('assistantSelectNode')), el('p', '', t('assistantSelectNodeHint')));
    const content = el('div', 'anomalous-node-content');
    content.id = 'anomalous-assistant-node-content';
    content.hidden = true;
    this.assistantPanel.replaceChildren(none, content);
}

function getInsertionCapabilityMessage(capability) {
    const messages = {
        missing_graph_or_node: 'doctorGraphUnavailable',
        missing_chain_inputs: 'doctorMissingChainInputs',
        unconnected_chain_inputs: 'doctorUnconnectedChainInputs',
        missing_chain_outputs: 'doctorMissingChainOutputs',
    };
    return t(messages[capability?.code] || 'doctorUnsupportedInsertion');
}

/** Picks a LoRA to insert before / after `anchorNode`; the picker wires it in (graph_splice.js). */
export function openLoraInsertionPicker(anchorNode, direction) {
    const plan = planLoraInsertion(app.graph, anchorNode, direction, { textEncoder: false });
    const heading = t(direction === 'before' ? 'assistantInsertBefore' : 'assistantInsertAfter');
    if (!plan.supported) {
        void anomalousAlert(getInsertionCapabilityMessage(plan), heading);
        return;
    }

    const insertedNode = typeof LiteGraph !== 'undefined' ? LiteGraph.createNode('LoraLoader') : null;
    if (!insertedNode) {
        void anomalousAlert(t('doctorCreateLoraFailed'), heading);
        return;
    }

    const modelWidget = findModelComboWidget(insertedNode);
    if (!modelWidget || getNativeWidgetValues(insertedNode, modelWidget).length === 0) {
        void anomalousAlert(t('doctorLoraNotReady'), heading);
        return;
    }

    this._openGalleryReplacer(insertedNode, modelWidget, {
        mode: 'insert',
        direction,
        anchorNode,
        modelTypeLabel: 'LoRA',
    });
}

/** The rail's Current node button: the panel for the selected node, or the hint to select one. */
export function openCurrentNode(owner) {
    owner.enterToolPage?.('assistant');
    owner.hideAllPanels();
    owner.assistantPanel.style.display = 'flex';
    if (!owner.assistantPanelInitialized) owner.initAssistantPanel();
    owner.diagnoseNode(Object.values(app.canvas?.selected_nodes || {})[0] || null);
}

const modelWidgets = node => (node.widgets || []).filter(widget => widget.type === 'combo' && typeof widget.value === 'string' && MODEL_FILE_PATTERN.test(widget.value));

/** The node's name, with its type's when the user named it, and (`identity`) its place in the workflow. */
function nodeHead(node, identity) {
    const head = el('header', 'anomalous-node-head');
    const kind = node.constructor?.title || node.type || '';
    const name = el('strong', 'anomalous-node-title', node.title || kind || 'Node');
    name.title = [node.title, node.type].filter(Boolean).join('\n');
    head.append(name);
    if (kind && node.title && kind !== node.title) head.append(el('span', 'anomalous-node-kind', kind));
    head.append(identity);
    return head;
}

/** Buttons to put a LoRA before or after `node`; a way it never has is left out, one not wired yet says so. */
function loraButtons(owner, node) {
    const ways = Object.entries(loraInsertionCapabilities(app.graph, node))
        .filter(([, way]) => way.supported || way.code === 'unconnected_chain_inputs');
    if (!ways.some(([, way]) => way.supported)) return [];
    return ways.map(([direction, way]) => {
        const label = ways.length === 1 ? 'assistantAddLora' : direction === 'before' ? 'assistantInsertBefore' : 'assistantInsertAfter';
        const add = button('anomalous-node-btn', t(label), () => owner.openLoraInsertionPicker(node, direction), way.supported ? '' : getInsertionCapabilityMessage(way));
        add.disabled = !way.supported;
        return add;
    });
}

export function diagnoseNode(node) {
    this.assistantHistoryRequest?.abort();
    this.assistantHistoryRequest = new AbortController();
    const { signal } = this.assistantHistoryRequest;
    if (!this.assistantPanelInitialized) this.initAssistantPanel();
    const none = document.getElementById('anomalous-assistant-placeholder');
    const content = document.getElementById('anomalous-assistant-node-content');
    if (!none || !content || !app.graph?._nodes) return;
    none.hidden = Boolean(node);
    content.hidden = !node;
    content.replaceChildren();
    if (!node) return;

    const backBar = createCanvasHintReturnBar(this, 'assistant');
    const identity = el('small', 'anomalous-node-context');
    identity.hidden = true;
    const body = el('div', 'anomalous-node-body');
    content.append(...(backBar ? [backBar] : []), nodeHead(node, identity), body);

    const models = modelWidgets(node);
    const loras = loraButtons(this, node);
    if (models.length !== 1 && loras.length) {
        const row = el('div', 'anomalous-node-model-acts is-alone');
        row.append(...loras);
        body.append(row);
    }
    for (const widget of models) void renderModelCard(this, node, widget, body, models.length === 1 ? loras : []);
    renderNodeSize(app, node, body, signal);
    renderNodePrompts(this, node, body, signal);
    renderNodeParameters(node, body, this, identity);

    // Another model put in on the canvas, or a prompt that is another side's now: the cards are those of the new.
    const held = () => [...modelWidgets(node).map(widget => widget.value), ...promptBoxes(node, { fed: true }).map(box => `${box.name}:${box.role}`)].join('\n');
    const drawn = held();
    api.addEventListener('graphChanged', () => {
        if (held() === drawn || !body.getClientRects().length) return;
        const { scrollTop } = body;
        this.diagnoseNode(node);
        content.querySelector('.anomalous-node-body').scrollTop = scrollTop;
    }, { signal });
}

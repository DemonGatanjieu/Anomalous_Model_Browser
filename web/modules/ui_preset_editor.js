/**
 * The editor of a new preset in a workflow's details (ui_recipe_set_view.js, parameterState.editor: its draft,
 * a copy of the workflow or of the preset shown, and its name): the preset's name, then each node's values on
 * the reading paper. A model value (a checkpoint, UNET, LoRA or Power Lora Loader row, VAE, CLIP, ControlNet,
 * model patch…) is a card that opens AMB's model picker (ui_preset_model_slot.js); other values are typed.
 * Run-to-run values (a seed) and secrets are not editable. Save posts the draft as a new preset of the
 * workflow (POST /anomalous/save_parameter) and selects it; Cancel drops it. Either way rerender().
 */

import { translate as t } from './locales.js';
import { anomalousAlert } from './ui_dialog.js';
import { applyRecipeWidgetChanges } from './recipe_parser.js';
import { appendText, appendValueViewer, button } from './ui_recipe_detail_dom.js';
import { nextSetName } from './ui_param_set_keys.js';
import { comfyWidgetLabels } from './material_inspector.js';
import { nodeName } from './node_labels.js';
import { nodeValues } from './recipe_flow.js';
import { UPLOAD_BUTTON, widgetLabel } from './widget_labels.js';
import { editorValueText, isVolatileParameter, parameterNodeOrder, parseEditorValue } from './ui_recipe_parameter_utils.js';
import { renderModelSlot, slotFolders } from './ui_preset_model_slot.js';

const SECRET = /(?:api.?key|access.?token|auth|password|passwd|secret|credential)/i;
const MAX_ROWS = 1200;

/** The workflow's own value at node `id`'s `index`, to mark a pick that differs. */
function ownValue(recipe, id, index) {
    const node = (recipe?.workflow?.nodes || []).find(candidate => String(candidate?.id) === String(id));
    return Array.isArray(node?.widgets_values) ? node.widgets_values[index] : undefined;
}

function save(editorState, nameInput, recipe, owner, parameterState, rerender, saveButton) {
    return async () => {
        const name = nameInput.value.trim() || recipe.name || t('recipeParameterUntitled');
        saveButton.disabled = true;
        try {
            const response = await fetch('/anomalous/save_parameter', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name, tags: recipe.tags || [], notes: recipe.notes || '', params: editorState.draft.params || {},
                    workflow: editorState.draft.workflow, recipe_filename: owner.recipeDetailFilename,
                }),
            });
            if (!response.ok) throw new Error('parameter note save failed');
            const { filename } = await response.json();
            parameterState.editor = null;
            parameterState.status = 'idle';
            parameterState.selectedFilename = filename || null;
            await parameterState.refresh?.(true);
            rerender?.();
        } catch (error) {
            console.error('Could not save the new parameter notebook:', error);
            await anomalousAlert(t('recipeParameterSaveError'));
            saveButton.disabled = false;
        }
    };
}

/** One value's row: a model card, a text box, or why it cannot be changed. */
function valueRow(list, { recipe, editorState, workflowNode, node, widget, index }) {
    const value = workflowNode.widgets_values[index];
    const label = widgetLabel(widget.name) || widget.name || `${t('recipeDetailWidget')} ${index + 1}`;
    const row = appendText(list, 'div', '', 'anomalous-preset-editor-row');
    appendText(row, 'span', label, 'anomalous-preset-editor-label').title = widget.name || '';
    const change = (next) => {
        applyRecipeWidgetChanges(editorState.draft.params || {}, editorState.draft.workflow, [{
            nodeId: workflowNode.id, widgetIndex: index, value: next, previousValue: workflowNode.widgets_values[index],
        }]);
        workflowNode.widgets_values[index] = next;
    };
    const volatile = isVolatileParameter(node, widget, index);
    if (volatile || SECRET.test(String(widget.name || ''))) {
        appendValueViewer(row, t(volatile ? 'recipeDetailVolatileIgnored' : 'recipeParameterSensitiveHidden'), '', { copy: false });
        return;
    }
    const folders = slotFolders(workflowNode, index, value);
    if (folders) {
        const row_ = value && typeof value === 'object';
        const own = ownValue(recipe, workflowNode.id, index);
        renderModelSlot(row, {
            value: row_ ? value.lora : value, folders, label: [nodeName(node), label].filter(Boolean).join(' · '),
            original: row_ ? own?.lora : own,
            onPick: file => change(row_ ? { ...workflowNode.widgets_values[index], lora: file } : file),
        });
        return;
    }
    const long = typeof value === 'string' && (value.length > 100 || /text|prompt/i.test(String(widget.name || '')));
    const input = document.createElement(long ? 'textarea' : 'input');
    input.className = 'anomalous-preset-editor-input';
    input.value = editorValueText(value);
    input.setAttribute('aria-label', label);
    if (long) input.rows = Math.min(8, Math.max(3, input.value.split(/\r?\n/).length));
    input.onchange = () => {
        try {
            change(parseEditorValue(input.value, workflowNode.widgets_values[index]));
            input.classList.remove('is-invalid');
        } catch (error) {
            input.classList.add('is-invalid');
            console.warn('Parameter input invalid:', error);
        }
    };
    row.appendChild(input);
}

/** Draws the editor of parameterState.editor into `wrapper`. */
export function renderParameterNotebookEditor(wrapper, owner, recipe, parameterState, rerender) {
    const editorState = parameterState.editor;
    editorState.draft.params = editorState.draft.params || {};
    const editor = appendText(wrapper, 'section', '', 'anomalous-preset-editor');
    const head = appendText(editor, 'div', '', 'anomalous-preset-editor-head');
    appendText(head, 'h3', t('recipeParameterNew'), 'anomalous-preset-editor-title');
    const actions = appendText(head, 'div', '', 'anomalous-preset-editor-actions');
    button(actions, t('recipeParameterCancel'), 'anomalous-btn-ghost').onclick = () => {
        parameterState.editor = null;
        rerender?.();
    };
    const saveButton = button(actions, t('recipeParameterSave'), 'anomalous-btn-primary');

    const nameRow = appendText(editor, 'label', '', 'anomalous-preset-editor-name');
    appendText(nameRow, 'span', t('recipeParameterName'));
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 200;
    nameInput.value = editorState.name || nextSetName(recipe, parameterState.notebooks);
    nameRow.appendChild(nameInput);
    saveButton.onclick = save(editorState, nameInput, recipe, owner, parameterState, rerender, saveButton);

    const nodes = appendText(editor, 'div', '', 'anomalous-preset-editor-nodes');
    let rows = 0;
    for (const { summary: node, workflowNode } of parameterNodeOrder(editorState.draft)) {
        if (!workflowNode || !Array.isArray(workflowNode.widgets_values)) continue;
        const widgets = Array.isArray(node?.widgets) && node.widgets.length
            ? node.widgets
            : workflowNode.widgets_values.map((value, index) => ({ name: comfyWidgetLabels(workflowNode.type)[index] || `${t('recipeDetailWidget')} ${index + 1}`, index, value }));
        const names = nodeValues(workflowNode).map(item => item.name);
        const block = document.createElement('article');
        block.className = 'anomalous-preset-editor-node';
        appendText(block, 'strong', nodeName(node) || t('recipeDetailUnknownNode'), 'anomalous-preset-editor-node-title').title = node.type || '';
        const list = appendText(block, 'div', '', 'anomalous-preset-editor-rows');
        widgets.forEach((widget = {}, at) => {
            const index = Number.isInteger(widget.index) ? widget.index : at;
            if (rows >= MAX_ROWS || index < 0 || index >= workflowNode.widgets_values.length || [names[index], widget.name].includes(UPLOAD_BUTTON)) return;
            valueRow(list, { recipe, editorState, workflowNode, node, widget, index });
            rows += 1;
        });
        if (list.childElementCount) nodes.appendChild(block);
    }
    if (!nodes.childElementCount) appendText(nodes, 'p', t('recipeDetailNoSavedParameters'), 'anomalous-wfd-muted');
}

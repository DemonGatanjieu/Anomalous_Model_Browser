/**
 * A recipe's values, for its details (ui_recipe_set_view.js): which text is a prompt and its
 * role (automatic or set by hand, saved with the recipe), the prompts' boxes, every node's
 * values (unnamed ones labelled by their node type's widgets; a common node titled by its plain name
 * with its type pale after it; a model file by AMB's name, on the "Show file names" switch; a
 * preset's value unlike the workflow's own orange, the own one struck out before it). The editor of a
 * new preset is ui_preset_editor.js.
 */

import { translate } from "./locales.js";
import { anomalousAlert } from "./ui_dialog.js";
import { isSupportedPromptNodeType } from "./recipe_parser.js";
import { PROMPT_ROLES, appendCopyButton, appendText, appendValueViewer, button, displayValue } from "./ui_recipe_detail_dom.js";
import { updateRecipeMetadata } from "./ui_recipe_metadata.js";
import { comfyWidgetLabels } from "./material_inspector.js";
import { isVolatileParameter, parameterNodeOrder, promptRoleLabel } from "./ui_recipe_parameter_utils.js";
import { nodeValues, sameValue } from "./recipe_flow.js";
import { isModelFile } from "./workflow_stages.js";
import { nodeLabel } from "./node_labels.js";
import { paintModelName } from "./ui_model_name_switch.js";
import { FRAME_WIDGETS, framesIn } from "./video_length.js";

const t = (key, params) => translate(key, params);
const PROMPT_WIDGET_NAME = /^(?:text|prompt|positive|negative|conditioning|clip_text)$/i;

function promptTextForNode(source, node) {
    const values = [];
    for (const widget of node?.widgets || []) {
        if (!PROMPT_WIDGET_NAME.test(String(widget?.name || ''))) continue;
        const value = fullWidgetValue(source, node, widget);
        if (typeof value === 'string' && value.trim() && !values.includes(value.trim())) values.push(value.trim());
    }
    if (!values.length && isSupportedPromptNodeType(node?.type)) {
        const workflowNode = (source?.workflow?.nodes || []).find((candidate) => String(candidate?.id) === String(node?.id));
        const value = workflowNode?.widgets_values?.find((candidate) => typeof candidate === 'string' && candidate.trim());
        if (value) values.push(value.trim());
    }
    return values.join('\n\n');
}

function legacyPromptRole(params, text) {
    if (!text) return null;
    const positive = new Set(Array.isArray(params?.promptPositive) ? params.promptPositive : []);
    const negative = new Set(Array.isArray(params?.promptNegative) ? params.promptNegative : []);
    if (positive.has(text) && !negative.has(text)) return 'positive';
    if (negative.has(text) && !positive.has(text)) return 'negative';
    return null;
}

function promptEntries(source, roleOwner = source) {
    const params = source?.params || {};
    const roleParams = roleOwner?.params || {};
    const overrides = roleParams.promptRoleOverrides || {};
    const entries = [];
    for (const node of params.nodes || []) {
        const text = promptTextForNode(source, node);
        if (!text) continue;
        const isKnown = isSupportedPromptNodeType(node?.type);
        const isTextCandidate = isKnown || (node.widgets || []).some((widget) => PROMPT_WIDGET_NAME.test(String(widget?.name || '')));
        if (!isTextCandidate) continue;
        const override = overrides[String(node.id)]?.role;
        const automaticRole = PROMPT_ROLES.has(node.role)
            ? node.role
            : (isKnown ? legacyPromptRole(params, text) : null);
        entries.push({
            id: node.id,
            type: node.type || 'Unknown',
            title: node.title || node.type || t('recipeDetailUnknownNode'),
            text,
            supported: isKnown,
            automaticRole: automaticRole || 'unknown',
            role: PROMPT_ROLES.has(override) ? override : (automaticRole || 'unknown'),
            manual: PROMPT_ROLES.has(override),
        });
    }
    return entries;
}

export function promptValues(source, roleOwner = source) {
    const positive = [];
    const negative = [];
    const entries = promptEntries(source, roleOwner);
    for (const entry of entries) {
        if ((entry.role === 'positive' || entry.role === 'both') && !positive.includes(entry.text)) positive.push(entry.text);
        if ((entry.role === 'negative' || entry.role === 'both') && !negative.includes(entry.text)) negative.push(entry.text);
    }
    return { positive, negative, entries };
}

function paramsWithPromptRole(recipe, nodeId, selectedRole) {
    const params = JSON.parse(JSON.stringify(recipe?.params || {}));
    const overrides = { ...(params.promptRoleOverrides || {}) };
    const key = String(nodeId);
    if (selectedRole === 'auto') {
        delete overrides[key];
    } else if (PROMPT_ROLES.has(selectedRole)) {
        const workflowNode = (recipe?.workflow?.nodes || []).find((node) => String(node?.id) === key);
        overrides[key] = {
            role: selectedRole,
            nodeType: workflowNode?.type || (params.nodes || []).find((node) => String(node?.id) === key)?.type || 'Unknown',
            source: 'manual',
        };
    }
    if (Object.keys(overrides).length) params.promptRoleOverrides = overrides;
    else delete params.promptRoleOverrides;

    const owner = { ...recipe, params };
    const resolved = promptEntries(owner, owner);
    params.promptPositive = [...new Set(resolved.filter((entry) => entry.role === 'positive' || entry.role === 'both').map((entry) => entry.text))];
    params.promptNegative = [...new Set(resolved.filter((entry) => entry.role === 'negative' || entry.role === 'both').map((entry) => entry.text))];
    return params;
}

function fullWidgetValue(recipe, node, widget) {
    const workflowNode = (recipe?.workflow?.nodes || []).find((candidate) => String(candidate?.id) === String(node?.id));
    const index = Number.isInteger(widget?.index) ? widget.index : -1;
    if (index >= 0 && Array.isArray(workflowNode?.widgets_values) && workflowNode.widgets_values[index] !== undefined) {
        return workflowNode.widgets_values[index];
    }
    return widget?.value;
}

function renderParameterField(parent, label, value, options = {}) {
    if (value === undefined || value === null || value === '') return false;
    const row = document.createElement('div');
    row.className = 'anomalous-recipe-detail-parameter-row';
    const text = displayValue(value);
    if (options.wide || Array.isArray(value) || typeof value === 'object' || text.length > 35) {
        row.classList.add('is-wide');
    }
    appendText(row, 'span', label, 'anomalous-recipe-detail-label');
    appendValueViewer(
        row,
        options.redact ? t('recipeDetailVolatileIgnored') : value,
        '',
        { collapse: options.collapse !== false, copy: options.copy !== false && !options.redact },
    );
    parent.appendChild(row);
    return true;
}

/**
 * Every node's values of `source`, 15 nodes at a time (Show more for the rest). `star(node, widget)`:
 * a button put before each named value (or null for none); `own`: the workflow's own nodes by id,
 * for a preset, so a value it sets otherwise is marked.
 */
const POWER_LORA = /^Power Lora Loader/;
/** A Power Lora Loader row as read ("file · strength", "· off" when it is off); null for anything else it saves (dividers, its header, the add button). */
const loraRow = value => (value && typeof value === 'object' && typeof value.lora === 'string'
    ? [value.lora, value.strength, value.on === false ? translate('workflowFlowRowOff') : ''].filter(part => part !== '' && part != null).join(' · ')
    : null);

/** A model value by AMB's name; `link(element, file)` may make the name open the model (ui_preset_models.js linkModel). */
function paintWidgetModel(element, value, link = null) {
    if (isModelFile(value)) {
        paintModelName(element, value);
        link?.(element, value);
    } else if (loraRow(value)) {
        element.textContent = '';
        const name = appendText(element, 'span', value.lora);
        paintModelName(name, value.lora);
        link?.(name, value.lora);
        element.append(document.createTextNode(loraRow(value).slice(value.lora.length)));
    }
}

/** A Power Lora Loader's rows as its widgets, shown "LoRA 1", … (no star: a row is no widget of its own to rank); other nodes' widgets as they are. */
function shownWidgets(widgets, type, values) {
    if (!POWER_LORA.test(type) || !Array.isArray(values)) return widgets;
    const rows = widgets.map((widget, at) => ({ ...widget, index: Number.isInteger(widget.index) ? widget.index : at }))
        .filter(widget => loraRow(values[widget.index]) !== null);
    return rows.map((widget, at) => ({ ...widget, name: '', label: `LoRA ${at + 1}` }));
}

function savedWidgets(type, raw) {
    if (!Array.isArray(raw)) return Object.entries(raw || {}).map(([name, value], index) => ({ name, index, value }));
    const labels = comfyWidgetLabels(type);
    return raw.map((value, index) => ({ name: labels[index] || '', index, value }));
}

export function renderRawNodesLazy(parent, source, { star = null, own = null, ordered = parameterNodeOrder(source), link = null, video = null } = {}) {
    if (!ordered.length) {
        appendText(parent, 'p', t('recipeDetailNoSavedParameters'), 'anomalous-wfd-muted');
        return;
    }
    const nodeList = document.createElement('div');
    nodeList.className = 'anomalous-recipe-detail-parameter-list';

    let renderedCount = 0;
    const PAGE_SIZE = 15;

    const renderNextBatch = () => {
        const batch = ordered.slice(renderedCount, renderedCount + PAGE_SIZE);
        for (const { summary: node, workflowNode } of batch) {
            const raw = workflowNode?.widgets_values;
            const type = workflowNode?.type || node?.type || '';
            const widgets = shownWidgets(node.widgets?.length ? node.widgets : savedWidgets(type, raw), type, raw);
            if (!widgets.length) continue;
            const quiet = /^(?:RandomNoise|Seed(?:Generator| \(rgthree\))?)$/i.test(type);
            const block = document.createElement(quiet ? 'details' : 'article');
            block.className = 'anomalous-recipe-detail-parameter-node';
            block.dataset.nodeId = String(node.id);
            if (widgets.length > 3) block.classList.add('is-many');
            const named = String(node.title || type);
            const plain = nodeLabel(type);
            const title = (plain && named.endsWith(type) ? named.slice(0, named.length - type.length) + plain : named) || t('recipeDetailUnknownNode');
            const nodeHeader = document.createElement(quiet ? 'summary' : 'div');
            nodeHeader.className = 'anomalous-recipe-material-node-header';
            appendText(nodeHeader, 'strong', title, 'anomalous-recipe-detail-node-title').title = type;
            if (type && title !== type) appendText(nodeHeader, 'small', type, 'anomalous-wfd-muted');
            block.appendChild(nodeHeader);
            const names = workflowNode ? nodeValues(workflowNode).map(item => item.name) : []; // ComfyUI's own names: a saved list's are its labels
            const widgetsContainer = document.createElement('div');
            widgetsContainer.className = 'anomalous-recipe-detail-node-widgets';
            for (let visibleIndex = 0; visibleIndex < widgets.length; visibleIndex += 1) {
                const widget = widgets[visibleIndex] || {};
                const index = Number.isInteger(widget.index) ? widget.index : visibleIndex;
                const saved = Array.isArray(raw) ? raw[index] : raw?.[widget.name];
                const value = saved === undefined ? widget.value : saved;
                const label = widget.label || widget.name || `${t('recipeDetailWidget')} ${index + 1}`;
                const volatile = isVolatileParameter(node, widget, index);
                const shown = renderParameterField(widgetsContainer, label, volatile ? 0 : (loraRow(value) ?? value), {
                    redact: volatile,
                    collapse: false,
                });
                const id = workflowNode?.id ?? node?.id;
                const named = shown ? widgetsContainer.lastElementChild.querySelector('.anomalous-recipe-detail-label') : null;
                if (shown && !volatile) paintWidgetModel(widgetsContainer.lastElementChild.querySelector('.anomalous-recipe-detail-full-value'), value, link);
                const mark = named && star && widget.name && !volatile && id !== undefined ? star({ id, type: workflowNode?.type || node?.type || '' }, widget.name) : null;
                if (mark) named.prepend(mark);
                if (named && (volatile || widget.name === 'control_after_generate')) named.parentElement.classList.add('is-secondary');
                if (shown && [names[index], widget.name].some(name => FRAME_WIDGETS.includes(name)) && Number.isFinite(value)) {
                    appendText(widgetsContainer.lastElementChild, 'small', framesIn(value, video), 'anomalous-wfd-video-length');
                }
                const before = own?.get(String(id))?.widgets_values;
                const old = Array.isArray(before) ? before[index] : before?.[widget.name];
                if (named && !volatile && old !== undefined && !sameValue(old, value)) {
                    named.parentElement.classList.add('is-changed');
                    const was = loraRow(old) ?? displayValue(old);
                    const struck = named.parentElement.appendChild(Object.assign(document.createElement('s'), { className: 'anomalous-wfd-flow-was', textContent: was, title: was }));
                    paintWidgetModel(struck, old);
                }
            }
            if (widgetsContainer.childElementCount) {
                block.appendChild(widgetsContainer);
                nodeList.appendChild(block);
            }
        }
        renderedCount += batch.length;

        const oldBtn = parent.querySelector('.anomalous-recipe-lazy-expand-btn');
        if (oldBtn) oldBtn.remove();

        if (renderedCount < ordered.length) {
            const remaining = ordered.length - renderedCount;
            const expandBtn = document.createElement('button');
            expandBtn.type = 'button';
            expandBtn.className = 'anomalous-recipe-lazy-expand-btn';
            expandBtn.textContent = `${t('recipeRawNodesShowMore')} (${remaining})`;
            expandBtn.onclick = (e) => {
                e.preventDefault();
                renderNextBatch();
            };
            parent.appendChild(expandBtn);
        }
    };
    parent.appendChild(nodeList);
    renderNextBatch();
}

const LONG_PROMPT = 320; // longer prompts open folded to a few lines

/** A prompt's role menu: automatic (what the wiring says) or set by hand, saved with the recipe. */
function promptRoleMenu(owner, recipe, entry, box, rerender) {
    const menu = document.createElement('select');
    menu.className = 'anomalous-wfd-prompt-role';
    menu.title = `${t('recipePromptRoleChoose')} — ${t('recipePromptSupportNotice')}`;
    for (const [value, label] of [
        ['auto', `${t('recipePromptRoleAutomatic')} · ${promptRoleLabel(entry.automaticRole)}`],
        ['positive', t('recipePromptRolePositive')],
        ['negative', t('recipePromptRoleNegative')],
        ['both', t('recipePromptRoleBoth')],
        ['unknown', t('recipePromptRoleUnknown')],
        ['ignored', t('recipePromptRoleIgnored')],
    ]) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        menu.appendChild(option);
    }
    menu.value = entry.manual ? entry.role : 'auto';
    menu.onchange = async () => {
        const previous = entry.manual ? entry.role : 'auto';
        menu.disabled = true;
        box.classList.add('is-saving');
        try {
            await updateRecipeMetadata(owner, recipe, { params: paramsWithPromptRole(recipe, entry.id, menu.value) });
            rerender?.();
        } catch (error) {
            console.error('Could not update prompt role:', error);
            menu.value = previous;
            menu.disabled = false;
            box.classList.remove('is-saving');
            await anomalousAlert(t('recipePromptRoleSaveError'));
        }
    };
    return menu;
}

/** The prompts of `source` (a recipe or one of its sets): role, node, Copy, and Show all when long. */
export function renderPromptSection(parent, owner, recipe, source, rerender) {
    const prompts = promptValues(source, recipe);
    if (!prompts.entries.length) {
        appendText(parent, 'p', t('recipeDetailNoPrompts'), 'anomalous-wfd-muted');
        return;
    }
    const list = document.createElement('div');
    list.className = 'anomalous-wfd-prompts';
    for (const entry of prompts.entries) {
        const box = document.createElement('section');
        box.className = `anomalous-wfd-prompt is-${entry.role}`;
        const head = document.createElement('div');
        head.className = 'anomalous-wfd-prompt-head';
        head.appendChild(promptRoleMenu(owner, recipe, entry, box, rerender));
        const node = appendText(head, 'span', entry.title || entry.type, 'anomalous-wfd-prompt-node');
        node.title = entry.type || '';
        appendCopyButton(head, entry.text);
        box.appendChild(head);
        const text = appendText(box, 'div', entry.text, 'anomalous-wfd-prompt-text');
        if (entry.text.length > LONG_PROMPT) {
            text.classList.add('is-folded');
            const toggle = button(box, t('recipePromptShowAll'), 'anomalous-wfd-prompt-toggle');
            toggle.onclick = () => {
                const folded = text.classList.toggle('is-folded');
                toggle.textContent = t(folded ? 'recipePromptShowAll' : 'recipePromptFold');
            };
        }
        list.appendChild(box);
    }
    parent.appendChild(list);
}
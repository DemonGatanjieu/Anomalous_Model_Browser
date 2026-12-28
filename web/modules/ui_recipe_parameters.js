/**
 * A recipe's values, for its details (ui_recipe_set_view.js): which text is a prompt and its
 * role (automatic or set by hand, saved with the recipe), and every node's values as a table: the node
 * at the left (a common one by its plain name with its type pale under it), its values at the right,
 * each by its plain name (widget_labels.js; unnamed ones by their node type's widgets, a prompt by its
 * role); a model file by AMB's name, on the "Show file names" switch; a preset's value unlike the
 * workflow's own orange, the own one struck out after it. A press on a value changes it there (ui_value_edit.js).
 */

import { translate as t } from "./locales.js";
import { anomalousAlert } from "./ui_dialog.js";
import { isSupportedPromptNodeType } from "./recipe_parser.js";
import { PROMPT_ROLES, appendCopyButton, appendText, button, displayValue } from "./ui_recipe_detail_dom.js";
import { updateRecipeMetadata } from "./ui_recipe_metadata.js";
import { comfyWidgetLabels } from "./material_inspector.js";
import { isVolatileParameter, parameterNodeOrder, promptRoleLabel } from "./ui_recipe_parameter_utils.js";
import { nodeValues, sameValue } from "./recipe_flow.js";
import { isModelFile } from "./workflow_stages.js";
import { nodeLabel } from "./node_labels.js";
import { UPLOAD_BUTTON, widgetLabel } from "./widget_labels.js";
import { paintModelName } from "./ui_model_name_switch.js";
import { addPromptMeaning } from "./ui_prompt_meaning.js";
import { FRAME_WIDGETS, framesIn } from "./video_length.js";

const PAGE_SIZE = 15;
const SHORT = 35; // longer values take a line of their own
const LONG = 600; // longer ones open folded to a few lines
const NOISE_ONLY = /^(?:RandomNoise|Seed(?:Generator| \(rgthree\))?)$/i;
const AFTER_RUN = 'control_after_generate';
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

const POWER_LORA = /^Power Lora Loader/;
/** A Power Lora Loader row as read ("file · strength", "· off" when it is off); null for anything else it saves (dividers, its header, the add button). */
const loraRow = value => (value && typeof value === 'object' && typeof value.lora === 'string'
    ? [value.lora, value.strength, value.on === false ? t('workflowFlowRowOff') : ''].filter(part => part !== '' && part != null).join(' · ')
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

/** One value: its name (`name`: an element, or the words with the widget's own name in the tooltip), the value and a copy button; `quiet`: words in its place. */
function valueField(parent, name, own, value, { quiet = '', video = null, link = null, edit = null } = {}) {
    const text = quiet || (loraRow(value) ?? displayValue(value));
    const model = !quiet && (isModelFile(value) || loraRow(value) !== null);
    const field = appendText(parent, 'div', '', `anomalous-wfd-value${quiet ? ' is-quiet' : model ? ' is-model' : text.length > SHORT || typeof name !== 'string' ? ' is-wide' : ''}`);
    const head = appendText(field, 'span', '', 'anomalous-wfd-value-name');
    if (typeof name === 'string') {
        const words = appendText(head, 'span', name);
        if (own && own !== name) words.title = own;
    } else head.append(name);
    const shown = appendText(field, 'span', text, 'anomalous-wfd-value-text');
    if (quiet) return field;
    if (model) paintWidgetModel(shown, value, link);
    edit?.(field, shown, model);
    if (FRAME_WIDGETS.includes(own) && Number.isFinite(value)) appendText(field, 'small', framesIn(value, video), 'anomalous-wfd-video-length');
    if (text.length > LONG) {
        shown.classList.add('is-folded');
        const toggle = button(field, t('recipePromptShowAll'), 'anomalous-wfd-value-toggle');
        toggle.onclick = () => {
            toggle.textContent = t(shown.classList.toggle('is-folded') ? 'recipePromptShowAll' : 'recipePromptFold');
        };
    }
    appendCopyButton(head, displayValue(value));
    return field;
}

/** Strikes the workflow's own value `old` under the preset's in `field`. */
function markChanged(field, old) {
    const was = loraRow(old) ?? displayValue(old);
    field.classList.add('is-changed');
    const struck = appendText(field, 's', was, 'anomalous-wfd-flow-was');
    struck.title = was;
    paintWidgetModel(struck, old);
}

const SEEDS = { randomize: 'seedRandom', increment: 'seedUp', decrement: 'seedDown', fixed: 'seedFixed' };
/** A seed in words, by what ComfyUI does with it after a run (`after`, control_after_generate); the number only when it stays. */
const seedWords = (seed, after) => (Object.hasOwn(SEEDS, after) ? t(SEEDS[after], { seed }) : t('recipeDetailVolatileIgnored'));

/** A node's row: what it is at the left, its values at the right; null when it has none to show. */
function nodeRow({ summary: node, workflowNode }, { star, own, link, video, prompts, editing }) {
    const raw = workflowNode?.widgets_values;
    const type = workflowNode?.type || node?.type || '';
    const widgets = shownWidgets(node.widgets?.length ? node.widgets : savedWidgets(type, raw), type, raw);
    const names = workflowNode ? nodeValues(workflowNode).map(item => item.name) : []; // ComfyUI's own names: a saved list's are its labels
    const id = workflowNode?.id ?? node?.id;
    const values = document.createElement('div');
    values.className = 'anomalous-wfd-values';
    let entry = prompts?.get(String(id)) || null;
    const placeOf = (widget, at) => (Number.isInteger(widget.index) ? widget.index : at);
    const valueOf = (widget, at) => {
        const saved = Array.isArray(raw) ? raw[placeOf(widget, at)] : raw?.[widget.name];
        return saved === undefined ? widget.value : saved;
    };
    const after = widgets.findIndex(widget => widget?.name === AFTER_RUN);
    const seeded = after >= 0 && widgets.some((widget, at) => isVolatileParameter(node, widget, placeOf(widget, at)));
    widgets.forEach((widget = {}, at) => {
        if (seeded && at === after) return; // said with the seed
        const index = placeOf(widget, at);
        if ([names[index], widget.name].includes(UPLOAD_BUTTON)) return;
        const value = valueOf(widget, at);
        const quiet = isVolatileParameter(node, widget, index) ? seedWords(value, after < 0 ? '' : valueOf(widgets[after], after)) : '';
        if (!quiet && (value === undefined || value === null || value === '')) return;
        const comfy = FRAME_WIDGETS.includes(names[index]) ? names[index] : widget.name;
        let name = widget.label || widgetLabel(widget.name) || widget.name || `${t('recipeDetailWidget')} ${index + 1}`;
        if (entry && typeof value === 'string' && value.trim() && entry.text.includes(value.trim())) {
            name = entry.menu(); // a prompt's name is its role, which one may set
            entry = null;
        }
        const label = typeof name === 'string' ? name : t('recipeDetailPrompts');
        const edit = editing && workflowNode && ((box, shown, model) => editing(box, shown, model, { node: workflowNode, index, name: names[index] || widget.name || '', label, value }));
        const field = valueField(values, name, comfy, value, { quiet, video, link, edit });
        if (quiet) return;
        if (typeof name !== 'string') addPromptMeaning(field.firstElementChild, field, value);
        const mark = star && widget.name && id !== undefined ? star({ id, type }, widget.name) : null;
        if (mark) field.firstElementChild.append(mark);
        const before = own?.get(String(id))?.widgets_values;
        const old = Array.isArray(before) ? before[index] : before?.[widget.name];
        if (old !== undefined && !sameValue(old, value)) markChanged(field, old);
    });
    if (!values.childElementCount) return null;
    const noise = NOISE_ONLY.test(type);
    const row = document.createElement(noise ? 'details' : 'article');
    row.className = 'anomalous-wfd-node';
    row.dataset.nodeId = String(node.id);
    const named = String(node.title || type);
    const plain = nodeLabel(type);
    const title = (plain && named.endsWith(type) ? named.slice(0, named.length - type.length) + plain : named) || t('recipeDetailUnknownNode');
    const head = appendText(row, noise ? 'summary' : 'div', '', 'anomalous-wfd-node-head');
    appendText(head, 'strong', title, 'anomalous-wfd-node-title').title = type;
    if (type && title !== type) appendText(head, 'small', type, 'anomalous-wfd-node-type');
    row.append(values);
    return row;
}

/**
 * Every node's values of `source`, 15 nodes at a time (Show more for the rest). `star(node, widget)`:
 * a button beside each named value (or null for none); `own`: the workflow's own nodes by id,
 * for a preset, so a value it sets otherwise is marked; `prompts`: promptMenus(); `editing`: ui_value_edit.js valueEditor, where values can be changed.
 */
export function renderRawNodesLazy(parent, source, { star = null, own = null, ordered = parameterNodeOrder(source), link = null, video = null, prompts = null, editing = null } = {}) {
    if (!ordered.length) {
        appendText(parent, 'p', t('recipeDetailNoSavedParameters'), 'anomalous-wfd-muted');
        return;
    }
    const list = appendText(parent, 'div', '', 'anomalous-wfd-nodes');
    let drawn = 0;
    const next = () => {
        const rows = ordered.slice(drawn, drawn + PAGE_SIZE).map(entry => nodeRow(entry, { star, own, link, video, prompts, editing }));
        list.append(...rows.filter(Boolean));
        drawn += PAGE_SIZE;
        if (drawn >= ordered.length) return;
        const more = button(parent, t('recipeRawNodesShowMore', { count: ordered.length - drawn }), 'anomalous-recipe-lazy-expand-btn');
        more.onclick = () => {
            more.remove();
            next();
        };
    };
    next();
}

/** A prompt's role menu: automatic (what the wiring says) or set by hand, saved with the recipe. */
function promptRoleMenu(owner, recipe, entry, rerender) {
    const menu = document.createElement('select');
    menu.className = 'anomalous-wfd-prompt-role';
    menu.title = `${t('recipePromptRoleChoose')} — ${t('recipePromptSupportNotice')}`;
    for (const [value, label] of [
        ['auto', `${promptRoleLabel(entry.automaticRole)} · ${t('recipePromptRoleAutomatic')}`],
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
    const before = entry.manual ? entry.role : 'auto';
    menu.value = before;
    menu.onchange = async () => {
        menu.disabled = true;
        try {
            await updateRecipeMetadata(owner, recipe, { params: paramsWithPromptRole(recipe, entry.id, menu.value) });
            rerender?.();
        } catch (error) {
            console.error('Could not update prompt role:', error);
            menu.value = before;
            menu.disabled = false;
            await anomalousAlert(t('recipePromptRoleSaveError'));
        }
    };
    return menu;
}

/** The prompts of `source` (a recipe or one of its sets) by node id: the text, and the menu of its role. */
export const promptMenus = (owner, recipe, source, rerender) => new Map(promptEntries(source, recipe)
    .map(entry => [String(entry.id), { text: entry.text, menu: () => promptRoleMenu(owner, recipe, entry, rerender) }]));

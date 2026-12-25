/** Node values for the current preset, grouped at first use or filtered by the selected flow block. */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { promptMenus, renderRawNodesLazy } from './ui_recipe_parameters.js';
import { groupParameters, parameterNodeOrder } from './ui_recipe_parameter_utils.js';
import { valueEditor } from './ui_value_edit.js';
import { usedIn } from './recipe_flow.js';
import { partTag, stageTag } from './workflow_summary.js';
import { pickedIn, roleOf, shownFlow } from './ui_recipe_flow.js';
import { listedSets } from './ui_recipe_sets.js';
import { paintModelName } from './ui_model_name_switch.js';
import { partName } from './node_labels.js';
import { linkModel } from './ui_preset_models.js';

const hasValues = node => (Array.isArray(node?.widgets_values) ? node.widgets_values.length : Object.keys(node?.widgets_values || {}).length) > 0;

function stateKey(item, used) {
    if (used) return 'workflowFlowRuns';
    if (item.state === 'off') return 'workflowFlowOff';
    return item.state === 'skipped' ? 'workflowFlowSkipped' : 'workflowFlowUnused';
}

/** A node inside a subgraph is titled with the subgraph's name before its own. */
const titled = node => (node.place?.length
    ? { ...node, title: `${node.place.filter(Boolean).join(' › ')} › ${node.title || node.type}` } : node);

/** Preserve saved widget names, legacy summaries and exposed subgraph widgets. */
function orderedValues(source, flow) {
    const nodes = [...flow.nodes.values()].filter(node => !node.held).map(titled);
    for (const node of source.workflow?.nodes || []) {
        if (!flow.nodes.has(String(node.id))) nodes.push(node);
    }
    return parameterNodeOrder({ params: source.params, workflow: { nodes, links: flow.links } })
        .filter(({ workflowNode, summary }) => hasValues(workflowNode) || summary.widgets?.length);
}

/** Draws the default groups or the selected block with the same value and star renderers. */
export function renderStageParameters(main, ctx, notebook, star) {
    const { parameterState, recipe } = ctx;
    const { flow, own } = shownFlow(ctx, notebook);
    const item = pickedIn(flow, parameterState.flowPick);
    const source = notebook?.data?.workflow ? notebook.data : recipe;
    const ordered = orderedValues(source, flow);
    const options = {
        video: flow.video,
        star: (node, widget) => String(node.id).includes(':') ? null : star(node, widget),
        own: notebook ? new Map([...own.nodes, ...(recipe.workflow?.nodes || []).map(node => [String(node.id), node])]) : null,
        link: (element, file) => linkModel(element, ctx, file),
        prompts: promptMenus(ctx.owner, recipe, source, ctx.rerender),
        editing: valueEditor(ctx),
    };
    if (!item) {
        const fallback = flow.stages.some(stage => stage.kind) ? t('recipeDiffOther') : t('workflowAllNodeValues');
        const groups = groupParameters(ordered, flow.stages);
        for (const { stage, entries } of groups) {
            const section = appendText(main, 'section', '', 'anomalous-wfd-section anomalous-wfd-stage');
            const heading = stage ? roleOf(stage, flow) : fallback;
            const head = appendText(section, 'div', '', 'anomalous-wfd-section-head');
            appendText(head, 'h3', heading);
            if (stage && stageTag(stage)) appendText(head, 'small', stageTag(stage), 'anomalous-wfd-muted');
            renderRawNodesLazy(section, source, { ...options, ordered: entries });
        }
        return null;
    }
    const ids = item.sampler ? item.parameterNodes : new Set(item.ids);
    const nodes = ordered.filter(entry => ids.has(String(entry.summary.id)));
    const used = usedIn(flow, parameterState.flowPick);
    const box = document.createElement('section');
    box.className = 'anomalous-wfd-section anomalous-wfd-pick';
    const head = appendText(box, 'div', '', 'anomalous-wfd-pick-head');
    const title = appendText(head, 'div', '', 'anomalous-wfd-pick-title');
    appendText(title, 'strong', roleOf(item, flow));
    if (!item.sampler) {
        const name = appendText(title, 'span', partName(item, flow), 'anomalous-wfd-pick-name');
        if (item.file && item.kind !== 'post') {
            paintModelName(name, item.file, item.file.split(/[\\/]/).pop());
            linkModel(name, ctx, item.file);
        }
    }
    const tag = item.sampler ? stageTag(item) : partTag(item);
    if (tag) appendText(title, 'span', tag, 'anomalous-wfd-muted');
    appendText(title, 'span', t('workflowFlowPickCount', { count: nodes.length }), 'anomalous-wfd-muted');
    appendText(head, 'span', t(stateKey(item, used)), `anomalous-wfd-flow-state${used ? ' is-on' : ''}`);
    button(head, t('workflowFlowShowAll'), 'anomalous-wf-filter').onclick = () => {
        parameterState.flowPick = null;
        ctx.rerender();
    };
    if (!used) {
        const presets = [{ label: t('workflowOwnValues'), filename: null, flow: own },
            ...listedSets(recipe, parameterState.notebooks).map(set => ({ label: set.name || t('recipeParameterUntitled'), filename: set.filename, workflow: set.data?.workflow }))];
        const where = presets.filter(preset => preset.filename !== (notebook?.filename ?? null)
            && usedIn(preset.flow || shownFlow(ctx, { data: { workflow: preset.workflow } }).flow, parameterState.flowPick));
        const line = appendText(box, 'div', '', 'anomalous-wfd-flow-links');
        appendText(line, 'span', t(where.length ? 'workflowFlowRunsIn' : 'workflowFlowRunsNowhere'));
        for (const preset of where) {
            button(line, preset.label, 'anomalous-wfd-flow-link').onclick = () => {
                ctx.select('set', preset.filename);
            };
        }
    }
    renderRawNodesLazy(box, source, { ...options, ordered: nodes });
    main.appendChild(box);
    return box;
}

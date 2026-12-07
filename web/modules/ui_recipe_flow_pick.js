/**
 * The box picked in a workflow's flow (ui_recipe_flow.js), at the top of the values under it
 * (ui_recipe_set_view.js), nothing while none is: what it is with its key values, whether it runs
 * with the values shown, how many nodes it has, "Show all" to drop the pick, and the values of only
 * its nodes (a stage's: its sampler and what it rests on, inside subgraphs too; a part's: its own
 * nodes), in the order they run, a value the preset changed orange with the workflow's own struck
 * out. A box unused with these values names the presets that use it, each a button to that preset.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { renderRawNodesLazy } from './ui_recipe_parameters.js';
import { usedIn } from './recipe_flow.js';
import { partTag, stageTag } from './workflow_summary.js';
import { pickedIn, roleOf, shownFlow } from './ui_recipe_flow.js';
import { listedSets } from './ui_recipe_sets.js';
import { paintModelName } from './ui_model_name_switch.js';
import { partName } from './node_labels.js';

const hasValues = node => (Array.isArray(node?.widgets_values) ? node.widgets_values.length : Object.keys(node?.widgets_values || {}).length) > 0;

function stateKey(item, used) {
    if (used) return 'workflowFlowRuns';
    if (item.state === 'off') return 'workflowFlowOff';
    return item.state === 'skipped' ? 'workflowFlowSkipped' : 'workflowFlowUnused';
}

/** A node inside a subgraph is titled with the subgraph's name before its own. */
const titled = node => (node.place?.length
    ? { ...node, title: `${node.place.filter(Boolean).join(' › ')} › ${node.title || node.type}` } : node);

/** Draws the picked box's values into `main`; `star(node, widget)` as for every node's values. Returns the section, or null. */
export function renderFlowPick(main, ctx, notebook, star) {
    const { parameterState, recipe } = ctx;
    const { flow, own, changed } = shownFlow(ctx, notebook);
    const item = pickedIn(flow, parameterState.flowPick);
    if (!item) return null;
    const ids = new Set(item.sampler ? item.nodes : item.ids);
    const nodes = [...flow.nodes.values()].filter(node => ids.has(String(node.id)) && !node.held && hasValues(node)).map(titled);
    const used = usedIn(flow, parameterState.flowPick);
    const box = document.createElement('section');
    box.className = 'anomalous-wfd-section anomalous-wfd-pick';
    const head = appendText(box, 'div', '', 'anomalous-wfd-pick-head');
    const title = appendText(head, 'div', '', 'anomalous-wfd-pick-title');
    appendText(title, 'strong', roleOf(item, flow));
    if (!item.sampler) {
        const name = appendText(title, 'span', partName(item, flow), 'anomalous-wfd-pick-name');
        if (item.file && item.kind !== 'post') paintModelName(name, item.file);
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
                parameterState.editor = null;
                ctx.select('set', preset.filename);
            };
        }
    }
    if (notebook && nodes.some(node => changed.has(String(node.id)))) appendText(box, 'small', t('workflowFlowDiffNote'), 'anomalous-wfd-muted');
    const list = appendText(box, 'div', '');
    renderRawNodesLazy(list, { workflow: { nodes, links: flow.links }, params: {} }, {
        star: star && ((node, widget) => (String(node.id).includes(':') ? null : star(node, widget))),
        own: notebook ? own.nodes : null,
    });
    main.appendChild(box);
    return box;
}

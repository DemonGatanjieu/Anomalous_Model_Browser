/**
 * A workflow's flow on top of its details (ui_recipe_detail.js), small and only its structure, read
 * by recipe_flow.js with the values shown (the workflow's own or a preset): the stages in the order
 * they run (makes the base, goes on, enlarges and redraws), then the picture nodes after them and
 * the saves; over the stages one lane each for the model files, the LoRAs and the control models,
 * each a bar over the stages it feeds (a faint line over them says a click picks). Every box says its one or two key values on its one line
 * (workflow_summary.js: a stage's steps, an enlargement and redraw, a strength, a video's frames),
 * models by AMB's names (model_names.js, redrawn on the "Show file names" switch). A stage these
 * values do not run is dashed and says so, a part they leave unused is dashed; what a preset sets
 * unlike the workflow's own is orange (a part its own values do not use too) (paintFlowSummary writes the same flow as a sentence for the
 * notes' place). A box's other values are its tooltip; a click picks it
 * (parameterState.flowPick, a node id, kept while the details are open, across presets too) and the
 * values under the flow show only its nodes (ui_recipe_flow_pick.js); a second click shows all again.
 */

import { translate as t } from './locales.js';
import { appendText } from './ui_recipe_detail_dom.js';
import { changedNodes, flowLanes, readFlow, sameValue, stageMark, touched } from './recipe_flow.js';
import { flowSummary, partTag, shortNumber, stageJob, stageTag, videoTag } from './workflow_summary.js';
import { paintModelName } from './ui_model_name_switch.js';
import { modelIndex, onModelNamesChange, valueLabel } from './model_names.js';
import { partName } from './node_labels.js';

const KIND_CLASS = { model: 'is-supply', lora: 'is-supply', control: 'is-guard', post: 'is-guard' };

/** What a box of the flow is: a stage by its number and job, anything else by its role. */
export const roleOf = (item, flow) => (item.sampler ? `${stageMark(item.n)} ${stageJob(item, flow)}` : t(`workflowFlowRole_${item.kind}`));

const read = new WeakMap(); // workflow -> its flow, read once while the details draw it again and again
const flowOf = (workflow) => {
    if (!workflow || typeof workflow !== 'object') return readFlow({});
    if (!read.has(workflow)) read.set(workflow, readFlow(workflow));
    return read.get(workflow);
};

/** The flow of `ctx.recipe` with the values shown: preset `notebook`'s, or its own (null). */
export function shownFlow(ctx, notebook) {
    const { recipe } = ctx;
    const shown = notebook?.data?.workflow || recipe.workflow;
    const flow = flowOf(shown);
    const own = notebook ? flowOf(recipe.workflow) : flow;
    return { shown, flow, own, changed: notebook ? changedNodes(recipe.workflow, shown) : new Set() };
}

// Only mounted summaries repaint on a name switch. Detached preset panels can be collected.
const summaries = new WeakMap();
let watchingNames = false;
function paintSummary(element) {
    const entry = summaries.get(element);
    if (entry) element.textContent = flowSummary(entry.flow, file => valueLabel(entry.index, file));
}

export function paintFlowSummary(element, flow) {
    if (!flow.stages.some(stage => stage.state === 'run')) return false;
    const entry = { flow, index: null };
    summaries.set(element, entry);
    element.dataset.ambFlowSummary = '';
    paintSummary(element);
    if (!watchingNames) {
        watchingNames = true;
        onModelNamesChange(() => document.querySelectorAll('[data-amb-flow-summary]').forEach(paintSummary));
    }
    modelIndex().then(index => {
        entry.index = index;
        if (element.isConnected) paintSummary(element);
    }, () => { /* the file names stay */ });
    return true;
}

/** The box picked in `flow` (a stage or a part with node `id`), or null. */
export const pickedIn = (flow, id) => (id && (flow.stages.find(stage => stage.sampler === id) || flow.parts.find(part => part.ids.includes(id)))) || null;

/**
 * Whether the values shown set part `part` of `flow` unlike the workflow's own (`own`, `changed` the
 * nodes they change): a part its own values do not use; a change in its node, a row of a node with
 * several (a Power Lora Loader's) only when that row's strength differs.
 */
export function partChanged(part, flow, own, changed) {
    const mine = own.parts.find(item => item.kind === part.kind && item.file === part.file && item.name === part.name);
    if (!mine) return true;
    if (!part.ids.some(id => changed.has(id))) return false;
    const rows = Math.max(...[flow, own].map(read => read.parts.filter(item => item.ids[0] === part.ids[0]).length));
    return rows < 2 || !sameValue(mine.strength, part.strength);
}

/** Puts grid cell `item` on row `row` over columns `from` to `to`. */
function place(item, row, from, to = from) {
    item.style.gridRow = String(row);
    item.style.gridColumn = `${from} / ${to + 1}`;
    return item;
}

/** One box of the flow, a button: its `name` (a model `file` named by AMB), a short `tag` after it; `tip` is its tooltip. */
function box(parent, { className, name, file, tag, tip, changed, off, picked, onPick }) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `anomalous-wfd-flow-box ${className}${changed ? ' is-changed' : ''}${off ? ' is-off' : ''}${picked ? ' is-picked' : ''}`;
    item.setAttribute('aria-pressed', String(Boolean(picked)));
    const label = appendText(item, 'span', name, 'anomalous-wfd-flow-name');
    if (file) {
        paintModelName(label, file, valueLabel(null, file));
        label.removeAttribute('title'); // the box's own tooltip says more
    }
    if (tag) appendText(item, 'span', tag, 'anomalous-wfd-flow-tag');
    const describe = () => {
        item.dataset.ambTooltip = tip();
        item.setAttribute('aria-description', item.dataset.ambTooltip);
    };
    describe();
    item.addEventListener('pointerenter', describe);
    item.addEventListener('focus', describe);
    item.onclick = onPick;
    parent.appendChild(item);
    return item;
}

function stageFacts(stage, index) {
    const facts = [stage.model ? valueLabel(index, stage.model) : t('workflowFlowNoModel')];
    if (stage.state === 'off') facts.push(t('workflowFlowOff'));
    else if (stage.state === 'skipped') facts.push(t('workflowFlowSkipped'));
    else if (stage.window) facts.push(t('workflowFlowWindow', { from: stage.window[0], to: stage.window[1] }));
    else if (stage.steps !== undefined && !stage.unknownSplit) facts.push(t('workflowFlowSteps', { steps: stage.steps }));
    if (typeof stage.upscale === 'number') facts.push(`×${shortNumber(stage.upscale)}`);
    if (stage.denoise !== undefined && stage.denoise < 1) facts.push(t('workflowFlowDenoise', { value: shortNumber(stage.denoise) }));
    if (stage.cfg !== undefined) facts.push(`CFG ${shortNumber(stage.cfg)}`);
    if (stage.guidance !== undefined) facts.push(t('workflowFlowGuidance', { value: shortNumber(stage.guidance) }));
    if (typeof stage.samplerName === 'string') facts.push(stage.samplerName);
    return facts.join(' · ');
}

/** A part's values worth a glance and the stages it feeds that run, for its tooltip. */
function partFacts(part, flow, running) {
    const facts = [];
    if (part.kind === 'post') {
        const node = flow.nodes.get(part.ids[0]);
        const values = (Array.isArray(node?.widgets_values) ? node.widgets_values : []).filter(value => ['string', 'number'].includes(typeof value));
        facts.push(...values.slice(0, 2).map(String));
    }
    if (typeof part.strength === 'number') facts.push(t('workflowFlowStrength', { value: shortNumber(part.strength) }));
    if (part.kind === 'post') return facts.join(' · ');
    const feeds = part.stages.filter(n => running.has(n));
    facts.push(part.on ? t('workflowFlowFeeds', { stages: feeds.map(stageMark).join('') }) : t('workflowFlowUnused'));
    return facts.join(' · ');
}

/** The flow of `ctx.recipe` with preset `notebook` (null: its own values) shown; null when it has no sampler. */
export function renderFlow(ctx, notebook) {
    const { parameterState } = ctx;
    const { flow, own, changed } = shownFlow(ctx, notebook);
    if (!flow.stages.length) return null;
    let index = null;
    modelIndex().then(result => { index = result; }, () => { /* the file name stays available */ });
    const lit = new Set(touched(flow.stages, changed, own.stages));
    const running = new Set(flow.stages.filter(stage => stage.state === 'run').map(stage => stage.n));
    const panel = document.createElement('section');
    panel.className = 'anomalous-wfd-flow';
    const pick = (id) => {
        parameterState.flowPick = parameterState.flowPick === id ? null : id;
        if (ctx.view.kind !== 'set') ctx.select('set');
        else ctx.rerender();
    };
    const partBox = part => box(grid, {
        className: KIND_CLASS[part.kind], name: partName(part, flow), file: part.kind === 'post' ? '' : part.file, tag: partTag(part),
        tip: () => [roleOf(part), part.file ? valueLabel(index, part.file) : partName(part, flow), partFacts(part, flow, running)].filter(Boolean).join(' · '),
        changed: partChanged(part, flow, own, changed), off: !part.on, picked: part.ids.includes(parameterState.flowPick), onPick: () => pick(part.ids[0]),
    });
    const after = flow.parts.filter(part => part.kind === 'post');
    const grid = appendText(panel, 'div', '', 'anomalous-wfd-flow-grid');
    grid.style.gridTemplateColumns = `max-content repeat(${flow.stages.length}, minmax(0, 1fr)) repeat(${after.length + 1}, minmax(0, 0.64fr))`;
    if (flow.stages.length + after.length > 4) grid.classList.add('is-long');
    let row = 1;
    for (const lane of flowLanes(flow)) {
        lane.rows.forEach((bars, at) => {
            if (!at) place(appendText(grid, 'span', t(`workflowFlowRole_${lane.kind}`), 'anomalous-wfd-flow-lane'), row, 1);
            for (const { part, from, to } of bars) place(partBox(part), row, from + 1, to + 1);
            row += 1;
        });
    }
    place(appendText(grid, 'span', t('workflowFlowLaneStages'), 'anomalous-wfd-flow-lane'), row, 1);
    for (const stage of flow.stages) {
        place(box(grid, {
            className: `is-stage${stage.n > 1 ? ' is-step' : ''}`, name: roleOf(stage, flow), tag: stageTag(stage), tip: () => [roleOf(stage, flow), stageFacts(stage, index)].join(' · '),
            changed: lit.has(stage.n), off: stage.state !== 'run', picked: parameterState.flowPick === stage.sampler, onPick: () => pick(stage.sampler),
        }), row, stage.n + 1);
    }
    after.forEach((part, at) => place(partBox(part), row, flow.stages.length + 2 + at).classList.add('is-step'));
    const save = appendText(grid, 'div', '', 'anomalous-wfd-flow-save is-step');
    appendText(save, 'span', t('workflowFlowSave'), 'anomalous-wfd-flow-name');
    const saveTag = videoTag(flow.video) || (flow.saves > 1 ? `×${flow.saves}` : '');
    if (saveTag) appendText(save, 'span', saveTag, 'anomalous-wfd-flow-tag');
    save.title = [t('workflowFlowSaves', { count: flow.saves }), flow.video?.seconds && t('workflowSumSeconds', { value: shortNumber(flow.video.seconds) })].filter(Boolean).join(' · ');
    place(save, row, flow.stages.length + after.length + 2);
    return panel;
}

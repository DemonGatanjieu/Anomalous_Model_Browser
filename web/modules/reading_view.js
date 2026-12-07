/**
 * A workflow's reading view (阅读视图) without DOM: the fixed blocks a person, an AI or this program writes
 * into the recipe as `reading_view` ({ version, blocks }; api/reading_view.py checks every one, its limits
 * are LIMITS here), the draft this program writes from the workflow itself when none is saved, and the
 * live reads the page draws them with: a key value as the shown values (the workflow's own or a preset)
 * set it, which models and values the editor offers, and the view tidied for saving. Blocks: idea
 * (title, text), flow (steps of a title and a sentence, each maybe bound to a stage or part by node id),
 * models (a model value and why), params (a node's widget and a note, read live), pictures (an output
 * picture and a caption). Plain text only: what would read as markup is made harmless (plain).
 */

import { translate as t } from './locales.js';
import { nodeValues, shortName, stageMark } from './recipe_flow.js';
import { flowSummary, shortNumber, stageJob, stageTag } from './workflow_summary.js';
import { nodeName, partName } from './node_labels.js';
import { focusEntries } from './recipe_focus.js';

export const BLOCK_TYPES = ['idea', 'flow', 'models', 'params', 'pictures'];
export const LIMITS = {
    blocks: 12, title: 80, idea: 1200, steps: 8, stepTitle: 40, stepText: 200,
    models: 8, why: 300, params: 6, note: 200, pictures: 2, caption: 120,
};
const PICKED = ['steps', 'cfg', 'guidance', 'sampler_name', 'denoise', 'scale_by'];
const VIDEO_WIDGETS = ['length', 'frames', 'num_frames', 'video_frames', 'fps', 'frame_rate'];
const WIDGET_LABEL = {
    steps: 'recipeDetailSteps', cfg: 'recipeDetailCFG', sampler_name: 'recipeDetailSampler', scheduler: 'recipeDetailScheduler',
    denoise: 'recipeDetailDenoise', guidance: 'readingGuidance', scale_by: 'readingScale',
    length: 'readingFrames', frames: 'readingFrames', num_frames: 'readingFrames', video_frames: 'readingFrames',
    fps: 'readingFps', frame_rate: 'readingFps',
};
const MODEL_KINDS = new Set(['model', 'lora', 'control']);

/** `text` as plain text cut to `limit`: no control characters, nothing a page could read as markup or a script. */
export function plain(text, limit, lines = false) {
    let value = String(text ?? '').replace(/\r\n?/g, '\n')
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f‪-‮⁦-⁩]/g, '')
        .replace(/<(?=\/?[A-Za-z!?])/g, '‹')
        .replace(/&(?=#?[A-Za-z0-9]+;)/g, '＆')
        .replace(/(javascript|vbscript)(\s*):/gi, '$1$2：')
        .replace(/\b(on(?:load|error|click|mouse\w*|focus|blur|key\w*|submit|change|input|pointer\w*))(\s*)=/gi, '$1$2＝');
    if (!lines) value = value.replace(/\s*[\n\t]\s*/g, ' ');
    return value.trim().slice(0, limit).trim();
}

/** A value as it is shown: a number short, on / off, a short text. */
export function shownValue(value) {
    if (typeof value === 'number') return shortNumber(value);
    if (typeof value === 'boolean') return t(value ? 'readingOn' : 'readingOff');
    if (value === null || value === undefined) return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
}

const valueOf = (flow, node, widget, names) => {
    const found = flow?.nodes?.get(String(node));
    if (!found) return undefined;
    return nodeValues(found, names).find(item => item.name === widget)?.value;
};

/** The value of `widget` on node `node` in `flow` (as the shown values set it), or undefined when that node or widget is gone. */
export const liveValue = (flow, node, widget, names) => valueOf(flow, node, widget, names);

const stageWith = (flow, id) => flow.stages.find(stage => stage.sampler === id) || flow.stages.find(stage => stage.nodes.has(id)) || null;

/** How a key value is called: its stage's number and a plain name ("① 步数"), else its node's name and widget. */
export function paramLabel(flow, node, widget) {
    const found = flow?.nodes?.get(String(node));
    const stage = found ? stageWith(flow, String(node)) : null;
    const name = WIDGET_LABEL[widget] ? t(WIDGET_LABEL[widget]) : widget;
    if (stage && WIDGET_LABEL[widget]) return flow.stages.length > 1 ? `${stageMark(stage.n)} ${name}` : name;
    return found ? `${nodeName(found)} · ${name}` : name;
}

const plainValue = value => ['number', 'boolean'].includes(typeof value) || (typeof value === 'string' && value.length <= 60 && !/\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i.test(value));

/**
 * The values the editor offers as key values, in the order they run: every short plain value of each
 * stage's nodes (the sampler's first), then the video's frames and frame rate. [{ node, widget, value, label }]
 */
export function paramChoices(flow, names) {
    const seen = new Set();
    const choices = [];
    const offer = (id, only = null) => {
        const node = flow.nodes.get(id);
        if (!node) return;
        for (const { name, value } of nodeValues(node, names)) {
            if (name.startsWith('#') || (only && !only.includes(name)) || !plainValue(value) || seen.has(`${id}|${name}`)) continue;
            seen.add(`${id}|${name}`);
            choices.push({ node: id, widget: name, value, label: paramLabel(flow, id, name) });
        }
    };
    for (const stage of flow.stages) [stage.sampler, ...[...stage.nodes].filter(id => id !== stage.sampler)].forEach(id => offer(id));
    for (const id of flow.nodes.keys()) offer(id, VIDEO_WIDGETS);
    return choices;
}

/** The models the editor offers: each model file, LoRA and control the stages are fed, then any other the workflow names. [{ node, value, kind }] */
export function modelChoices(flow, references = []) {
    const choices = flow.parts.filter(part => MODEL_KINDS.has(part.kind) && part.file).map(part => ({ node: part.ids[0], value: part.file, kind: part.kind, strength: part.strength }));
    for (const reference of references) {
        const value = reference?.saved_value;
        if (typeof value === 'string' && value && !choices.some(item => item.value === value)) {
            choices.push({ node: String(reference.node_id ?? ''), value, kind: reference.category || 'model' });
        }
    }
    return choices;
}

/** The workflow's model reference (recipe_identity.js) a models item names: same node and value, else the same value; or null. */
export const referenceFor = (references, item) => (references || []).find(ref => ref?.saved_value === item.value && String(ref.node_id ?? '') === item.node)
    || (references || []).find(ref => ref?.saved_value === item.value) || null;

/** Whether this computer has a model, as ui_recipe_models.loadCurrentPreviews found: available, missing, or unknown (not looked up yet, or no reference). */
export function modelState(reference) {
    const state = reference?.currentAvailability;
    return state === 'available' || state === 'missing' ? state : 'unknown';
}

/**
 * References to ask this computer about for the models items `references` has none for (a model inside a
 * subgraph, one an AI named): node, value and the folder kind its part or loader says. [{ node_id, saved_value, category }]
 */
export function lackingReferences(items, references, flow) {
    return items.filter(item => !referenceFor(references, item)).map((item) => {
        const part = flow.parts.find(entry => entry.file === item.value);
        const type = flow.nodes.get(item.node)?.type || '';
        const category = part?.kind === 'lora' ? 'lora' : part?.kind === 'control' ? 'controlnet' : /checkpoint/i.test(type) ? 'checkpoint' : 'unet';
        return { node_id: item.node, widget_index: 0, saved_value: item.value, category };
    });
}

/** The workflow's stage or part a step is bound to (by node id) in `flow`, or null when it has none or it is gone. */
export function stepTarget(flow, id) {
    if (!id) return null;
    return flow.stages.find(stage => stage.sampler === id) || flow.parts.find(part => part.ids.includes(id)) || null;
}

/** The steps a step may be bound to: each stage, then each finishing node. [{ id, label }] */
export function stepTargets(flow) {
    return [
        ...flow.stages.map(stage => ({ id: stage.sampler, label: `${stageMark(stage.n)} ${stageJob(stage, flow)}` })),
        ...flow.parts.filter(part => part.kind === 'post').map(part => ({ id: part.ids[0], label: partName(part, flow) })),
    ];
}

function draftSteps(flow, nameOf) {
    const running = flow.stages.filter(stage => stage.state === 'run');
    const steps = running.map((stage, at) => {
        const model = stage.model && stage.model !== running[at - 1]?.model ? nameOf(stage.model) : '';
        return {
            title: plain(stageJob(stage, flow), LIMITS.stepTitle),
            text: plain([model, stageTag(stage)].filter(Boolean).join(' · '), LIMITS.stepText),
            stage: stage.sampler,
        };
    });
    const post = flow.parts.filter(part => part.kind === 'post' && part.on);
    if (post.length && steps.length < LIMITS.steps) {
        steps.push({ title: plain(t('readingStepFinish'), LIMITS.stepTitle), text: plain(post.map(part => partName(part, flow)).join(t('workflowSumAnd')), LIMITS.stepText), stage: post[0].ids[0] });
    }
    return steps.slice(0, LIMITS.steps);
}

function draftParams(recipe, flow, names) {
    const items = focusEntries(recipe?.params, recipe?.workflow)
        .filter(entry => valueOf(flow, entry.node, entry.widget, names) !== undefined)
        .map(entry => ({ node: entry.node, widget: entry.widget, note: plain(entry.note, LIMITS.note) }));
    const add = (node, widget) => {
        if (items.length >= LIMITS.params || items.some(item => item.node === node && item.widget === widget)) return;
        if (plainValue(valueOf(flow, node, widget, names))) items.push({ node, widget, note: '' });
    };
    const running = flow.stages.filter(stage => stage.state === 'run');
    running.forEach((stage, at) => {
        const ids = [stage.sampler, ...[...stage.nodes].filter(id => id !== stage.sampler)];
        // the first stage says how it draws; a later one what it changes (a redraw, an enlargement, its steps)
        const wanted = at ? ['denoise', 'scale_by', 'steps'] : PICKED;
        for (const widget of wanted) {
            const id = ids.find(key => {
                const value = valueOf(flow, key, widget, names);
                return value !== undefined && !(widget === 'denoise' && value >= 1);
            });
            if (id) add(id, widget);
        }
    });
    for (const id of flow.nodes.keys()) VIDEO_WIDGETS.forEach(widget => add(id, widget));
    return items.slice(0, LIMITS.params);
}

function draftPictures(recipe, images = []) {
    const pictures = [];
    const add = (image) => {
        if (!image?.filename || pictures.length >= LIMITS.pictures) return;
        if (image.type && image.type !== 'output') return;
        if (pictures.some(item => item.filename === image.filename && item.subfolder === (image.subfolder || ''))) return;
        pictures.push({ filename: image.filename, subfolder: image.subfolder || '', caption: '' });
    };
    add(recipe?.source_image);
    if (!pictures.length) add(images[0]);
    return pictures;
}

/**
 * The draft for `recipe` from `flow` (readFlow of its own workflow): its idea (its name, its notes or what
 * the flow does), its steps bound to the stages, the models the stages are fed, its key values (the
 * marked focus values first) and a picture it made. `nameOf(file)` names models; `images`: its pictures.
 */
export function draftReadingView({ recipe, flow, references = [], images = [], nameOf = shortName, names } = {}) {
    const blocks = [];
    const text = plain(recipe?.notes || flowSummary(flow, nameOf), LIMITS.idea, true);
    const title = plain(recipe?.name, LIMITS.title);
    if (title || text) blocks.push({ type: 'idea', title, text });
    const steps = draftSteps(flow, nameOf);
    if (steps.length) blocks.push({ type: 'flow', title: '', steps });
    const models = modelChoices(flow, flow.stages.length ? [] : references).slice(0, LIMITS.models).map(item => ({ node: item.node, value: item.value, why: '' }));
    if (models.length) blocks.push({ type: 'models', title: '', items: models });
    const params = draftParams(recipe, flow, names);
    if (params.length) blocks.push({ type: 'params', title: '', items: params });
    const pictures = draftPictures(recipe, images);
    if (pictures.length) blocks.push({ type: 'pictures', title: '', items: pictures });
    return { version: 1, blocks };
}

/** An empty block of `type`, as the editor adds one. */
export function emptyBlock(type) {
    if (type === 'idea') return { type, title: '', text: '' };
    if (type === 'flow') return { type, title: '', steps: [{ title: '', text: '', stage: '' }] };
    return { type, title: '', items: [] };
}

/**
 * `view` tidied for saving: text plain and within its limits, empty steps and items dropped, then
 * empty blocks; a block list over the limit cut. null when nothing is left (the reading view goes).
 */
export function tidyReadingView(view) {
    const blocks = [];
    for (const block of view?.blocks || []) {
        if (!BLOCK_TYPES.includes(block?.type)) continue;
        const title = plain(block.title, LIMITS.title);
        if (block.type === 'idea') {
            const text = plain(block.text, LIMITS.idea, true);
            if (title || text) blocks.push({ type: 'idea', title, text });
            continue;
        }
        if (block.type === 'flow') {
            const steps = (block.steps || []).map(step => ({ title: plain(step?.title, LIMITS.stepTitle), text: plain(step?.text, LIMITS.stepText), stage: typeof step?.stage === 'string' ? step.stage : '' }))
                .filter(step => step.title).slice(0, LIMITS.steps);
            if (steps.length) blocks.push({ type: 'flow', title, steps });
            continue;
        }
        const tidy = {
            models: item => (item?.value ? { node: String(item.node ?? ''), value: String(item.value).slice(0, 500), why: plain(item.why, LIMITS.why, true) } : null),
            params: item => (item?.node && item?.widget ? { node: String(item.node), widget: String(item.widget), note: plain(item.note, LIMITS.note) } : null),
            pictures: item => (item?.filename ? { filename: item.filename, subfolder: item.subfolder || '', caption: plain(item.caption, LIMITS.caption) } : null),
        }[block.type];
        const items = (block.items || []).map(tidy).filter(Boolean).slice(0, LIMITS[block.type]);
        if (items.length) blocks.push({ type: block.type, title, items });
    }
    return blocks.length ? { version: 1, blocks: blocks.slice(0, LIMITS.blocks) } : null;
}

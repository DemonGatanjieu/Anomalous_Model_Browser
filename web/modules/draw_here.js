/**
 * Drawing from Home's box (ui_home_draw.js) and from an opened card (ui_cast_draw.js): the user's words, and a draft or a
 * pose when they put one in, or the LoRAs of the cards, become a picture on a model or a workflow of theirs, with no AI app and no canvas to know. A model draws with AMB's one-pass example for its
 * family (api/draw_here.py); a saved workflow and the canvas in front draw as they are. Each run is made on a graph of its own
 * (detached_graph.js), so the open canvas and its seeds stay; the picture carries the whole workflow as any other does.
 * Words the model cannot read go to English first, and the box shows what was sent. What draws is remembered in this
 * browser; the words, the run and its pictures last as long as the page. One run at a time. No DOM.
 */

import { app } from '../../../scripts/app.js';
import { readStarters } from './ai_start_scenes.js';
import { readDetached } from './detached_graph.js';
import { json, jsonOrNull } from './http_json.js';
import { outcomeOf, refusal } from './job_sheet_plan.js';
import { mainModelLoaders } from './graph_splice.js';
import { insertLoras } from './lora_insert.js';
import { loraNodeKind, nativeLora } from './lora_nodes.js';
import { translate as t } from './locales.js';
import { kindWords } from './locales_control.js';
import { fillPlan } from './mcp_fill.js';
import { offered } from './media_veils.js';
import { indexedModel, modelIndex, nameForValue } from './model_names.js';
import { followRun, picturesOf, queueGraph, recordOf, takeBack } from './off_canvas_runs.js';
import { pageWatchers } from './page_watchers.js';
import { controlOnto, draftOnto, kindOf, problemText } from './pose_library.js';
import { joinWords } from './prompt_composition.js';
import { languageProblem } from './prompt_language.js';
import { nodeLoras } from './recipe_loras.js';
import { withoutSaves } from './recipe_parser.js';
import { applySeeds } from './snapshot_plan.js';
import { needsEnglish, translatePromptText } from './translation_service.js';

const KEY = 'anomalous_draw_with';
const KEEP = 12; // pictures of this visit kept in sight

/** What the box holds: `words`; `draft`: what of the control library to follow or null, a draft ({id, title, aspect}), or a pose or depth map with `use`, how it is rendered, and `pose`, how it is drawn; `way`: what draws, {kind: 'model', value} | {kind: 'recipe', file, name} | {kind: 'canvas'}. */
export const drawBox = { words: '', draft: null, way: readWay() };
/** The run going or last ended: {state: 'sending' | 'waiting' | 'drawing' | 'done' | 'failed' | 'stopped', share, sent, why, untranslated, lack, pictures};
 * `lack`: the base family with no control model for the pose or depth map asked for; `pictures`: what it drew. */
let run = null;
const pictures = []; // of this visit, the newest first: {filename, subfolder, folder}
let last = null; // what the last run was asked, for another one
const watchers = pageWatchers();

function readWay() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export const drawRun = () => run;
export const drawnPictures = () => pictures;
export const drawing = () => ['sending', 'waiting', 'drawing'].includes(run?.state);

/** `draw()` at every change of the run while `node` is on the page. */
export function watchDrawing(node, draw) {
    watchers.add(node, draw);
}

function tell(change) {
    if (change) Object.assign(run, change);
    for (const draw of watchers.live()) draw();
}

export function drawWith(way) {
    drawBox.way = way;
    try { localStorage.setItem(KEY, JSON.stringify(way)); } catch { /* this visit only */ }
    tell();
}

const canvas = () => app.rootGraph || app.graph;

/** Whether `graph` has one box for the words of a picture. */
function takesWords(graph) {
    try {
        return fillPlan(graph, { prompt: '' }).plans.length > 0;
    } catch {
        return false;
    }
}

/** What there is to draw with: {models: [{value, base, name, model}], workflows: [{file, name}], canvas, any}; `model`: AMB's entry
 * of it (one set to 「不显示」 is left out), `any`: how many main models ComfyUI lists, drawable here or not. */
export async function readWays() {
    const [listed, starters, index] = await Promise.all([jsonOrNull('/anomalous/draw_here'), readStarters(), modelIndex().catch(() => null)]);
    const models = (listed?.models || []).map(item => ({ ...item, model: indexedModel(index, item.value),
        name: nameForValue(index, item.value) || item.value.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') }));
    return { models: models.filter(item => !item.model || offered(item.model)),
        workflows: starters?.workflows || [], any: starters?.models || 0, canvas: takesWords(canvas()) };
}

/** What draws now: `way`, the one chosen while it is still there, else the first model, the canvas in front, the newest workflow; null: nothing can. */
export function wayNow(ways, way = drawBox.way) {
    const model = way?.kind === 'model' && ways.models.find(item => item.value === way.value);
    if (model) return { ...way, model };
    const saved = way?.kind === 'recipe' && ways.workflows.find(item => item.file === way.file);
    if (saved) return { ...way, name: saved.name };
    if (way?.kind === 'canvas' && ways.canvas) return way;
    const [first] = ways.models;
    if (first) return { kind: 'model', value: first.value, model: first };
    if (ways.canvas) return { kind: 'canvas' };
    const [card] = ways.workflows;
    return card ? { kind: 'recipe', file: card.file, name: card.name } : null;
}

/** What draws the LoRAs and words of base family `family` when no main model comes with them: what draws now when it is of it, else the first model,
 * else the newest workflow that is, else what draws now all the same. `familyOf(way)`: the base family `way` draws with, '' when unknown. */
export function wayFor(ways, family, familyOf) {
    const now = wayNow(ways);
    if (!family || familyOf(now) === family) return now;
    return [...ways.models.map(model => ({ kind: 'model', value: model.value, model })), ...ways.workflows.map(({ file, name }) => ({ kind: 'recipe', file, name }))]
        .find(way => familyOf(way) === family) || now;
}

const pathKey = path => String(path || '').replace(/\\/g, '/').toLowerCase();

/** What draws on the main model at `path`: AMB's example when one suits it, else the newest of the user's workflows with that model
 * (`recipes`: Map(file → saved workflow), as ui_workflow_pick.js reads them); null: nothing yet. */
export function wayOn(ways, path, recipes) {
    const model = ways.models.find(item => pathKey(item.value) === pathKey(path));
    if (model) return { kind: 'model', value: model.value, model };
    const card = ways.workflows.find(({ file }) => {
        const { params, workflow_scope: scope } = recipes.get(file)?.data || {};
        return scope !== 'partial' && pathKey(params?.baseModel) === pathKey(path);
    });
    return card ? { kind: 'recipe', file: card.file, name: card.name } : null;
}

async function workflowOf(way) {
    const made = way.kind === 'model' ? (await json('/anomalous/draw_here?' + new URLSearchParams({ model: way.value }))).workflow
        : way.kind === 'recipe' ? (await json('/anomalous/recipe_full?' + new URLSearchParams({ filename: way.file }))).data?.workflow
            : canvas().serialize();
    if (!made) throw new Error(t('drawNoWorkflow'));
    return withoutSaves(made);
}

/** `text` as it goes to the model: in English when it reads nothing else. */
async function wordsFor(graph, text, way) {
    if (!needsEnglish(text) || !(way.kind === 'model' || await languageProblem(graph, [text]))) return text;
    const answer = await translatePromptText(text, { targetLang: 'en' });
    if (!answer.ok || !answer.translated) throw Object.assign(new Error(t('drawNotTranslated')), { untranslated: true });
    return answer.translated;
}

function fill(graph, words) {
    for (const { plan } of fillPlan(graph, words).plans) for (const [widget, value] of plan) widget.value = value;
}

/** Puts `loras` ([{path, strength, clip}]) behind the model that draws; one the workflow has already stays as it is there. */
function addLoras(graph, loras) {
    const has = new Set(graph._nodes.flatMap(node => nodeLoras(node, node.type || '')).map(lora => pathKey(lora.name)));
    const fresh = loras.filter(lora => !has.has(pathKey(lora.path)));
    if (!fresh.length) return;
    const [anchorNode] = mainModelLoaders(graph);
    if (!anchorNode) throw new Error(t('drawNoLoraPlace'));
    insertLoras({ graph, anchorNode, direction: 'after', kind: loraNodeKind('core'), loras: fresh, textEncoder: true,
        setPath: (node, path) => { node.widgets.find(widget => widget.name === 'lora_name').value = nativeLora(path); } });
}

/** Wires `draft` in: a draft where the picture begins, a pose or a depth map as its control. A model's own example takes a pose's
 * shape; a workflow of the user's keeps its size. */
async function followed(graph, draft, way) {
    const kind = kindOf(draft.id), say = kindWords(() => kind);
    try {
        if (kind === 'draft') await draftOnto(graph, draft.id);
        else await controlOnto(graph, draft.use, way.kind === 'model');
    } catch (error) {
        const lack = error.reason === 'missing_model' ? error.family : '';
        throw Object.assign(new Error(error.status === 404 ? say('drawDraftGone') : lack ? say('drawNoControl', { family: lack })
            : kind !== 'draft' && error.status ? problemText(error, say) : say('drawDraftNoPlace')), { lack });
    }
}

/** Puts the run asked for in ComfyUI's queue: {id, sent}; `sent`: what was put in English, as the model got it. */
async function send({ words, negative, loras, draft, way, asWritten }) {
    return readDetached(await workflowOf(way), async (graph) => {
        const texts = [].concat(words);
        const said = asWritten ? texts : await Promise.all(texts.map(text => wordsFor(graph, text, way)));
        const sent = joinWords(said.filter((text, at) => text !== texts[at]));
        if (!takesWords(graph)) throw new Error(t('drawNoPromptBox'));
        fill(graph, { prompt: joinWords(said) });
        if (negative) try { fill(graph, { negative }); } catch { /* a model without one: its workflow has no box for it */ }
        addLoras(graph, loras);
        if (draft) await followed(graph, draft, way);
        applySeeds(graph);
        return { id: await queueGraph(graph), sent };
    });
}

/** Draws `words` (a text, or several that go in one after another) with `way`, with a `negative`, `loras` and after `draft` when there are any;
 * `asWritten`: not translated. What stops it is told in the run. */
export async function draw({ words, negative = '', loras = [], draft = null, way, asWritten = false }) {
    if (drawing()) return;
    last = { words, negative, loras, draft, way, asWritten };
    const mine = run = { state: 'sending', share: null, sent: '', why: '' };
    tell();
    try {
        const { id, sent } = await send(last);
        if (mine.state === 'stopped') return void takeBack(id);
        Object.assign(mine, { id, state: 'waiting', sent });
        follow(mine);
    } catch (error) {
        if (mine.state === 'stopped') return;
        Object.assign(mine, { state: 'failed', why: refusal(error), untranslated: Boolean(error.untranslated), lack: error.lack || '' });
    }
    tell();
}

/** The same again, from other noise. */
export const drawAgain = () => last && draw(last);
/** The same as it is written, when it could not be put in English. */
export const drawAsWritten = () => last && draw({ ...last, asWritten: true });

function follow(mine) {
    followRun(mine.id, {
        drawing: share => drawing() && run === mine && tell({ state: 'drawing', ...(share === null ? {} : { share }) }),
        ended: () => void ended(mine),
    });
}

async function ended(mine) {
    const record = await recordOf(mine.id);
    if (run !== mine || !drawing()) return; // stopped, or told already
    const { outcome, why } = outcomeOf(record);
    mine.pictures = outcome === 'ok' ? picturesOf(record) : [];
    pictures.unshift(...mine.pictures);
    pictures.length = Math.min(pictures.length, KEEP);
    tell({ state: { ok: 'done', error: 'failed' }[outcome] || 'stopped', why });
}

/** Stops the run going; one still being made ready is taken back as soon as it is in the queue (draw). */
export function stopDrawing() {
    if (!drawing()) return;
    const { id } = run;
    tell({ state: 'stopped' });
    if (id) void takeBack(id);
}

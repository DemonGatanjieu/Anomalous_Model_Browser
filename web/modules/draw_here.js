/**
 * Drawing from Home's box (ui_home_draw.js): the user's words, and a draft when they put one in, become a picture on a
 * model or a workflow of theirs, with no AI app and no canvas to know. A model draws with AMB's one-pass example for its
 * family (api/draw_here.py); a saved workflow and the canvas in front draw as they are. Each run is made on a graph of its own
 * (detached_graph.js), so the open canvas and its seeds stay; the picture carries the whole workflow as any other does.
 * Words the model cannot read go to English first, and the box shows what was sent. What draws is remembered in this
 * browser; the words, the run and its pictures last as long as the page. One run at a time. No DOM.
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { readStarters } from './ai_start_scenes.js';
import { readDetached } from './detached_graph.js';
import { json, jsonOrNull } from './http_json.js';
import { outcomeOf, refusal } from './job_sheet_plan.js';
import { translate as t } from './locales.js';
import { fillPlan } from './mcp_fill.js';
import { offered } from './media_veils.js';
import { indexedModel, modelIndex, nameForValue } from './model_names.js';
import { draftOnto } from './pose_library.js';
import { whenEnded } from './preset_runs.js';
import { languageProblem } from './prompt_language.js';
import { applySeeds, compiled } from './snapshot_plan.js';
import { needsEnglish, translatePromptText } from './translation_service.js';

const KEY = 'anomalous_draw_with';
const KEEP = 12; // pictures of this visit kept in sight
const PICTURE = /\.(png|jpe?g|webp|gif|avif)$/i;

/** What the box holds: `words`; `draft`: the control library's draft to follow ({id, title, aspect}) or null; `way`: what draws, {kind: 'model', value} | {kind: 'recipe', file, name} | {kind: 'canvas'}. */
export const drawBox = { words: '', draft: null, way: readWay() };
/** The run going or last ended: {state: 'sending' | 'waiting' | 'drawing' | 'done' | 'failed' | 'stopped', share, sent, why, untranslated}. */
let run = null;
const pictures = []; // of this visit, the newest first: {filename, subfolder, folder}
let last = null; // what the last run was asked, for another one
const watchers = new Map(); // node -> its drawing

function readWay() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export const drawRun = () => run;
export const drawnPictures = () => pictures;
export const drawing = () => ['sending', 'waiting', 'drawing'].includes(run?.state);

/** `draw()` at every change of the run while `node` is on the page. */
export function watchDrawing(node, draw) {
    watchers.set(node, draw);
}

function tell(change) {
    if (change) Object.assign(run, change);
    for (const [node, draw] of [...watchers]) {
        if (node.isConnected) draw();
        else watchers.delete(node);
    }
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

/** What draws now: the one chosen while it is still there, else the first model, the canvas in front, the newest workflow; null: nothing can. */
export function wayNow(ways) {
    const way = drawBox.way;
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

async function workflowOf(way) {
    const made = way.kind === 'model' ? (await json('/anomalous/draw_here?' + new URLSearchParams({ model: way.value }))).workflow
        : way.kind === 'recipe' ? (await json('/anomalous/recipe_full?' + new URLSearchParams({ filename: way.file }))).data?.workflow
            : canvas().serialize();
    if (!made) throw new Error(t('drawNoWorkflow'));
    const { anomalous_saved: _saved, anomalous_saves: _saves, ...extra } = made.extra || {}; // marks of the card or canvas it comes from
    return { ...made, extra };
}

/** `words` as they go to the model: in English when it reads nothing else. */
async function wordsFor(graph, words, way) {
    if (!needsEnglish(words) || !(way.kind === 'model' || await languageProblem(graph, [words]))) return words;
    const answer = await translatePromptText(words, { targetLang: 'en' });
    if (!answer.ok || !answer.translated) throw Object.assign(new Error(t('drawNotTranslated')), { untranslated: true });
    return answer.translated;
}

function fill(graph, prompt) {
    let plans;
    try {
        ({ plans } = fillPlan(graph, { prompt }));
    } catch {
        throw new Error(t('drawNoPromptBox'));
    }
    for (const { plan } of plans) for (const [widget, value] of plan) widget.value = value;
}

/** Wires `draft` in where the picture begins. */
async function followed(graph, draft) {
    try {
        await draftOnto(graph, draft.id);
    } catch (error) {
        throw new Error(t(error.status === 404 ? 'drawDraftGone' : 'drawDraftNoPlace'));
    }
}

/** Puts the run asked for in ComfyUI's queue: {id, sent}. */
async function send({ words, draft, way, asWritten }) {
    return readDetached(await workflowOf(way), async (graph) => {
        const sent = asWritten ? words : await wordsFor(graph, words, way);
        fill(graph, sent);
        if (draft) await followed(graph, draft);
        applySeeds(graph);
        const answer = await api.queuePrompt(0, await compiled(app, graph));
        if (!answer?.prompt_id) throw new Error(t('drawRefused'));
        return { id: answer.prompt_id, sent };
    });
}

/** Draws `words` with `way`, after `draft` when there is one; `asWritten`: not translated. What stops it is told in the run. */
export async function draw({ words, draft = null, way, asWritten = false }) {
    if (drawing()) return;
    last = { words, draft, way, asWritten };
    const mine = run = { state: 'sending', share: null, sent: '', why: '' };
    tell();
    try {
        const { id, sent } = await send(last);
        if (mine.state === 'stopped') return void takeBack(id);
        Object.assign(mine, { id, state: 'waiting', sent: sent === words ? '' : sent });
        follow(mine);
    } catch (error) {
        if (mine.state === 'stopped') return;
        Object.assign(mine, { state: 'failed', why: refusal(error), untranslated: Boolean(error.untranslated) });
    }
    tell();
}

/** The same again, from other noise. */
export const drawAgain = () => last && draw(last);
/** The same as it is written, when it could not be put in English. */
export const drawAsWritten = () => last && draw({ ...last, asWritten: true });

function follow(mine) {
    const goes = ({ type, detail }) => {
        if (detail?.prompt_id !== mine.id || !drawing()) return;
        tell({ state: 'drawing', ...(type === 'progress' && detail.max ? { share: detail.value / detail.max } : {}) });
    };
    const heard = ['execution_start', 'progress'];
    heard.forEach(name => api.addEventListener(name, goes));
    whenEnded([mine.id], () => {
        heard.forEach(name => api.removeEventListener(name, goes));
        void ended(mine);
    });
    // One that had nothing left to compute may be over before anything listened.
    void recordOf(mine.id, 1).then(record => record && ended(mine));
}

/** ComfyUI's record of run `id`: it is written a moment after the run says it has ended. */
async function recordOf(id, looks = 20) {
    for (let look = 0; look < looks; look += 1) {
        const record = (await jsonOrNull(`/history/${encodeURIComponent(id)}`))?.[id];
        if (record) return record;
        if (look < looks - 1) await new Promise(resolve => setTimeout(resolve, 250));
    }
    return null;
}

/** The pictures a run kept, those of its last node first; one it only showed when it kept none. */
export function picturesOf(record) {
    const made = Object.values(record?.outputs || {}).reverse().flatMap(output => output.images || []).filter(image => PICTURE.test(image?.filename || ''));
    const kept = made.filter(image => image.type === 'output');
    return (kept.length ? kept : made).map(({ filename, subfolder = '', type }) => ({ filename, subfolder, folder: type }));
}

async function ended(mine) {
    const record = await recordOf(mine.id);
    if (run !== mine || !drawing()) return; // stopped, or told already
    const { outcome, why } = outcomeOf(record);
    if (outcome === 'ok') pictures.unshift(...picturesOf(record));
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

/** Run `id` out of the queue, or interrupted when it is the one drawing. */
async function takeBack(id) {
    const say = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
    await say('/queue', { delete: [id] });
    const queue = await jsonOrNull('/queue');
    if (queue?.queue_running?.some(item => item?.[1] === id)) await say('/interrupt', { prompt_id: id });
}

// node tests/home_draw.mjs — Home's box (ui_home_draw.js, draw_here.js) with the real modules and texts, over a stand-in
// graph and queue: a sentence becomes a run on a graph of its own, in English when the model reads nothing else, with the
// model or workflow chosen; its progress, its picture and what can be done with it; a run that fails, is stopped or is
// over before anything listens; what draws is remembered; with no model it offers to bring one in.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

// A graph of the few node kinds a run needs: a prompt pair and a sampler, from the workflow's own {type, values}.
const multiline = ['STRING', { multiline: true }];
const node = ({ id, type, values }) => {
    const made = { id, type, title: type, mode: 0, inputs: [], outputs: [], widgets: Object.entries(values).map(([name, value]) => ({ name, value, options: { min: 6, max: 999 }, linkedWidgets: name === 'seed' ? [{ name: 'control_after_generate' }] : [] })) };
    Object.defineProperty(made, 'constructor', { value: { nodeData: { input: { required: type === 'PromptPair' ? { positive: multiline, negative: multiline } : {} } } } });
    return made;
};
let cleared = 0;
class LGraph {
    configure(data) { this.id = data.id; this._nodes = data.nodes.map(node); this.extra = data.extra; }
    clear() { cleared += 1; }
}
const workflow = (tag, more = {}) => ({ id: tag, extra: {}, nodes: [{ id: 1, type: 'PromptPair', values: { positive: tag, negative: 'bad' } }, { id: 2, type: 'KSampler', values: { seed: 5 } }], ...more });

let models = [{ value: 'xl.safetensors', base: 'Illustrious', family: 'SDXL' }, { value: 'sub\\anima.safetensors', base: 'Anima', family: 'anima' }];
let saved = [{ file: 'cat.json', name: '画猫的' }];
let history = {};
let queue = { queue_running: [], queue_pending: [] };
let translation = { translated: 'a girl in red' };
let refuse = null;
let hold = null; // while set, ComfyUI is slow to take a run
const server = recordingFetch((call) => {
    const url = new URL(call.url, 'http://here');
    if (url.pathname === '/anomalous/draw_here') return url.searchParams.has('model') ? { name: 'x', workflow: workflow(url.searchParams.get('model')) } : { models };
    if (url.pathname === '/anomalous/ai_starters') return { models: 3, workflows: saved, app: null };
    if (url.pathname === '/anomalous/ai_tasks') return { task: { id: 't1', title: 'x' } };
    if (url.pathname === '/anomalous/recipe_full') return { data: { workflow: workflow('saved', { extra: { anomalous_saved: 'cat.json', kept: 1 } }) } };
    if (url.pathname === '/anomalous/translate') return translation;
    if (url.pathname === '/anomalous/prompt_language') return {};
    if (url.pathname === '/queue') return queue;
    if (url.pathname.startsWith('/history/')) { const id = url.pathname.split('/')[2]; return history[id] ? { [id]: history[id] } : {}; }
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = globalThis.Element = document.createElement('div').constructor;
globalThis.LiteGraph = { LGraph };
globalThis.setTimeout = (real => (run, ms = 0, ...rest) => real(run, ms === 250 ? 0 : ms, ...rest))(globalThis.setTimeout);
const heard = {};
const queued = [];
const open = { ...new LGraph(), id: 'open', _nodes: [], serialize: () => workflow('open') };
const comfy = { graph: open, rootGraph: null, fetchApi: server.fetch,
    graphToPrompt: async graph => ({ workflow: { id: graph.id }, output: structuredClone(graph._nodes.map(item => ({ type: item.type, ...Object.fromEntries(item.widgets.map(one => [one.name, one.value])) }))), extra: graph.extra }),
    queuePrompt: async (_front, made) => { await hold; if (refuse) throw refuse; queued.push(made); return { prompt_id: `run${queued.length}` }; },
    addEventListener: (name, call) => { (heard[name] ||= new Set()).add(call); }, removeEventListener: (name, call) => heard[name]?.delete(call) };
globalThis.__loadOrderStand = new Proxy(comfy, { get: (own, key) => (key in own ? own[key] : key === 'then' ? undefined : () => undefined) });
const settled = async () => { for (let at = 0; at < 8; at += 1) await settle(); };
const tell = async (name, detail) => { [...(heard[name] || [])].forEach(call => call({ type: name, detail })); await settled(); };
const drew = (...images) => ({ status: { status_str: 'success' }, outputs: Object.fromEntries(images.map((image, at) => [at + 7, { images: [image] }])) });
const picture = (filename, type = 'output') => ({ filename, subfolder: 'a', type });

const { translate: t } = await import('../web/modules/locales.js');
const { drawBox, wayFor, wayNow } = await import('../web/modules/draw_here.js');
const { picturesOf } = await import('../web/modules/off_canvas_runs.js');
const { homeDraw } = await import('../web/modules/ui_home_draw.js');

const owner = { goTo() {}, close() {}, show() {} };
const visit = async () => { document.body.replaceChildren(); const box = homeDraw(owner); document.body.append(box); await settled(); return box; };
const of = (box, name) => box.querySelector(`.anomalous-draw-${name}`);
const write = (box, words) => { const field = of(box, 'words'); field.value = words; fire(field, 'input'); };
const press = async (box, name) => { fire(of(box, name), 'click'); await settled(); };

// --- a sentence, in the user's own language --------------------------------------------------------
let box = await visit();
assert.match(of(box, 'way').textContent, /xl/, 'it says what it draws with');
assert.equal(of(box, 'made').hidden, true);
await press(box, 'go');
assert.equal(queued.length, 0, 'nothing written, nothing drawn');
write(box, '红裙女孩');
await press(box, 'go');
assert.equal(queued.length, 1);
assert.equal(queued[0].output[0].positive, 'a girl in red', 'a model that reads English gets English');
assert.equal(queued[0].output[0].negative, 'bad', 'the rest of the workflow as it is');
assert.notEqual(queued[0].output[1].seed, 5, 'a new seed');
assert.equal(cleared, 1, 'the graph made for it is gone');
assert.match(of(box, 'say').textContent, new RegExp(t('drawState_waiting').slice(0, 3)));
assert.equal(of(box, 'go').textContent, t('drawStop'));
await tell('progress', { prompt_id: 'another', value: 1, max: 4 });
assert.match(of(box, 'say').textContent, new RegExp(t('drawState_waiting').slice(0, 3)), "another run's progress is not this one's");
await tell('progress', { prompt_id: 'run1', value: 1, max: 4 });
assert.match(of(box, 'say').textContent, /25%/);

// Leaving Home and coming back finds it still going, and its picture.
box = await visit();
assert.equal(of(box, 'words').value, '红裙女孩');
assert.match(of(box, 'say').textContent, /25%/);
history.run1 = drew(picture('first.png', 'temp'), picture('small.png'), picture('final.png'));
await tell('execution_success', { prompt_id: 'run1' });
assert.equal(of(box, 'go').textContent, t('drawGo'));
assert.equal(of(box, 'say').hidden, true);
assert.match(box.querySelector('.anomalous-draw-picture img').src, /final\.png/, 'the last node\'s picture is the one shown');
assert.equal(box.querySelectorAll('.anomalous-draw-other').length, 2, 'a kept picture leaves out the ones only shown');
assert.match(of(box, 'sent').textContent, /a girl in red/);
fire(box.querySelectorAll('.anomalous-draw-other')[1], 'click');
assert.match(box.querySelector('.anomalous-draw-picture img').src, /small\.png/);

// --- once more, over before anything listened ------------------------------------------------------
history.run2 = drew(picture('second.png'));
fire(buttonNamed(box, t('drawAgain')), 'click');
await settled();
assert.equal(queued[1].output[0].positive, 'a girl in red');
assert.match(box.querySelector('.anomalous-draw-picture img').src, /second\.png/);
assert.equal(Object.values(heard).reduce((sum, calls) => sum + calls.size, 0) > 0, true);
await tell('execution_success', { prompt_id: 'run2' });
assert.equal(box.querySelectorAll('.anomalous-draw-other').length, 3, 'not put in twice');
assert.equal(Object.values(heard).reduce((sum, calls) => sum + calls.size, 0), 0, 'nothing listens once no run is going');

// --- it cannot be put in English; a refusal; an error; stopped --------------------------------------
translation = { ok: false, error: 'offline' };
write(box, '蓝色的猫');
await press(box, 'go');
assert.equal(queued.length, 2);
assert.match(of(box, 'say').textContent, new RegExp(t('drawNotTranslated').slice(0, 6)));
fire(buttonNamed(box, t('drawAsWritten')), 'click');
await settled();
assert.equal(queued[2].output[0].positive, '蓝色的猫');
history.run3 = { status: { status_str: 'error', messages: [['execution_error', { node_type: 'KSampler', exception_message: 'Allocation on device: out of memory' }]] }, outputs: {} };
await tell('execution_error', { prompt_id: 'run3' });
assert.equal(of(box, 'say').textContent, t('drawFailed', { why: t('drawNoMemory') }));
refuse = Object.assign(new Error('no'), { response: { node_errors: { 4: { class_type: 'CheckpointLoaderSimple', errors: [{ message: 'Value not in list', details: 'ckpt_name' }] } } } });
write(box, 'a cat');
await press(box, 'go');
assert.equal(of(box, 'say').textContent, t('drawFailed', { why: t('drawMissingModel') }));
refuse = null;
await press(box, 'go');
queue = { queue_running: [[0, 'run4']], queue_pending: [] };
await press(box, 'go'); // it says Stop now
assert.deepEqual(server.writes('/queue').map(call => JSON.parse(call.body)), [{ delete: ['run4'] }]);
assert.deepEqual(server.writes('/interrupt').map(call => JSON.parse(call.body)), [{ prompt_id: 'run4' }]);
history.run4 = drew(picture('half.png'));
await tell('execution_interrupted', { prompt_id: 'run4' });
assert.equal(of(box, 'say').textContent, t('drawState_stopped'));
assert.equal(box.querySelectorAll('.anomalous-draw-other').length, 3);

// --- what draws ------------------------------------------------------------------------------------
fire(of(box, 'way'), 'click');
const menu = () => document.querySelector('.anomalous-action-menu');
assert.deepEqual(menu().querySelectorAll('strong').map(item => item.textContent), [t('drawPickModel'), t('drawPickWorkflow')], 'a canvas with no place for words is not offered');
fire(of(box, 'way'), 'click');
const ways = { models: [{ value: 'xl.safetensors' }], workflows: saved, canvas: true };
drawBox.way = { kind: 'recipe', file: 'cat.json', name: 'old name' };
assert.deepEqual(wayNow(ways), { kind: 'recipe', file: 'cat.json', name: '画猫的' });
assert.equal(wayNow({ ...ways, workflows: [] }).kind, 'model', 'one that is gone: the first there is');
assert.equal(wayNow({ models: [], workflows: saved, canvas: true }).kind, 'recipe');
assert.equal(wayNow({ models: [], workflows: [], canvas: false }), null);
// For LoRAs of one base family: what draws now when it is of it, else the first that is, else what draws now all the same.
const familyOf = way => ({ model: way?.model?.family, recipe: 'MOSS' }[way?.kind] || '');
const two = { models: [{ value: 'a', family: 'Anima' }, { value: 'x', family: 'SDXL' }], workflows: [], canvas: true };
const at = family => wayFor(two, family, familyOf);
assert.deepEqual([at('SDXL').value, at('Anima').value, at('').value, at('MOSS').value], ['x', 'a', 'a', 'a']);
assert.equal(wayFor({ ...two, workflows: saved }, 'MOSS', familyOf).file, 'cat.json');
box = await visit();
assert.match(of(box, 'way').textContent, /画猫的/);
write(box, 'a white cat');
await press(box, 'go');
const kept = queued.at(-1);
assert.equal(kept.output[0].positive, 'a white cat');
assert.deepEqual(kept.extra, { kept: 1 }, 'its run is not taken for the card itself');
history.run5 = drew();
await tell('execution_success', { prompt_id: 'run5' });

// --- a draft in a workflow with no place for one ----------------------------------------------------
drawBox.draft = { id: 'draft:park', title: { zh: '公园' }, aspect: 'portrait' };
box = await visit();
assert.match(box.querySelector('.anomalous-draw-draft img').src, /draft%3Apark/);
await press(box, 'go');
assert.equal(queued.at(-1), kept, 'nothing is drawn without the draft it was asked to follow');
assert.equal(of(box, 'say').textContent, t('drawFailed', { why: t('drawDraftNoPlace') }));
// A pose of the library goes in as it was changed there, drawn on its figure; the AI is told what it cannot see yet.
const wave = { id: 'wave', title: { zh: '挥手问候' }, aspect: 'portrait', use: { id: 'wave', width: 832, height: 1216, draft: { people: [] } } };
drawBox.draft = wave;
box = await visit();
assert.equal(box.querySelector('.anomalous-draw-draft').getAttribute('aria-label'), `${t('draftPickAsk_pose')}: 挥手问候`);
await press(box, 'go');
assert.equal(queued.at(-1), kept);
assert.equal(of(box, 'say').textContent, t('drawFailed', { why: t('drawDraftNoPlace_pose') }));
await press(box, 'hand');
const told = JSON.parse(server.writes('/anomalous/ai_tasks').at(-1).body);
assert.ok(JSON.stringify(told).includes('（wave）') && JSON.stringify(told).includes(t('drawPoseUnsaved')), JSON.stringify(told));
await press(box, 'draft-out');
assert.equal(drawBox.draft, null);

// Stopped while it is still being made ready: taken back as soon as it is in the queue.
let letGo;
hold = new Promise(resolve => { letGo = resolve; });
await press(box, 'go');
await press(box, 'go');
assert.equal(of(box, 'say').textContent, t('drawState_stopped'));
letGo();
await settled();
hold = null;
assert.deepEqual(JSON.parse(server.writes('/queue').at(-1).body), { delete: [`run${queued.length}`] });
assert.equal(of(box, 'say').textContent, t('drawState_stopped'));

// --- to an AI --------------------------------------------------------------------------------------
await press(box, 'hand');
const task = JSON.parse(server.writes('/anomalous/ai_tasks')[0].body);
assert.equal(task.title, 'a white cat');
assert.ok(server.writes('/anomalous/ai_tasks/').some(call => JSON.parse(call.body).canvas === 'new'), "the user's canvas is left alone");

// --- nothing to draw with --------------------------------------------------------------------------
models = [];
saved = [];
drawBox.way = null;
box = await visit();
assert.equal(of(box, 'way').hidden, true);
assert.equal(of(box, 'go').disabled, true);
assert.match(of(box, 'say').textContent, new RegExp(t('drawNoFit').slice(0, 6)), 'models it has no way for');
assert.equal(of(box, 'hand').disabled, false, 'an AI can still be asked');

assert.deepEqual(picturesOf({ outputs: { 1: { images: [picture('a.png', 'temp')] }, 2: { images: [{ filename: 'a.mp4', type: 'output' }] } } }).map(image => image.filename), ['a.png']);
console.log('home_draw ok');
process.exit(0); // the task page opened above keeps a timer

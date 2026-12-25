// node tests/first_steps.mjs — the getting-started list (first_steps.js, ui_first_steps.js) with the real modules and
// texts, over a server that ticks: what each step offers, one press each; "Let an AI finish it" makes one ordinary task and
// names it to the list; that task alone carries its one line; an AI's step and a finished run read the list again, and
// nothing does once no drawing is left; done, it says so once; put away and brought back.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

const step = (id, done, more = {}) => ({ id, done, ...more });
const fresh = () => ({ shown: true, ended: null, came: false, task: null, steps: [
    step('machine', true, { gpu: 'NVIDIA GeForce RTX 3050', vram_gb: 6 }),
    step('models', false, { total: 4, known: 0, covers: 0, covers_missed: 0 }),
    step('workflow', false, { bases: 1, ready: { id: 'txt2img', title: { zh: '文生图', en: 'Text to image' }, version: 1 } }),
    step('cards', false, { cards: [{ zh: '光', en: 'Light' }] }),
    step('picture', false),
] });
let list = fresh();
const tick = id => { list.steps.find(item => item.id === id).done = true; };
const server = recordingFetch((call) => {
    if (call.url === '/anomalous/first_steps') {
        const asked = call.body ? JSON.parse(call.body) : null;
        if (asked?.do === 'cards') tick('cards');
        if (asked?.do === 'opened') tick('workflow');
        if (asked?.do === 'task') list.task = { id: asked.value, taken: false };
        if (asked?.do === 'hide') list = { ...list, shown: false, steps: [] };
        if (asked?.do === 'show') list = fresh();
        return structuredClone(list);
    }
    if (call.url === '/anomalous/ai_tasks') return { task: { id: 't1', title: JSON.parse(call.body).title } };
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
globalThis.setTimeout = (real => (run, ms = 0, ...rest) => real(run, ms === 600 ? 0 : ms, ...rest))(globalThis.setTimeout);
const heard = {};
const ran = [];
const comfy = { graph: { _nodes: [] }, rootGraph: null, fetchApi: server.fetch,
    extensionManager: { command: { execute: id => ran.push(id) }, workflow: { activeWorkflow: null } },
    addEventListener: (name, call) => { (heard[name] ||= new Set()).add(call); }, removeEventListener: (name, call) => heard[name]?.delete(call) };
globalThis.__loadOrderStand = new Proxy(comfy, { get: (own, key) => (key in own ? own[key] : key === 'then' ? undefined : () => undefined) });
const tell = async (name, detail) => { [...(heard[name] || [])].forEach(call => call({ type: name, detail })); await settle(); await settle(); };

const { translate: t } = await import('../web/modules/locales.js');
const { aiCame, readFirstSteps } = await import('../web/modules/first_steps.js');
const { firstSteps, firstStepsLine, showFirstSteps } = await import('../web/modules/ui_first_steps.js');

const went = [];
const owner = { goTo: page => went.push(page), show: () => went.push('show'), close: () => went.push('close') };
const reads = () => server.calls.filter(call => call.url === '/anomalous/first_steps' && !call.body).length;
const posts = () => server.writes('/anomalous/first_steps').map(call => JSON.parse(call.body));
const box = firstSteps(owner);
document.body.append(box);
const row = id => box.querySelectorAll('.anomalous-first-steps-row').find(item => item.dataset.step === id);
const doing = () => box.querySelectorAll('.is-now').map(item => item.dataset.step).filter(Boolean);
const settled = async () => { for (let at = 0; at < 6; at += 1) await settle(); };

// --- as it stands ----------------------------------------------------------------------------------
assert.equal(box.hidden, true, 'nothing is drawn before the list is read');
await settled();
assert.equal(box.hidden, false);
assert.equal(box.querySelectorAll('.anomalous-first-steps-row').length, 5);
assert.deepEqual(doing(), ['models'], 'one step is the next');
assert.equal(row('models').getAttribute('aria-current'), 'step');
assert.match(row('machine').textContent, /RTX 3050/);
assert.doesNotMatch(row('machine').textContent, /NVIDIA/);
assert.equal(row('machine').querySelectorAll('button').length, 0, 'a step done has nothing to press');
assert.equal(row('picture').querySelectorAll('button').length, 0, 'no picture without a workflow on the canvas');
assert.equal(aiCame(), false);

// --- one press each --------------------------------------------------------------------------------
fire(buttonNamed(row('cards'), t('firstStepsDo_cards')), 'click');
await settled();
assert.deepEqual(posts(), [{ do: 'cards', value: '' }]);
assert.ok(row('cards').classList.contains('is-done') && doing()[0] === 'models', 'done out of order, the next stays the next');
tick('workflow');
await tell('execution_success');
const draw = buttonNamed(row('picture'), t('firstStepsDo_picture'));
fire(draw, 'click');
assert.deepEqual([went.pop(), ran.pop()], ['close', 'Comfy.QueuePrompt'], "AMB's window makes way and the canvas runs");
await tell('execution_error');
assert.ok(document.body.textContent.includes(t('firstStepsFailed')));

// --- an AI does it ---------------------------------------------------------------------------------
fire(buttonNamed(box, t('firstStepsAi')), 'click');
await settled();
assert.equal(server.writes('/anomalous/ai_tasks').filter(call => call.url === '/anomalous/ai_tasks').length, 1, 'one ordinary task');
assert.deepEqual(posts().at(-1), { do: 'task', value: 't1' });
assert.ok(box.textContent.includes(t('firstStepsAiWaits')) && !box.textContent.includes(t('firstStepsAi')), 'not made twice');
const mine = firstStepsLine('t1');
const other = firstStepsLine('t2');
document.body.append(mine, other);
await settled();
assert.equal(mine.hidden, false);
assert.equal(other.hidden, true, 'other tasks know nothing of it');
assert.equal(mine.querySelectorAll('.is-done').length, 3);
assert.ok(mine.textContent.includes(t('firstSteps_models')));
tick('models');
list.task.taken = true;
list.came = true;
const before = reads();
await tell('anomalous.ai_task');
await tell('anomalous.ai_task');
await settled();
assert.ok(row('models').classList.contains('is-done') && box.textContent.includes(t('firstStepsAiWorks')), "the AI's step is ticked where the user looks");
assert.ok(reads() > before && reads() <= before + 2);
assert.equal(aiCame(), true);

// --- done ------------------------------------------------------------------------------------------
list = { ...list, ended: 9, shown: false, steps: [] };
await tell('execution_success');
await settled();
assert.ok(box.textContent.includes(t('firstStepsDone')) && !box.hidden, 'said once to who saw it unfinished');
fire(buttonNamed(box, t('firstStepsOk')), 'click');
assert.equal(box.hidden, true);
const other2 = firstSteps(owner);
document.body.append(other2);
await settled();
assert.equal(other2.hidden, true, 'and nowhere again');

// --- back, and put away ----------------------------------------------------------------------------
await showFirstSteps(owner);
await settled();
assert.equal(went.pop(), 'home');
assert.ok(!box.hidden && doing()[0] === 'models');
fire(box.querySelector('.anomalous-first-steps-hide'), 'click');
await settled();
assert.equal(box.hidden, true);
assert.equal((await readFirstSteps()).shown, false);

// --- nothing is asked for nobody -------------------------------------------------------------------
list = fresh();
await showFirstSteps(owner);
document.body.replaceChildren(); // the co-pilot the task opened in carries its line too
const last = reads();
await tell('execution_success');
await settled();
assert.equal(reads(), last);
assert.deepEqual(nativeCalls, []);
console.log('first_steps: ok');
process.exit(0);

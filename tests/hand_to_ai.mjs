// node tests/hand_to_ai.mjs — "Hand to AI" (ui_ai_handoff.js), with the real co-pilot: a model, a saved workflow, a combo,
// a picture and a node all land in the one box beside the canvas, as a chip and a sentence to change, nothing sent yet;
// the user's own words stay; sent, each is what the new task is about; while an AI is on a task it can go to that one
// instead, as a message; a run that failed is asked about in the box too. No dialog opens.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

let tasks = [];
let came = true; // an AI app took a task before
const server = recordingFetch((call) => {
    if (call.url.startsWith('/anomalous/ai_tasks?')) return { tasks };
    if (call.url === '/anomalous/ai_tasks') return { task: { id: 'new', title: JSON.parse(call.body).title, steps: [], about: [] }, recent_client: came };
    if (call.url.startsWith('/anomalous/ai_tasks/')) return { task: { id: 'live', title: 'A barn', steps: [], about: [] } };
    if (call.url === '/anomalous/first_steps') return { shown: false, ended: 1, came: true, task: null, steps: [] };
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
const heard = {};
const comfy = { rootGraph: null, graph: { _nodes: [{ id: 1, type: 'KSampler', order: 1 }] }, nodeOutputs: {}, lastNodeErrors: null,
    extensionManager: { workflow: { activeWorkflow: { path: 'workflows/barn.json', filename: 'barn' } } }, fetchApi: server.fetch,
    addEventListener: (type, listener) => { (heard[type] ||= []).push(listener); } };
globalThis.__loadOrderStand = new Proxy(comfy, { get: (own, key) => (key in own ? own[key] : key === 'then' ? undefined : () => undefined) });

const { translate: t } = await import('../web/modules/locales.js');
const hand = await import('../web/modules/ui_ai_handoff.js');
const { watchCopilot } = await import('../web/modules/ui_copilot.js');
const { startDraft, clearStartDraft } = await import('../web/modules/ai_start_draft.js');
let closed = 0;
const owner = { close: () => { closed += 1; }, modal: null, currentShellPage: () => 'models' };
watchCopilot(() => owner);

const box = () => document.querySelector('.anomalous-copilot-home-input');
const chips = () => document.querySelectorAll('.anomalous-copilot-home-chip-name').map(node => node.textContent);
const sent = () => server.writes('/anomalous/ai_tasks').map(call => [call.url, JSON.parse(call.body || '{}')]);
const press = () => fire(box(), 'keydown', { key: 'Enter' });
const until = async (ready) => { for (let at = 0; at < 100 && !ready(); at += 1) await settle(); assert.ok(ready()); };

// --- each lands in the box, nothing sent -------------------------------------------------------------------
const model = { filename: 'barn.safetensors', metadata: { name: 'Barn' } };
await hand.handModelToAi(model, { type: 'loras', path_idx: 0, subfolder: '/farm/' });
assert.equal(box().value, t('aiHandModelWish', { name: 'Barn' }));
assert.deepEqual(chips(), ['Barn']);
assert.ok(closed >= 1, "AMB's window gives the canvas back");
assert.equal(sent().length, 0, 'nothing is sent before the user says so');

let left = 0;
await hand.handImageToAi({ filename: 'a.png', subfolder: 'out' }, () => { left += 1; });
assert.equal(left, 1, 'the inspector is out of the way');
assert.deepEqual([chips(), startDraft.start], [['a.png'], 'picture'], 'what is handed takes the place of the thing before');
assert.equal(box().value, t('aiHandImageWish', { name: 'a.png' }));

box().value = '两只猫';
fire(box(), 'input');
await hand.handComboToAi({ name: 'Night' });
assert.equal(box().value, `两只猫\n${t('aiHandComboWish', { name: 'Night' })}`, "the user's own words stay");
assert.deepEqual(chips(), ['Night', 'a.png'], 'and what they brought');
document.querySelectorAll('.anomalous-copilot-home-chip-remove')[1].click();
assert.deepEqual(chips(), ['Night'], 'each chip can go');

// --- sent, it is what the task is about --------------------------------------------------------------------
press();
await until(() => sent().length >= 2);
assert.deepEqual(sent()[0][1].about, [{ type: 'combo', name: 'Night', label: 'Night' }]);
assert.ok(sent().some(([, body]) => body.canvas === 'new'), 'on a tab of its own');
await until(() => !startDraft.text && !startDraft.things.length);

// --- a node, and a node that shows a picture ----------------------------------------------------------------
server.calls.length = 0;
await hand.handCanvasToAi({ id: 1, type: 'KSampler', title: 'KSampler' });
assert.deepEqual([box().value, chips()], [t('aiNodeWish_explain'), ['#1 KSampler']]);
press();
await until(() => sent().length >= 1);
assert.equal(sent()[0][1].title, `${t('aiNodeWish_explain')}${t('aiCanvasOfNode', { node: '#1 KSampler' })}`);
assert.equal(sent()[0][1].about[0].type, 'canvas', 'about the canvas it is on');
await until(() => !startDraft.text);
await hand.handCanvasToAi({ id: 9, type: 'SaveImage', images: [{ filename: 'b.png', subfolder: '', type: 'output' }] });
assert.deepEqual([startDraft.start, chips()], ['picture', ['b.png']]);
clearStartDraft();

// --- while an AI is on a task ------------------------------------------------------------------------------
tasks = [{ id: 'live', title: 'A barn', client: 'app', asks: 0, gates: 0, steps: 1, images: 0, started: 1, updated: 2, ended: null }];
server.calls.length = 0;
await hand.handWorkflowToAi('Farm / night');
await until(() => buttonNamed(document.body, t('copilotLiveGive')));
fire(buttonNamed(document.body, t('copilotLiveGive')), 'click');
await until(() => sent().length >= 1);
assert.deepEqual(sent(), [['/anomalous/ai_tasks/live/message',
    { text: t('aiHandWorkflowWish', { name: 'Farm / night' }), refs: [{ kind: 'workflows', id: 'Farm', label: 'Farm / night' }] }]], 'one message, no new task');
await until(() => !startDraft.things.length);

// --- where a new task opens -------------------------------------------------------------------------------
let desk = 0;
window.documentPictureInPicture = { requestWindow: async () => { desk += 1; throw Error('no window here'); } };
await hand.startTask(owner, { title: 'List' });
assert.equal(desk, 1, "an AI came before: the desktop window, the user's next stop is its app");
came = false;
await hand.startTask(owner, { title: 'List' });
assert.equal(desk, 1, 'none ever came: beside the canvas, where connecting one is explained');
await until(() => document.querySelector('.anomalous-copilot-guide')?.hidden === false); // the getting-started line's place, after the start too
came = true;
delete window.documentPictureInPicture;

// --- a run that failed -------------------------------------------------------------------------------------
hand.watchRunErrors();
heard.execution_error.forEach(listener => listener({ detail: { node_id: '1', node_type: 'KSampler', exception_message: 'out of memory' } }));
fire(buttonNamed(document.body, t('aiRunFailedAsk')), 'click');
await until(() => /out of memory/.test(box()?.value || ''));
assert.equal(startDraft.start, 'error');

assert.deepEqual(nativeCalls, []);
assert.equal(document.querySelectorAll('.anomalous-dialog-overlay').length, 0, 'no dialog on the way');
console.log('hand_to_ai: ok');
process.exit(0);

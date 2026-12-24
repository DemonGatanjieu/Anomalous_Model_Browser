// node tests/open_ai_app.mjs — "Open Claude / Codex" (ui_ai_app.js), with the real co-pilot, canvas card and connect
// guide: the app's own link carries the line for the AI, whole, and is copied on the same press; the app opened last
// comes up by itself with the next task, after the copy and before the desktop window, until unticked; nothing opens
// for someone whose AI never came, nor before an app was ever chosen. Links are only read here, never followed.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const WINDOWS_LINK_MAX = 2083; // Windows opens no longer link
let came = false; // an AI app took a task before
const tasks = {};
const server = recordingFetch((call) => {
    if (call.url.startsWith('/anomalous/ai_tasks?')) return { tasks: came ? [{ id: 'old', title: 'Old', client: 'Claude Code', steps: 0, started: 1, updated: 1, ended: 2 }] : [] };
    if (call.url === '/anomalous/ai_tasks') {
        const id = `t${Object.keys(tasks).length + 1}`;
        tasks[id] = { id, title: JSON.parse(call.body).title, waiting: true, steps: [], about: [] };
        return { task: tasks[id], recent_client: came };
    }
    if (call.url.startsWith('/anomalous/ai_tasks/')) return { task: tasks[call.url.split('/')[3]] };
    if (call.url === '/anomalous/first_steps') return { shown: false, ended: 1, came: false, task: null, steps: [] };
    return { tools: [], core: [], mine: [] }; // the connect guide's tool lists
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
document.defaultView = globalThis;
globalThis.location = { origin: 'http://127.0.0.1:8188' };
const order = []; // what happened, in order: 'copy', 'link', 'desk'
let clip = '';
navigator.clipboard.writeText = async (text) => { order.push('copy'); clip = text; };
const append = document.body.append.bind(document.body);
document.body.append = (...nodes) => { if (nodes.some(node => node.tagName?.toLowerCase() === 'iframe')) order.push('link'); return append(...nodes); };
const comfy = { rootGraph: null, graph: { _nodes: [] }, nodeOutputs: {}, lastNodeErrors: null, fetchApi: server.fetch, addEventListener() {},
    extensionManager: { workflow: { activeWorkflow: { path: 'workflows/a.json', filename: 'a' } } } };
globalThis.__loadOrderStand = new Proxy(comfy, { get: (own, key) => (key in own ? own[key] : key === 'then' ? undefined : () => undefined) });

const { translate: t } = await import('../web/modules/locales.js');
const { startTask } = await import('../web/modules/ui_ai_handoff.js');
const { watchCopilot } = await import('../web/modules/ui_copilot.js');
const { openConnectGuide } = await import('../web/modules/ui_ai_connect.js');
const { handSentence, connectSentence } = await import('../web/modules/ui_ai_app.js');
const owner = { close() {}, modal: null, currentShellPage: () => 'models' };
watchCopilot(() => owner);

const until = async (ready, what) => { for (let at = 0; at < 100 && !ready(); at += 1) await settle(); assert.ok(ready(), what); };
const links = () => document.querySelectorAll('iframe').map(node => node.src);
const lineIn = link => decodeURIComponent(link.slice(link.indexOf('=') + 1));
const card = () => document.querySelector('.anomalous-copilot-handoff');
const press = name => fire(buttonNamed(card(), t('aiAppOpen', { app: name })), 'click');

// --- the first time: beside the canvas, nothing opened by itself ---------------------------------------------
await startTask(owner, { title: 'A red barn' });
await until(card, 'the card that hands it over');
assert.deepEqual([links(), order], [[], []], 'no app was chosen yet');
assert.equal(card().querySelector('.anomalous-ai-app-auto'), null, 'nothing to untick before an app was opened');
press('Claude');
await until(() => links().length === 1, 'Claude is asked for');
const first = handSentence('A red barn', false);
assert.ok(links()[0].startsWith('claude://code/new?q='), links()[0]);
assert.deepEqual([lineIn(links()[0]), clip], [first, first], 'the whole line, how to connect in it, in the app and on the clipboard');
assert.deepEqual(order.splice(0), ['copy', 'link'], 'copied while the page still has the focus');
await until(() => card().textContent.includes(t('aiAppOpened', { app: 'Claude' })), 'the card says so');

// --- from then on a new task opens it, once an AI has come ----------------------------------------------------
await startTask(owner, { title: 'A red barn' });
await settle();
assert.deepEqual(order.splice(0), [], 'no AI ever came: connecting first, on the card');
came = true;
window.documentPictureInPicture = { requestWindow: async () => { order.push('desk'); throw Error('no window here'); } };
const warn = console.warn;
console.warn = () => {};
await startTask(owner, { title: 'Two cats & 100% rain?' });
console.warn = warn;
assert.deepEqual(order.splice(0), ['copy', 'link', 'desk'], 'the app before the desktop window, which uses up the press');
assert.equal(lineIn(links()[0]), handSentence('Two cats & 100% rain?', true), 'the short line, its signs whole');
assert.equal(links().length, 1, 'one hidden frame, not one more each time');

// --- unticked it stays shut; the other app takes its place when pressed ----------------------------------------
await until(() => card()?.querySelector('input'), 'the tick');
const tick = card().querySelector('input');
assert.equal(tick.checked, true);
tick.checked = false;
fire(tick, 'change');
await startTask(owner, { title: 'Snow' });
assert.ok(!order.splice(0).includes('link'), 'unticked: only copied');
await until(() => card()?.textContent.includes('Snow'), "the new task's card");
press('Codex');
await until(() => links()[0].startsWith('codex://new?prompt='), 'Codex is asked for');
assert.equal(card().querySelector('input').checked, false, 'a press does not tick it again');
order.length = 0;

// --- connecting, with the same buttons ------------------------------------------------------------------------
openConnectGuide();
const guide = document.querySelector('.anomalous-ai-connect-dialog');
fire(buttonNamed(guide, t('aiAppOpen', { app: 'Claude' })), 'click');
await until(() => links()[0].startsWith('claude:'), 'Claude is asked for');
assert.equal(lineIn(links()[0]), connectSentence());

// --- ComfyUI started with --offline refuses the frame: a new tab ------------------------------------------------
const tabs = [];
window.open = link => tabs.push(link);
await settle();
fire(buttonNamed(guide, t('aiAppOpen', { app: 'Codex' })), 'click');
await until(() => links()[0].startsWith('codex:'), 'Codex is asked for');
fire(document, 'securitypolicyviolation', { effectiveDirective: 'img-src' });
assert.deepEqual(tabs, [], "another rule's refusal is not ours");
fire(document, 'securitypolicyviolation', { effectiveDirective: 'frame-src' });
assert.equal(tabs.at(-1), links()[0]);
const asked = tabs.length;
fire(document, 'securitypolicyviolation', { effectiveDirective: 'frame-src' });
assert.equal(tabs.length, asked, 'once each');

// --- the longest name a task can have (api/ai_tasks.py MAX_TITLE) still fits -------------------------------------
for (const sign of ['画', 'w']) assert.ok(`claude://code/new?q=${encodeURIComponent(handSentence(sign.repeat(80), false))}`.length < WINDOWS_LINK_MAX, sign);
console.log('open_ai_app: ok');
process.exit(0);

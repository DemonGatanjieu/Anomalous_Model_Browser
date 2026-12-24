// node tests/open_ai_app.mjs — "Open Claude / Codex / Antigravity / OpenCode" (ui_ai_app.js), with the real co-pilot,
// canvas card and connect guide: only the apps on this computer are offered, the one opened last first; the app's own
// link carries the line for the AI, whole, and is copied on the same press; that app comes up by itself with the next
// task, after the copy and before the desktop window, until unticked; nothing opens for someone whose AI never came,
// nor before an app was ever chosen. Links are only read here, never followed.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const WINDOWS_LINK_MAX = 2083; // Windows opens no longer link
const FOLDER = 'C:\\Users\\Someone\\AppData\\Local\\Anomalous';
let computer = { apps: ['claude', 'codex', 'opencode'], folder: FOLDER }; // what the server says is here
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
    if (call.url === '/anomalous/ai_apps') return computer;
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
const lineIn = link => decodeURIComponent(link.slice(link.lastIndexOf('=') + 1));
const card = () => document.querySelector('.anomalous-copilot-handoff');
const offered = () => card().querySelectorAll('.anomalous-ai-app-open').map(node => node.title);
const open = (...names) => names.map(name => t('aiAppOpen', { app: name }));
const press = (name, box = card()) => fire(box.querySelectorAll('.anomalous-ai-app-open').find(node => node.title === open(name)[0]), 'click');

// --- the first time: beside the canvas, nothing opened by itself ---------------------------------------------
await startTask(owner, { title: 'A red barn' });
await until(() => card()?.querySelector('.anomalous-ai-app-open'), 'the card that hands it over');
assert.deepEqual(offered(), open('Claude', 'Codex', 'OpenCode'), 'the apps on this computer, no other');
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

// --- unticked it stays shut; another app takes its place when pressed ----------------------------------------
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
await until(() => offered()[0] === open('Codex')[0], 'the one opened last stands first');
assert.deepEqual(offered(), open('Codex', 'Claude', 'OpenCode'));
assert.equal(card().querySelector('input').checked, false, 'a press does not tick it again');
press('OpenCode');
await until(() => links()[0].startsWith('opencode:'), 'OpenCode is asked for');
const params = new URL(links()[0]).searchParams;
assert.deepEqual([params.get('directory'), params.get('prompt')], [FOLDER, handSentence('Snow', true)], 'its folder and the whole line');
await until(() => card().textContent.includes(t('aiAppFolderHint')), 'it asks about the folder first: said here');
order.length = 0;

// --- connecting, with the same buttons ------------------------------------------------------------------------
openConnectGuide();
const guide = document.querySelector('.anomalous-ai-connect-dialog');
await until(() => guide.querySelector('.anomalous-ai-app-open'), 'the same buttons there');
press('Claude', guide);
await until(() => links()[0].startsWith('claude:'), 'Claude is asked for');
assert.equal(lineIn(links()[0]), connectSentence());

// --- ComfyUI started with --offline refuses the frame: a new tab ------------------------------------------------
const tabs = [];
window.open = link => tabs.push(link);
await settle();
press('Codex', guide);
await until(() => links()[0].startsWith('codex:'), 'Codex is asked for');
fire(document, 'securitypolicyviolation', { effectiveDirective: 'img-src' });
assert.deepEqual(tabs, [], "another rule's refusal is not ours");
fire(document, 'securitypolicyviolation', { effectiveDirective: 'frame-src' });
assert.equal(tabs.at(-1), links()[0]);
const asked = tabs.length;
fire(document, 'securitypolicyviolation', { effectiveDirective: 'frame-src' });
assert.equal(tabs.length, asked, 'once each');

// --- the longest name a task can have (api/ai_tasks.py MAX_TITLE) still fits -------------------------------------
for (const sign of ['画', 'w']) {
    press('OpenCode', guide);
    await until(() => links()[0].startsWith('opencode:'), 'the longest link');
    assert.ok(links()[0].slice(0, links()[0].lastIndexOf('=') + 1).length + encodeURIComponent(handSentence(sign.repeat(80), false)).length < WINDOWS_LINK_MAX, sign);
}

// --- a server that cannot say (another system, another device): every app but the one that needs a folder; none here: no button ---
for (const [says, names, none] of [[{ status: 'error' }, ['Claude', 'Codex', 'Antigravity'], 0], [{ apps: [], folder: '' }, [], 1]]) {
    computer = says;
    localStorage.removeItem('anomalous_ai_app');
    const fresh = await import(`../web/modules/ui_ai_app.js?${names.length}`);
    let left = 0;
    const row = fresh.appButtons({ take: async () => ({ ok: true, sentence: 'x' }), opened() {}, none: () => { left += 1; } });
    await settle();
    assert.deepEqual([row.children.map(node => node.title), left], [open(...names), none]);
}
console.log('open_ai_app: ok');
process.exit(0);

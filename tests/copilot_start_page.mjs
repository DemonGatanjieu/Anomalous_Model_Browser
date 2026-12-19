// node tests/copilot_start_page.mjs — the co-pilot's start (ui_copilot_home.js) and the canvas card's (ui_ai_float_start.js)
// as a person uses them, with the real modules and texts: someone new gets the box, the way to their first picture
// (tests/first_picture.mjs; skipped, one line to connect an AI) and the rows,
// someone who worked with an AI only the box, the canvas's chips and their tasks; "/" narrows and is worked from the
// keyboard, a Chinese word half composed neither narrows nor takes; a way to start sends its place of work along; news
// about tasks or the canvas never touches the box being typed in; in privacy mode a failure is not quoted.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

const server = recordingFetch((call) => {
    if (call.url.startsWith('/anomalous/ai_starters')) return { app: null, came: false, models: 1, workflows: [], download_asks: true };
    if (call.url === '/anomalous/ai_tasks') return { task: { id: 't1', title: JSON.parse(call.body).title } };
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
const ticks = new Set();
globalThis.setInterval = (call) => { ticks.add(call); return call; };
globalThis.clearInterval = call => ticks.delete(call);
const second = () => [...ticks].forEach(call => call()); // the look at the canvas, without waiting for it
const comfy = { rootGraph: null, graph: { _nodes: [] }, nodeOutputs: {}, lastNodeErrors: null,
    extensionManager: { workflow: { activeWorkflow: { path: 'workflows/barn.json', filename: 'barn' } } }, fetchApi: server.fetch, addEventListener() {} };
globalThis.__loadOrderStand = new Proxy(comfy, { get: (own, key) => (key in own ? own[key] : key === 'then' ? undefined : () => undefined) });

const { translate: t } = await import('../web/modules/locales.js');
const { drawHome } = await import('../web/modules/ui_copilot_home.js');
const { startView } = await import('../web/modules/ui_ai_float_start.js');
const { startDraft, clearStartDraft } = await import('../web/modules/ai_start_draft.js');
const { startOf, startSentences } = await import('../web/modules/ai_start_scenes.js');

const TASKS = [{ id: 'a', title: 'A barn', client: 'app', asks: 0, gates: 0, steps: 1, images: 0, started: 1, updated: 2, ended: 2 }];
const emptyCanvas = () => { comfy.graph._nodes = []; comfy.lastNodeErrors = null; };
const refused = () => { comfy.lastNodeErrors = { 1: { class_type: 'KSampler', errors: [{ message: 'Value not in list', details: 'sampler_name' }] } }; };
const withNodes = () => { comfy.graph._nodes = [{ id: 1, type: 'KSampler', order: 1 }]; };

let host = null;
let home = null;
const calls = [];
function open(ctx = {}) {
    home?.dispose();
    host?.remove();
    localStorage.removeItem('anomalous_ai_first_picture'); // another browser
    clearStartDraft();
    calls.length = 0;
    host = document.createElement('div');
    document.body.append(host);
    home = drawHome(host, { tasks: [], read: true, connected: false, draft: startDraft, start: (text, how) => { calls.push(['start', text, how]); },
        open: id => calls.push(['open', id]), allTasks() {}, connect: () => calls.push(['connect']), voice: () => calls.push(['voice']),
        form: (id, seed) => calls.push(['form', id, seed]), ...ctx });
    return host.querySelector('.anomalous-copilot-home-input');
}
const all = selector => host.querySelectorAll(selector);
const shown = selector => all(selector).filter((node) => { for (let at = node; at; at = at.parentNode) if (at.hidden) return false; return true; });
const type = (field, value, event = {}) => { field.value = value; fire(field, 'input', event); };
const press = (field, key, event = {}) => fire(field, 'keydown', { key, ...event });
const rows = () => shown('.anomalous-ai-slash-row').map(row => row.dataset.start);
const lit = () => shown('.anomalous-ai-slash-row.is-on').map(row => row.dataset.start).join();
const chips = () => shown('.anomalous-copilot-home-wishes .anomalous-copilot-chip').map(chip => chip.dataset.start);

// --- who is there ----------------------------------------------------------------------------------
emptyCanvas();
let field = open();
assert.deepEqual(shown('.anomalous-copilot-home-start').map(row => row.dataset.start), ['try', 'say', 'picture', 'voice']);
const moreBtn = host.querySelector('.anomalous-copilot-home-more-btn');
assert.ok(moreBtn && moreBtn.getAttribute('aria-expanded') === 'false');
fire(moreBtn, 'click');
assert.deepEqual(shown('.anomalous-copilot-home-start').map(row => row.dataset.start), ['try', 'say', 'picture', 'plan', 'private', 'voice']);
assert.equal(host.querySelector('.anomalous-copilot-home-more-btn').getAttribute('aria-expanded'), 'true');
fire(host.querySelector('.anomalous-copilot-home-more-btn'), 'click');
assert.deepEqual(shown('.anomalous-copilot-home-start').map(row => row.dataset.start), ['try', 'say', 'picture', 'voice']);
assert.equal(shown('.anomalous-first-picture').length, 1);
assert.equal(shown('.anomalous-copilot-home-connect').length, 0, 'the guide begins with connecting: said once');
assert.deepEqual(chips(), [], 'on an empty canvas the rows say it all');
const order = host.querySelector('.anomalous-copilot-home').children.filter(part => !part.hidden);
assert.ok(order.findIndex(part => part.matches('.anomalous-copilot-home-ask')) <= 1, 'the box comes before any choice');

fire(buttonNamed(host, t('firstPictureSkip')), 'click');
assert.equal(shown('.anomalous-first-picture').length, 0);
assert.equal(shown('.anomalous-copilot-home-connect').length, 1, 'skipped: one line still says how to connect');
assert.equal(shown('.anomalous-copilot-home-start').length, 6);
assert.equal(host.querySelector('.anomalous-copilot-home-more-btn'), null);

open({ tasks: TASKS, connected: true });
assert.equal(shown('.anomalous-copilot-home-start').length + shown('.anomalous-copilot-home-title').length + shown('.anomalous-copilot-home-connect').length + shown('.anomalous-first-picture').length, 0);
assert.deepEqual(chips(), ['say', 'picture', 'plan']);
assert.equal(shown('.anomalous-copilot-home-task').length, 1);

open({ read: false });
assert.equal(shown('.anomalous-copilot-home-start').length, 0, 'before the tasks were read nobody is called new');
home.update({ tasks: [], read: true });
assert.equal(shown('.anomalous-copilot-home-start').length, 4, 'newcomer with guide visible starts folded (3 + voice)');
home.update({ tasks: TASKS, connected: true });
assert.equal(shown('.anomalous-copilot-home-start').length, 4, 'the page keeps its shape while it is open');
assert.equal(shown('.anomalous-copilot-home-connect').length, 0, 'an AI came: no need to say how to connect one');
open({ read: 'failed' });
assert.equal(shown('.anomalous-copilot-home-start').length, 0);

// --- "/" from the keyboard -------------------------------------------------------------------------
withNodes();
field = open({ tasks: TASKS, connected: true });
type(field, '/');
assert.ok(rows().length >= 8);
assert.equal(field.getAttribute('aria-activedescendant'), shown('.anomalous-ai-slash-row.is-on')[0].id);
const first = lit();
press(field, 'ArrowUp');
assert.equal(lit(), rows().at(-1), 'up from the first is the last');
press(field, 'ArrowDown');
assert.equal(lit(), first);
press(field, 'ArrowDown');
assert.equal(lit(), rows()[1]);
type(field, '/配音');
assert.deepEqual(rows(), ['voice']);
assert.equal(press(field, 'Enter').defaultPrevented, true);
assert.deepEqual(calls, [['voice']]);
assert.equal(field.value, '', '"/" and its words are the list\'s, not the user\'s');
type(field, '、draw');
assert.equal(lit(), 'say', 'the key on a Chinese keyboard, an English word');
press(field, 'Tab');
assert.equal(field.value, startSentences('say')[0]);
assert.equal(rows().length, 0);
assert.equal(shown('.anomalous-copilot-home-strip-name')[0].textContent, startOf('say').name);

type(field, '/');
const escape = press(field, 'Escape');
assert.ok(escape.defaultPrevented && !rows().length && field.value === '/', 'Esc closes the list, the words stay');
type(field, '/p');
assert.deepEqual(rows(), [], 'and it does not open again over the same "/"');
type(field, '');
type(field, '/p');
assert.ok(rows().length, 'a new "/" does');
type(field, 'a / b');
assert.deepEqual(rows(), [], 'a "/" inside the words is only a "/"');

type(field, '/');
const before = rows();
fire(field, 'compositionstart');
type(field, '/pei', { isComposing: true });
assert.deepEqual(rows(), before, 'a word half composed does not narrow the list');
press(field, 'Enter', { isComposing: true, keyCode: 229 });
assert.deepEqual(calls, [['voice']], 'nor does its Enter take or send anything');
press(field, 'Enter', { isComposing: false, keyCode: 229 });
assert.deepEqual(calls, [['voice']], 'Windows IME keyCode 229 with isComposing false does not send either');
field.value = '/配';
fire(field, 'compositionend');
assert.deepEqual(rows(), ['voice']);

calls.length = 0;
type(field, '/usr/share 是什么');
assert.equal(shown('.anomalous-ai-slash-none').length, 1);
press(field, 'Enter');
assert.equal(calls[0]?.[0], 'start', 'nothing found: the words go as they are');
assert.equal(calls[0][1], '/usr/share 是什么');

// The button opens the same list over words already there, and they stay.
field = open({ tasks: TASKS, connected: true });
type(field, '画一只猫');
const slash = host.querySelector('.anomalous-copilot-home-slash');
slash.click();
assert.ok(rows().length && slash.getAttribute('aria-expanded') === 'true');
fire(shown('.anomalous-ai-slash-row').find(row => row.dataset.start === 'plan'), 'click');
assert.equal(field.value, '画一只猫');
slash.click();
fire(document.body, 'pointerdown');
assert.equal(rows().length, 0, 'a press elsewhere closes it');

// --- the start goes along --------------------------------------------------------------------------
calls.length = 0;
press(field, 'Enter');
assert.deepEqual(calls.map(call => [call[0], call[1], call[2].start]), [['start', '画一只猫', 'plan']]);
field = open();
fire(buttonNamed(host, startOf('say').name), 'click');
assert.equal(shown('.anomalous-copilot-home-connect').length, 0, 'the strip takes the place of the line on connecting');
await settle();
assert.ok(shown('.anomalous-copilot-home-strip-line.is-sure').length >= 2);
fire(buttonNamed(host, t('copilotStartAnother')), 'click');
assert.equal(field.value, startSentences('say')[1]);
fire(buttonNamed(host, t('copilotStartForm')), 'click');
assert.deepEqual(calls.at(-1), ['form', 'say', { text: startSentences('say')[1], picture: null }], 'the full form starts from what is written');
fire(host.querySelector('.anomalous-copilot-home-strip-close'), 'click');
assert.equal(startDraft.start, '');
type(field, 'mine');
fire(buttonNamed(host, startOf('picture').name), 'click');
assert.equal(field.value, 'mine', 'an example never replaces own words');
calls.length = 0;
press(field, 'Enter');
assert.deepEqual(calls, [], 'changing a picture needs one: asked for, nothing sent');
fire(buttonNamed(host, startOf('private').name), 'click');
assert.deepEqual(calls, [['form', 'private', { text: 'mine', picture: null }]]);

// --- news does not disturb the typing --------------------------------------------------------------
withNodes();
field = open({ tasks: TASKS, connected: true });
type(field, '打到一半');
home.update({ tasks: [...TASKS, { ...TASKS[0], id: 'b', title: 'Another' }] });
assert.equal(host.querySelector('.anomalous-copilot-home-input'), field, 'the same box');
assert.equal(field.value, '打到一半');
assert.equal(shown('.anomalous-copilot-home-task').length, 2);
assert.deepEqual(chips(), ['run', 'fix', 'more']);
refused();
second();
assert.deepEqual(chips(), ['error', 'run']);
assert.match(shown('.anomalous-copilot-home-why')[0].textContent, /Value not in list/);
assert.equal(host.querySelector('.anomalous-copilot-home-input'), field);

// --- a failure and privacy -------------------------------------------------------------------------
type(field, '');
fire(shown('.anomalous-copilot-chip.is-alert')[0], 'click');
assert.match(field.value, /Value not in list/);
const privacy = host.querySelector('.anomalous-copilot-home-privacy-switch');
privacy.click();
assert.equal(field.value, t('aiCanvasWish_errorPlain'), 'privacy on: the failure is not quoted');
calls.length = 0;
press(field, 'Enter');
assert.equal(calls[0][2].secret, true);
privacy.click();
assert.match(field.value, /Value not in list/);
type(field, 'why does it fail');
privacy.click();
assert.equal(field.value, 'why does it fail', "the user's own words are left alone");
assert.equal(startDraft.start, '');
privacy.click();

// --- the canvas card -------------------------------------------------------------------------------
home.dispose();
host.remove();
assert.equal(ticks.size, 0, 'nothing looks at the canvas once the page is gone');
clearStartDraft();
emptyCanvas();
let made = null;
const card = startView({ started: (task) => { made = task; }, back: null });
document.body.append(card);
const wishes = () => card.querySelectorAll('.anomalous-ai-float-start-wish').map(chip => chip.dataset.start);
assert.deepEqual(wishes(), ['say', 'picture', 'plan']);
fire(card.querySelectorAll('.anomalous-ai-float-start-wish')[0], 'click');
assert.equal(card.querySelectorAll('.anomalous-ai-float-start-wish')[0].getAttribute('aria-pressed'), 'true');
const small = card.querySelector('.anomalous-ai-float-start-input');
press(small, 'Enter');
for (let at = 0; at < 100 && !made; at += 1) await settle();
assert.equal(made?.id, 't1');
const posts = server.writes('/anomalous/ai_tasks').map(call => [call.url, JSON.parse(call.body || '{}')]);
assert.deepEqual(posts[0][1].about, [], 'not about the open canvas');
assert.ok(posts.some(([, body]) => body.canvas === 'new'), '"Draw what I say" works on a new tab from the card too');
assert.equal(startDraft.text, '');
withNodes();
refused();
second();
assert.deepEqual(wishes(), ['error', 'run']);
fire(card.querySelectorAll('.anomalous-ai-float-start-wish')[0], 'click');
assert.match(small.value, /Value not in list/);
fire(card.querySelector('.anomalous-ai-float-start-privacy-switch'), 'click');
assert.equal(small.value, t('aiCanvasWish_errorPlain'));

// IME keyCode 229 guard on float card Enter
made = null;
const writesBefore = server.writes('/anomalous/ai_tasks').length;
press(small, 'Enter', { isComposing: false, keyCode: 229 });
await settle();
assert.equal(server.writes('/anomalous/ai_tasks').length, writesBefore, 'IME Enter on float card does not submit');

// Float card allows attachment-only send with empty text
clearStartDraft();
startDraft.pictures.push({ id: 'out/pic.png', title: 'pic.png', image: { filename: 'pic.png', subfolder: 'out', type: 'output' } });
card.remove();
second();
assert.equal(ticks.size, 0, 'removing float start card stops watchCanvas timer on next tick');
const card2 = startView({ started: (task) => { made = task; }, back: null });
document.body.append(card2);
const small2 = card2.querySelector('.anomalous-ai-float-start-input');
small2.value = '';
press(small2, 'Enter');
for (let at = 0; at < 100 && !made; at += 1) await settle();
assert.equal(made?.id, 't1', 'attachment-only send succeeds on float card');
card2.remove();
second();
assert.equal(ticks.size, 0);

// "/" menu flips upward when below space < 220px and above space is larger
field = open({ tasks: TASKS, connected: true });
const askBox = host.querySelector('.anomalous-copilot-home-ask');
const bodyWrap = document.createElement('div');
bodyWrap.className = 'anomalous-copilot-body';
bodyWrap.getBoundingClientRect = () => ({ top: 0, bottom: 500, left: 0, right: 400, width: 400, height: 500 });
askBox.getBoundingClientRect = () => ({ top: 360, bottom: 440, left: 0, right: 400, width: 400, height: 80 });
document.body.append(bodyWrap);
bodyWrap.append(host);
type(field, '/');
assert.ok(host.querySelector('.anomalous-ai-slash').classList.contains('is-up'), 'slash menu flips up near bottom');
type(field, '');
assert.ok(!host.querySelector('.anomalous-ai-slash').classList.contains('is-up'), 'is-up cleared on close');
bodyWrap.remove();

assert.deepEqual(nativeCalls, []);
console.log('copilot_start_page: ok');
process.exit(0);

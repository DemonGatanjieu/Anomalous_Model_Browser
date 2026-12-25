// node tests/copilot_start_page.mjs — the co-pilot's start (ui_copilot_home.js) and the canvas card's (ui_ai_float_start.js)
// as a person uses them, with the real modules and texts: someone new gets the box, the getting-started list
// (tests/first_steps.mjs) and one line on connecting an AI,
// everyone the canvas's chips, their tasks, a card for each thing an AI does and the newest pictures; a picture pressed goes
// into the box and out again, the user's own models and workflows go in through the materials window; "/" narrows and is worked from the
// keyboard, a Chinese word half composed neither narrows nor takes; a way to start sends its place of work along; news
// about tasks or the canvas never touches the box being typed in; in privacy mode a failure is not quoted.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

let list = { shown: true, ended: null, came: false, task: null, steps: [{ id: 'machine', done: true, gpu: '', vram_gb: 0 }, { id: 'picture', done: false }] }; // api/first_steps.py
let gallery = [];
const server = recordingFetch((call) => {
    if (call.url === '/anomalous/first_steps') return list;
    if (call.url.startsWith('/anomalous/gallery_images')) return { images: gallery, pages: 1 };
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
const { EVERY_START, startOf, startSentences } = await import('../web/modules/ai_start_scenes.js');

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
    clearStartDraft();
    calls.length = 0;
    host = document.createElement('div');
    document.body.append(host);
    home = drawHome(host, { tasks: [], read: true, connected: false, draft: startDraft, start: (text, how) => { calls.push(['start', text, how]); },
        open: id => calls.push(['open', id]), allTasks() {}, connect: () => calls.push(['connect']),
        form: id => calls.push(['form', id]), toTask: (task, text, brought) => calls.push(['toTask', task.id, text, brought]), ...ctx });
    return host.querySelector('.anomalous-copilot-home-input');
}
const all = selector => host.querySelectorAll(selector);
const shown = selector => all(selector).filter((node) => { for (let at = node; at; at = at.parentNode) if (at.hidden) return false; return true; });
const type = (field, value, event = {}) => { field.value = value; fire(field, 'input', event); };
const press = (field, key, event = {}) => fire(field, 'keydown', { key, ...event });
const rows = () => shown('.anomalous-ai-slash-row').map(row => row.dataset.start);
const lit = () => shown('.anomalous-ai-slash-row.is-on').map(row => row.dataset.start).join();
const chips = () => shown('.anomalous-copilot-home-wishes .anomalous-copilot-chip').map(chip => chip.dataset.start);
const cardOf = id => shown('.anomalous-copilot-home-can').find(node => node.dataset.start === id);
const litCards = () => shown('.anomalous-copilot-home-can.is-on').map(node => node.dataset.start);

// --- who is there ----------------------------------------------------------------------------------
emptyCanvas();
let field = open();
await settle();
assert.equal(shown('.anomalous-first-steps').length, 1, 'someone new gets the getting-started list');
assert.equal(shown('.anomalous-copilot-home-connect').length, 1, 'and one line on how to connect an AI');
assert.deepEqual(chips(), [], 'nothing to ask about an empty canvas');
const order = host.querySelector('.anomalous-copilot-home').children.filter(part => !part.hidden);
assert.ok(order[1].matches('.anomalous-copilot-home-ask'), 'the box comes first under the title');
assert.ok(order.at(-1).querySelector('.anomalous-first-steps'), 'the list, which Home opens with, last');
assert.deepEqual(shown('.anomalous-copilot-home-can').map(node => node.dataset.start).sort(), [...EVERY_START, 'upscale'].sort(), 'a card for every way to start: none has to be known beforehand');
assert.equal(shown('.anomalous-copilot-home-recent').length, 0, 'no picture yet, no row of them');

list = { ...list, came: true, shown: false, ended: 1, steps: [] };
open({ tasks: TASKS });
await settle();
assert.equal(shown('.anomalous-copilot-home-connect').length, 0, 'an AI came');
fire(buttonNamed(host, t('firstStepsOk')), 'click');
assert.equal(shown('.anomalous-first-steps').length, 0, 'the list, done, says so once and is gone');
assert.equal(shown('.anomalous-copilot-home-task').length, 1);

open({ read: false });
assert.equal(shown('.anomalous-copilot-home-task').length, 0);
home.update({ tasks: TASKS, read: true, connected: true });
assert.equal(shown('.anomalous-copilot-home-task').length, 1);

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
assert.deepEqual(calls, [['form', 'voice']]);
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
assert.deepEqual(calls, [['form', 'voice']], 'nor does its Enter take or send anything');
press(field, 'Enter', { isComposing: false, keyCode: 229 });
assert.deepEqual(calls, [['form', 'voice']], 'Windows IME keyCode 229 with isComposing false does not send either');
field.value = '/配';
fire(field, 'compositionend');
assert.deepEqual(rows(), ['voice']);

calls.length = 0;
type(field, '/usr/share 是什么');
assert.equal(shown('.anomalous-ai-slash-none').length, 1);
press(field, 'Enter');
assert.equal(calls[0]?.[0], 'start', 'nothing found: the words go as they are');
assert.equal(calls[0][1], '/usr/share 是什么');

type(field, '');
type(field, '/');
assert.ok(rows().length);
fire(document.body, 'pointerdown');
assert.equal(rows().length, 0, 'a press elsewhere closes it');

// A card over words already there: they stay.
field = open({ tasks: TASKS, connected: true });
type(field, '画一只猫');
fire(cardOf('plan'), 'click');
assert.equal(field.value, '画一只猫');
assert.deepEqual(litCards(), ['plan']);

// --- the start goes along --------------------------------------------------------------------------
calls.length = 0;
press(field, 'Enter');
assert.deepEqual(calls.map(call => [call[0], call[1], call[2].start]), [['start', '画一只猫', 'plan']]);
list.came = false;
emptyCanvas();
field = open();
await settle();
fire(cardOf('say'), 'click');
assert.equal(shown('.anomalous-copilot-home-connect').length, 0, 'the strip takes the place of the line on connecting');
await settle();
assert.ok(shown('.anomalous-copilot-home-strip-line.is-sure').length >= 2);
fire(buttonNamed(host, t('copilotStartAnother')), 'click');
assert.equal(field.value, startSentences('say')[1]);
fire(buttonNamed(host, t('copilotStartForm')), 'click');
assert.deepEqual([calls.at(-1), startDraft.text], [['form', 'say'], startSentences('say')[1]], 'the full form starts from what is written');
fire(host.querySelector('.anomalous-copilot-home-strip-close'), 'click');
assert.equal(startDraft.start, '');
type(field, 'mine');
fire(cardOf('picture'), 'click');
assert.equal(field.value, 'mine', 'an example never replaces own words');
calls.length = 0;
press(field, 'Enter');
assert.deepEqual(calls, [], 'changing a picture needs one: asked for, nothing sent');

// --- news does not disturb the typing --------------------------------------------------------------
withNodes();
field = open({ tasks: TASKS, connected: true });
type(field, '打到一半');
home.update({ tasks: [...TASKS, { ...TASKS[0], id: 'b', title: 'Another' }] });
assert.equal(host.querySelector('.anomalous-copilot-home-input'), field, 'the same box');
assert.equal(field.value, '打到一半');
assert.equal(shown('.anomalous-copilot-home-task').length, 2);
assert.deepEqual(chips(), ['run', 'more', 'fix', 'explain'], 'all there is to ask about it');
refused();
second();
assert.equal(chips()[0], 'error');
assert.match(shown('.anomalous-copilot-home-why')[0].textContent, /Value not in list/);
assert.equal(host.querySelector('.anomalous-copilot-home-input'), field);

// --- the newest pictures, and what to do with one --------------------------------------------------
emptyCanvas();
gallery = [{ filename: 'film.mp4', subfolder: '', media_type: 'video' }, ...Array.from({ length: 12 }, (_, at) => ({ filename: `p${at}.png`, subfolder: 'out' }))];
field = open({ tasks: TASKS, connected: true });
await settle();
const tiles = () => shown('.anomalous-copilot-home-pics .anomalous-ai-pics-tile');
assert.deepEqual(tiles().map(tile => tile.dataset.id), Array.from({ length: 8 }, (_, at) => `out/p${at}.png`), 'one row, no videos');
fire(cardOf('upscale'), 'click');
assert.deepEqual(litCards(), ['upscale']);
assert.equal(shown('.anomalous-copilot-home-recent.is-wanted').length, 1, 'it lacks its picture, and the row says so');
fire(tiles()[1], 'click');
assert.deepEqual(startDraft.pictures.map(item => item.id), ['out/p1.png']);
assert.ok(tiles()[1].matches('.is-picked') && !shown('.anomalous-copilot-home-recent.is-wanted').length);
assert.deepEqual(chips(), [], 'what to do with it is said');
calls.length = 0;
press(field, 'Enter');
assert.deepEqual(calls.map(([kind, words, how]) => [kind, words, how.start, how.refs.map(ref => ref.id)]), [['start', t('aiCanvasWish_upscale'), 'upscale', ['out/p1.png']]]);
await settle(); // the box takes the next one once this one is on its way
fire(tiles()[1], 'click');
assert.equal(startDraft.pictures.length, 0, 'pressed again it leaves');
clearStartDraft();
home.focus();
fire(tiles()[0], 'click');
assert.deepEqual(chips(), ['upscale', 'change', 'like'], 'a picture first: what to do with it is offered');
fire(shown('.anomalous-copilot-home-wishes .anomalous-copilot-chip')[2], 'click');
assert.equal(field.value, startSentences('like')[0]);
assert.equal(startDraft.pictures.length, 1, 'the one in the box, no other');

// --- the user's own models and workflows ------------------------------------------------------------
const askRefs = host.querySelector('.anomalous-copilot-home-ask').refs; // the materials window's handle
let told = 0;
host.querySelector('.anomalous-copilot-home-ask').addEventListener('anomalous-refs', () => { told += 1; });
const model = { kind: 'models', id: 'checkpoints:0:a.safetensors', title: 'Alpha' };
assert.ok(askRefs.add(model) && askRefs.add(model) && askRefs.has('models', model.id));
assert.equal(askRefs.count(), 1, 'once');
askRefs.add({ kind: 'workflows', id: 'Portrait', title: 'Portrait' });
askRefs.setNote('models', model.id, 'for the faces');
assert.deepEqual(shown('.anomalous-copilot-home-chip-name').map(node => node.textContent), ['Alpha', 'Portrait', 'p0.png']);
askRefs.remove('workflows', 'Portrait');
askRefs.swap('models', model.id, { kind: 'models', id: 'checkpoints:0:b.safetensors', title: 'Beta' });
assert.deepEqual(askRefs.items().map(item => item.label), ['Beta']);
assert.equal(told, 4, 'the window hears each change');
askRefs.setNote('models', 'checkpoints:0:b.safetensors', 'for the faces');
calls.length = 0;
press(field, 'Enter');
assert.deepEqual(calls[0][2].things.map(thing => thing.ref), [{ kind: 'models', id: 'checkpoints:0:b.safetensors', label: 'Beta', attached: true, note: 'for the faces' }]);
const boxes = document.querySelectorAll('.anomalous-tb').length;
fire(host.querySelector('.anomalous-copilot-home-things'), 'click');
await settle();
assert.equal(document.querySelectorAll('.anomalous-tb').length, boxes + 1);
assert.ok(document.querySelectorAll('.anomalous-tb-filter').length === 3 && !document.querySelector('.anomalous-tb-modes'), 'a task not made yet has nothing given to it and no rule to keep');
fire(buttonNamed(document.body, t('aiTbDone')), 'click');
await settle();
assert.equal(document.querySelectorAll('.anomalous-tb').length, boxes);
gallery = [];
withNodes();
refused();
field = open({ tasks: TASKS, connected: true });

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

// node tests/first_picture.mjs — "Your first picture, step by step" (ai_first_picture.js, ui_first_picture.js) with the real
// modules and texts: it begins only for someone no AI ever worked for, follows what really happened and not what was
// pressed, goes on with a step done out of order, ends with the first picture or a skip and never comes back, and leaves
// the co-pilot's tour for after the picture.
import assert from 'node:assert/strict';
import { buttonNamed, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

let last = null;
const server = recordingFetch(call => (call.url === '/anomalous/ai_callers' ? { last } : {}));
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
const timers = [];
globalThis.setTimeout = ((real) => (run, ms = 0, ...rest) => (ms >= 300 ? timers.push(run) : real(run, ms, ...rest)))(globalThis.setTimeout);
const look = async () => { timers.splice(0).forEach(run => run()); await settle(); };

const { i18n, translate: t } = await import('../web/modules/locales.js');
const guide = await import('../web/modules/ai_first_picture.js');
const { cardGuide, startGuide, taskGuide } = await import('../web/modules/ui_first_picture.js');

const KEY = 'anomalous_ai_first_picture';
const kept = () => localStorage.getItem(KEY);
const anew = (value = null) => {
    guide.forgetFirstPicture();
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
};
const summary = (id, more = {}) => ({ id, client: '', waiting: true, ended: null, images: 0, updated: 1, chat_only: false, ...more });
const at = known => guide.firstPictureStart(known)?.at;
const ticked = shown => shown.steps.filter(step => step.done).map(step => step.id).join();

// --- who it is for ---------------------------------------------------------------------------------
anew();
guide.beginFirstPicture('wait');
assert.equal(kept(), null, 'nothing is known yet: nothing is settled');
guide.beginFirstPicture('used');
assert.equal(kept(), 'over');
guide.beginFirstPicture('new');
assert.equal(kept(), 'over', 'someone who knows AMB never gets it, even after removing every task');
assert.equal(at({ tasks: [] }), undefined);

// --- the steps, from what happened -----------------------------------------------------------------
anew();
guide.beginFirstPicture('new');
assert.equal(at({ tasks: [] }), 'connect');
assert.equal(at({ tasks: [], writing: true }), 'say', 'nobody is held up: something is written, so sending is next');
assert.equal(ticked(guide.firstPictureStart({ tasks: [summary('a')] })), 'say', 'sent without connecting: that step is not ticked');
assert.equal(at({ tasks: [summary('a')] }), 'hand');
assert.equal(guide.firstPictureTask({ id: 'a' }, 0).at, 'hand');
assert.equal(at({ tasks: [summary('a')], connected: true }), 'hand');
assert.equal(kept(), 'connected');
assert.equal(at({ tasks: [] }), 'say', 'connected once is remembered');
assert.equal(at({ tasks: [summary('a', { client: 'app', waiting: false, chat_only: true })] }), 'say', 'what an app did in its own chat is not the task');
assert.equal(at({ tasks: [summary('a', { client: 'app', waiting: false, title: '', title_from: 'auto' })] }), 'say', 'an app just connected looked around by itself: nothing was said yet');
assert.equal(guide.firstPictureTask({ id: 'a', client: 'app', title: '', title_from: 'auto' }, 0), null);
assert.equal(at({ tasks: [summary('a', { client: 'app', waiting: false })] }), 'see');
assert.equal(at({ tasks: [summary('a', { client: 'app', waiting: false, ended: 5 })] }), 'say', 'it ended with no picture: say it again');
assert.equal(guide.firstPictureTask({ id: 'a', client: 'app', ended: 5 }, 0), null);
assert.equal(ticked(guide.firstPictureTask({ id: 'a', client: 'app' }, 0)), 'connect,say,hand');

// --- the end ---------------------------------------------------------------------------------------
assert.equal(ticked(guide.firstPictureTask({ id: 'a', client: 'app' }, 1)), 'connect,say,hand,see');
assert.equal(kept(), 'over');
assert.equal(guide.firstPictureTask({ id: 'a', client: 'app' }, 2).at, 'done', 'its last word stays with that task');
assert.equal(guide.firstPictureTask({ id: 'b', client: 'app' }, 1), null);
guide.endFirstPicture();
assert.equal(guide.firstPictureTask({ id: 'a', client: 'app' }, 2), null);
anew('on');
assert.equal(at({ tasks: [summary('a', { client: 'app', images: 1 })] }), undefined, 'the picture was seen elsewhere');
assert.equal(kept(), 'over');
anew('on');
guide.holdFirstPicture(true);
assert.equal(guide.firstPictureTask({ id: 'a', client: 'app' }, 1), null);
assert.equal(kept(), 'on', 'a rehearsal of made-up tasks does not move it');
guide.holdFirstPicture(false);

// --- the card on the start -------------------------------------------------------------------------
anew('on');
const did = [];
const acts = { connect: () => did.push('connect'), open: id => did.push(id), changed: () => did.push('changed') };
const draw = (known, before) => {
    const node = startGuide({ tasks: [], ...known }, acts, before);
    before?.remove();
    if (node) document.body.append(node);
    return node;
};
let card = draw({});
assert.ok(card.textContent.includes(t('firstPictureSay_connect')));
buttonNamed(card, t('firstPictureConnect')).click();
assert.deepEqual(did, ['connect']);
assert.equal(startGuide({ tasks: [] }, acts, card), card, 'the same news: the same card, nothing under the pointer moves');
await look();
assert.equal(kept(), 'on');
last = { client: 'app', at: 1 };
await look();
assert.deepEqual([kept(), did.at(-1)], ['connected', 'changed'], 'the app called: ticked without a press');
card = draw({}, card);
assert.equal(card.dataset.next, 'try');
card = draw({ writing: true }, card);
assert.equal(card.dataset.next, 'send');
card = draw({ tasks: [summary('a')] }, card);
buttonNamed(card, t('firstPictureOpen')).click();
assert.equal(did.at(-1), 'a');
const asked = server.calls.length;
await look();
assert.equal(server.calls.length, asked, 'past that step nobody asks for the app any more');

// --- over a task -----------------------------------------------------------------------------------
const box = document.createElement('div');
document.body.append(box);
let pictures = 0;
const task = { id: 'a', client: '' };
const over = () => taskGuide(box, task, { pictures, connected: false, changed: over });
anew('on');
assert.equal(over(), true);
assert.ok(box.textContent.includes(t('firstPictureSay_handNew')), 'not connected: the line to paste does that too');
task.client = 'app';
over();
assert.ok(box.textContent.includes(t('firstPictureSay_see')));
assert.equal(localStorage.getItem('anomalous_ai_tour_seen'), null, 'no tour so far');
pictures = 1;
over();
assert.ok(box.textContent.includes(t('firstPictureDone')) && buttonNamed(box, t('firstPictureTour')));
assert.match(localStorage.getItem('anomalous_ai_tour_seen'), /copilot/, 'offered here, so it does not start by itself');
buttonNamed(box, t('firstPictureOk')).click();
assert.deepEqual([box.hidden, box.children.length, over()], [true, 0, false]);

anew('on');
pictures = 0;
over();
buttonNamed(box, t('firstPictureSkip')).click();
assert.deepEqual([box.hidden, kept()], [true, 'over']);

// --- on the canvas card ----------------------------------------------------------------------------
anew('on');
const small = cardGuide(task, 0, () => {}).make();
assert.equal(small.querySelectorAll('.anomalous-first-picture-step').length, 4);
assert.equal(small.querySelectorAll('.anomalous-first-picture-say').length, 0, "the card's own line says what to do");
const smallConnected = cardGuide({ id: 'a', client: '' }, 0, () => {}, true).make();
assert.ok(smallConnected.querySelector('.anomalous-first-picture-step').classList.contains('is-done'), 'cardGuide forwards connected state to tick step 1');
anew('on');
localStorage.removeItem('anomalous_ai_tour_seen');
assert.throws(() => buttonNamed(cardGuide(task, 1, () => {}).make(), t('firstPictureTour')), undefined, 'the tour is about the co-pilot');
assert.equal(localStorage.getItem('anomalous_ai_tour_seen'), null, 'not offered on the card: the co-pilot still shows it once');
guide.endFirstPicture();
assert.equal(cardGuide(task, 1, () => {}).key, '');

for (const lang of ['zh', 'en']) {
    for (const key of Object.keys(i18n.zh).filter(name => name.startsWith('firstPicture'))) assert.ok(i18n[lang][key], `${lang} ${key}`);
}
console.log('first_picture: ok');
process.exit(0);

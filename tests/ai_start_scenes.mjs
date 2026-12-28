// node tests/ai_start_scenes.mjs — what a start offers and means (ai_canvas_sense.js, ai_start_scenes.js, ai_start_draft.js):
// the canvas in front is read from the page alone (empty, just failed, a picture on it, none of these), a failure stays with
// the canvas it happened on; someone no AI ever worked for is new, unread tasks are not "none"; "/" finds by Chinese and
// English words; a way to start takes its place of work and its notes along with the words; a ready sentence never replaces
// the user's own; what is remembered is a name, never words.
import assert from 'node:assert/strict';
import { installPage, recordingFetch } from './fake_page/dom.mjs';

const server = recordingFetch(() => ({}));
installPage({ fetch: server.fetch });
const heard = {};
const tab = { path: 'workflows/barn.json', filename: 'barn' };
const comfy = {
    rootGraph: null, graph: { _nodes: [] }, nodeOutputs: {}, lastNodeErrors: null,
    extensionManager: { workflow: { activeWorkflow: tab } },
    addEventListener: (type, listener) => { (heard[type] ||= []).push(listener); },
};
globalThis.__loadOrderStand = new Proxy(comfy, { get: (own, key) => (key in own ? own[key] : key === 'then' ? undefined : () => undefined) });
const say = (type, detail) => heard[type].forEach(listener => listener({ detail }));

const sense = await import('../web/modules/ai_canvas_sense.js');
const scenes = await import('../web/modules/ai_start_scenes.js');
const { fillDraft, holdsFilled, ownWords } = await import('../web/modules/ai_start_draft.js');
const { translate: t } = await import('../web/modules/locales.js');
const ids = list => list.map(item => item.id);

// --- the canvas in front ---------------------------------------------------------------------------
const node = (id, type, more = {}) => ({ id, type, order: id, ...more });
const saved = name => ({ filename: name, subfolder: '', type: 'output' });
const state = () => sense.senseCanvas().state;
sense.followRuns();
sense.followRuns();
assert.equal(heard.execution_error.length, 1, 'listens once');
assert.equal(state(), 'empty');
comfy.graph._nodes = [node(1, 'KSampler'), node(2, 'SaveImage'), node(3, 'PreviewImage', { images: [{ filename: 'p.png', type: 'temp' }] })];
assert.equal(state(), 'plain', 'a preview is not a saved picture');

say('execution_error', { node_id: '1', node_type: 'KSampler', exception_message: 'out of memory' });
assert.equal(state(), 'failed');
assert.equal(sense.senseCanvas().why, 'KSampler: out of memory');
tab.path = 'workflows/other.json';
assert.equal(state(), 'plain', 'another tab with a node of the same number is not the one that failed');
say('execution_success', {});
tab.path = 'workflows/barn.json';
assert.equal(state(), 'failed', "another canvas's good run does not end this one's failure");
say('execution_success', {});
assert.equal(state(), 'plain', 'its own good run does');

const now = Date.now();
const error = { path: 'a', node: '1', type: 'KSampler', why: 'x', at: now };
const nodes = comfy.graph._nodes;
assert.ok(sense.errorHere(error, nodes, 'a', now));
assert.ok(!sense.errorHere(error, nodes, 'b', now), 'another tab');
assert.ok(!sense.errorHere(error, nodes, 'a', now + 31 * 60 * 1000), 'half an hour on it is no news');
assert.ok(!sense.errorHere(error, [node(1, 'VAEDecode')], 'a', now), 'that number is another node now');
assert.ok(sense.errorHere({ ...error, node: '2:7' }, nodes, 'a', now), 'a node inside a subgraph counts as the subgraph');
assert.ok(!sense.errorHere({ ...error, path: '' }, nodes, 'workflows/other.json', now), 'unattributed failure does not blame a named tab');
assert.ok(sense.errorHere({ ...error, path: '' }, nodes, '', now), 'unattributed failure still matches an unsaved canvas');
assert.ok(!sense.errorHere(null, nodes, 'a', now));

// What ComfyUI refuses to run never becomes a run error: the page's own list says so.
comfy.lastNodeErrors = { 1: { class_type: 'KSampler', errors: [{ message: 'Value not in list', details: "sampler_name: 'x' not in ['euler', 'heun']" }] } };
say('promptQueued', {});
assert.equal(state(), 'failed');
assert.equal(sense.senseCanvas().why, "KSampler: Value not in list: sampler_name: 'x'", 'without the long list of what it takes');
tab.path = 'workflows/other.json';
assert.equal(state(), 'plain', 'a refused run stays with its canvas too');
tab.path = 'workflows/barn.json';
comfy.lastNodeErrors = null;
assert.equal(state(), 'plain');
assert.ok(sense.errorWords('A', 'word '.repeat(200)).length <= 300);

nodes[1].images = [saved('old.png'), saved('new.png')];
nodes.push(node(9, 'SaveImage', { images: [saved('late.png')] }), node(10, 'SaveVideo', { images: [saved('film.mp4')] }));
assert.equal(state(), 'picture');
assert.equal(sense.senseCanvas().picture.filename, 'late.png', 'the one furthest along');
say('executed', { node: '2', display_node: '2', output: { images: [saved('new.png')] } });
assert.equal(sense.senseCanvas().picture.filename, 'new.png', 'the one made last, its newest picture');
assert.equal(sense.newestPicture([node(4, 'SaveImage')], { 4: { images: [saved('kept.png')] } }).filename, 'kept.png', "ComfyUI's own list, when the node shows none");
assert.equal(sense.newestPicture([node(4, 'X')]), null);
assert.equal(server.calls.length, 0, 'looking at the canvas asks no server');

// --- what fits it -----------------------------------------------------------------------------------
const on = (name, more = {}) => ({ state: name, name: '', path: '', why: '', picture: null, ...more });
for (const name of ['empty', 'failed', 'picture', 'plain']) {
    const offered = scenes.canvasStarts(on(name));
    assert.ok(offered.length >= 1 && offered.length <= 3, `${name}: at most three`);
    offered.forEach(id => assert.ok(scenes.startOf(id).name && !scenes.startOf(id).name.startsWith('copilotWish'), id));
}
assert.deepEqual(scenes.canvasStarts(on('empty')), ['say', 'picture', 'plan']);
assert.equal(scenes.canvasStarts(on('failed'))[0], 'error');
assert.deepEqual(scenes.canvasStarts(on('picture')), ['upscale', 'change', 'again']);
assert.deepEqual(scenes.canvasAsks(on('empty')), []);
assert.deepEqual(scenes.EVERY_START, ['say', 'picture', 'like', 'plan', 'models', 'private', 'voice']);
assert.equal(scenes.startOf('like').scene, 'picture', 'more of the same takes a picture along, as changing one does');
for (const id of [...scenes.EVERY_START, ...scenes.PICTURE_STARTS]) assert.ok(scenes.startOf(id).form || scenes.startSentences(id).length, `${id} puts a sentence in the box or has a page of its own`);
assert.equal(scenes.startOf('constructor'), null);
assert.ok(!scenes.sureOf('say', { download_asks: false }).includes('download') && scenes.sureOf('say', { download_asks: true }).includes('download'), 'asks before downloads only while the gates do');
assert.deepEqual(scenes.readyLines('say', null), [], 'nothing said before it is known');
assert.deepEqual(scenes.readyLines('plan', { workflows: [] }).map(line => line.ok), [false]);
assert.deepEqual(scenes.readyLines('private', { models: 2 }).map(line => line.ok), [true]);

// --- "/" -------------------------------------------------------------------------------------------
const found = (typed, canvas = on('plain'), recent = []) => scenes.startGroups(canvas, typed, recent).flatMap(group => ids(group.starts));
assert.deepEqual(scenes.startGroups(on('plain'), '', ['say']).map(group => group.head), ['aiSlashLast', 'aiSlashCanvas', 'aiSlashScenes']);
assert.equal(found('', on('plain'), ['say'])[0], 'say');
assert.equal(new Set(found('', on('plain'), ['say'])).size, found('', on('plain'), ['say']).length, 'nothing is listed twice');
assert.deepEqual(scenes.startGroups(on('empty'), '', []).map(group => group.head), ['aiSlashScenes']);
assert.equal(found('', on('plain'), ['error', 'say'])[0], 'say', 'what does not fit this canvas is not offered as the last one');
assert.deepEqual(found('配音'), ['voice']);
assert.deepEqual(found('voice'), ['voice']);
assert.deepEqual(found('ＴＴＳ'), ['voice'], 'full-width letters too');
assert.ok(found('隐私').includes('private') && found('privacy').includes('private'));
assert.ok(found('换 背景').includes('picture'), 'every word typed must fit');
assert.deepEqual(found('没有这种东西'), []);
const picturey = scenes.startGroups(on('plain'), 'pic', []).flatMap(group => group.starts);
assert.equal(picturey[scenes.likeliest(picturey, 'pic')].id, 'picture');
assert.equal(scenes.likeliest(picturey, ''), 0);
assert.equal(scenes.likeliest([], 'pic'), 0);
for (const typed of ['/', '／放大', '、放大']) assert.ok(scenes.START_TRIGGER.test(typed), typed);
for (const typed of ['1/2', '放大 / 缩小', '']) assert.ok(!scenes.START_TRIGGER.test(typed), typed);

// In a task the same asks come as ready sentences; a picture's own start a task of their own.
const commands = scenes.canvasCommands(on('failed', { why: 'KSampler: secret words', picture: saved('a.png') }));
assert.equal(commands[0].id, 'error');
assert.match(commands[0].fill, /secret words/);
assert.ok(!ids(commands).includes('upscale') && !ids(commands).includes('change'));
const hidden = scenes.canvasCommands(on('failed', { why: 'KSampler: secret words' }), true);
assert.ok(hidden.every(item => item.fill && !item.fill.includes('secret words')), 'in privacy mode the failure is not quoted');

// --- remembered by name ----------------------------------------------------------------------------
localStorage.setItem('anomalous_ai_start_recent', '["nope","say",{"a":1}]');
assert.deepEqual(scenes.recentStarts(), ['say']);
localStorage.setItem('anomalous_ai_start_recent', 'broken');
assert.deepEqual(scenes.recentStarts(), []);
for (const id of ['say', 'plan', 'say', 'private', '', 'what I typed']) scenes.rememberStart(id);
assert.equal(localStorage.getItem('anomalous_ai_start_recent'), '["private","say"]');

// --- the words in the box --------------------------------------------------------------------------
const draft = { text: '', filled: '', start: '', pictures: [], notes: [] };
assert.equal(fillDraft(draft, 'a barn', true), 'a barn');
assert.equal(fillDraft(draft, 'a lamp', true), 'a lamp', 'a ready sentence gives way to the next');
draft.text = 'my own words';
assert.ok(!holdsFilled(draft));
assert.equal(fillDraft(draft, 'an example', true), 'my own words', 'an example adds nothing to them');
assert.equal(fillDraft(draft, 'Fix it', false), 'my own words\nFix it', 'an ask goes under them');
assert.equal(ownWords(draft), 'my own words');
assert.equal(fillDraft(draft, 'Run it', false), 'my own words\nRun it', 'and only the ask is replaced');
draft.text = 'my own words\nRun it, but at night';
assert.equal(fillDraft(draft, 'Fix it', false), 'my own words\nRun it, but at night\nFix it', 'an ask changed by hand is the user\'s');

// --- what the task is made of ----------------------------------------------------------------------
const front = { path: 'workflows/barn.json', name: 'barn' };
const picture = { kind: 'pictures', id: 'output/a.png', label: 'a.png', attached: true };
const other = { kind: 'pictures', id: 'output/b.png', label: 'b.png', attached: true };
for (const id of ['say', 'plan', 'picture', 'change', 'upscale']) {
    const made = scenes.startTaskOf(id, 'words', { tab: front, refs: [picture] });
    assert.equal(made.switches.canvas, 'new', `${id}: on a new tab`);
    assert.ok(!made.about.some(item => item.type === 'canvas'), `${id}: not about the open canvas`);
}
for (const id of ['', 'run', 'error', 'again']) {
    const made = scenes.startTaskOf(id, 'words', { tab: front });
    assert.equal(made.switches.canvas, 'current', id);
    assert.deepEqual(made.about, [{ type: 'canvas', tab: front.path, label: 'barn' }]);
}
assert.deepEqual(scenes.startTaskOf('', 'words').about, [], 'an unsaved canvas has no file to name');
assert.equal(scenes.startTaskOf('plan', 'words').note, t('aiStartPlanNote'));
const long = 'draw her by the sea, '.repeat(9);
assert.equal(scenes.startTaskOf('', long).note, long, 'a name holds 80 characters: longer words reach the AI whole, as its first message');
assert.equal(scenes.startTaskOf('', 'draw her').note, '');
const changed = scenes.startTaskOf('picture', 'make it night', { refs: [picture, other] });
assert.deepEqual(changed.about, [{ type: 'image', image: 'output/a.png', label: 'a.png' }]);
assert.deepEqual(changed.refs, [other], 'the picture to change is handed over once');
const sealed = scenes.startTaskOf('picture', 'my secret', { secret: true, refs: [picture], tab: front });
assert.equal(sealed.switches.privacy, true);
assert.ok(!JSON.stringify([sealed.title, sealed.about]).match(/secret|a\.png/), 'a private task is named after neither the words nor the picture');
assert.match(sealed.note, /my secret/);
assert.deepEqual(sealed.refs, [picture]);
const model = { name: 'Barn', about: { type: 'model', model_id: 'loras:0:barn.safetensors', label: 'Barn' }, ref: { kind: 'models', id: 'loras:0:barn.safetensors', label: 'Barn' } };
const node12 = { name: '#12 KSampler', say: ' (node #12 KSampler)' };
const handed = scenes.startTaskOf('say', 'draw with it', { things: [model], tab: front });
assert.deepEqual([handed.about, handed.refs, handed.switches.canvas], [[model.about], [], 'new'], 'what was handed over is what the task is about');
assert.equal(scenes.startTaskOf('', 'explain', { things: [node12], tab: front }).title, 'explain (node #12 KSampler)', 'a node is named in the words');
const own = { name: 'Beta', ref: { kind: 'models', id: 'loras:0:beta.safetensors', label: 'Beta', attached: true } };
const noted = { ...model, ref: { ...model.ref, note: 'softly' } };
assert.deepEqual(scenes.startTaskOf('picture', 'words', { things: [own, noted], refs: [picture] }).refs, [own.ref, noted.ref], "the user's own models picked for it, and what they are for, reach the AI in the first message");
const quiet = scenes.startTaskOf('say', 'draw with it', { things: [model], secret: true });
assert.deepEqual([quiet.about, quiet.refs], [[], [model.ref]], 'in privacy mode it goes with the first message, which hides names');

// --- both languages ---------------------------------------------------------------------------------
for (const lang of ['zh', 'en']) {
    localStorage.setItem('anomalous_lang', lang);
    for (const id of [...scenes.EVERY_START, 'error', 'run', 'upscale', 'change', 'again', 'more', 'fix', 'explain']) {
        const start = scenes.startOf(id);
        const words = [start.name, ...scenes.startSentences(id), ...scenes.startSentences(id, { why: 'W', secret: false })];
        assert.ok(words.every(text => text && !/^(aiStart|aiCanvasWish|copilotWish)/.test(text)), `${lang} ${id}: ${words}`);
    }
}
console.log('ai_start_scenes: ok');
process.exit(0);

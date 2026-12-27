// The AI co-pilot's conversation (web/modules/copilot_events.js): a task's steps told as what a person
// follows, what the user owes now, what the AI is doing now, and every picture round by round.
import assert from 'node:assert/strict';
import { beatOf, needsAi, pictureCount, pictureRounds, saidByTurn, taskEvents, turnOf, unresolvedIds } from '../web/modules/copilot_events.js';

const NOW = 10_000;
const step = (id, extra = {}) => ({ id, tool: 'describe_canvas', kind: 'look', stage: 'canvas', ok: true, state: 'done', at: NOW - 50, results: [], ...extra });
const task = (steps, extra = {}) => ({ id: 't', title: 'T', started: NOW - 600, ended: null, waiting: false, steps, ...extra });
const image = name => ({ type: 'image', filename: name, subfolder: '', folder: 'output' });
const picks = (id, answers = {}) => step(id, { tool: 'show_panel', kind: 'panel', panel: { title: 'Pick', blocks: [
    { id: 'h', type: 'heading', text: 'Four drafts' },
    { id: 'pick', type: 'picks', question: 'Which one?', items: [{ id: 'p0', ...image('a.png') }, { id: 'p1', ...image('b.png') }] },
] }, answers });

// The user's words, the AI's words with pictures, a run.
const said = taskEvents(task([
    step('u1', { kind: 'user', tool: 'user_message', text: 'Make it bigger' }),
    step('r1', { kind: 'note', tool: 'report', text: 'Four drafts ready.', results: [image('a.png'), image('b.png'), image('a.png')] }),
    step('run1', { kind: 'run', tool: 'run_workflow', results: [image('c.png')] }),
]));
assert.deepEqual(said.map(event => event.type), ['you', 'ai', 'run']);
assert.equal(said[0].text, 'Make it bigger');
assert.equal(said[1].images.length, 2, 'a picture named twice shows once');
assert.equal(said[2].images[0].filename, 'c.png');

// A stretch of looking and changing the canvas is one line: what was added, changed and looked at.
const entries = new Map([
    ['e1', { detail: { changes: [{ kind: 'added', node: 'Upscale #12', type: 'ImageScaleBy' }, { kind: 'wired', node: 'Upscale #12', type: 'ImageScaleBy' }] } }],
    ['e2', { detail: { changes: [{ kind: 'changed', node: 'Size #4', type: 'EmptyLatentImage', widget: 'width', before: '512', after: '1024' }] } }],
]);
const worked = taskEvents(task([
    step('l1', { stage: 'model' }),
    step('c1', { kind: 'canvas', tool: 'add_node', summary: 'add_node: ImageScaleBy', results: [{ type: 'canvas', activity: 'e1' }] }),
    step('l2', { stage: 'canvas' }),
    step('c2', { kind: 'canvas', tool: 'set_values', results: [{ type: 'canvas', activity: 'e2' }] }),
    step('c3', { kind: 'canvas', tool: 'connect_nodes', ok: false, state: 'error', error: 'bad' }),
    step('u2', { kind: 'user', tool: 'user_message', text: 'ok' }),
]), entries);
assert.deepEqual(worked.map(event => event.type), ['work', 'you']);
const work = worked[0];
assert.deepEqual(work.added, [{ id: '12', type: 'ImageScaleBy', name: 'Upscale' }]);
assert.equal(work.changed, 1);
assert.equal(work.wired, 1);
assert.deepEqual(work.nodes.sort(), ['12', '4']);
assert.deepEqual(work.looks, ['model', 'canvas']);
assert.deepEqual(work.templates, []);

// One of ComfyUI's templates opened: the stretch names it once, however often it was opened.
const template = { type: 'template', name: 'image_qwen', title: { en: 'Qwen Image', zh: '千问图像' }, thumb: '/t' };
const opened = taskEvents(task([
    step('o1', { kind: 'canvas', tool: 'open_workflow', summary: 'open_workflow: official:image_qwen', results: [template] }),
    step('o2', { kind: 'canvas', tool: 'open_workflow', summary: 'open_workflow: official:image_qwen', results: [template] }),
    step('o3', { kind: 'canvas', tool: 'open_workflow', ok: false, state: 'error', results: [{ ...template, name: 'other' }] }),
]));
assert.deepEqual(opened[0].templates.map(item => item.name), ['image_qwen'], 'once, and not one that failed to open');
assert.deepEqual(work.failed.map(item => item.id), ['c3'], 'a failure nothing made good stays');

// Without the entries yet, a node's name comes from the step's own words.
const early = taskEvents(task([step('c1', { kind: 'canvas', tool: 'add_node', summary: 'add_node: ImageScaleBy', results: [{ type: 'canvas', activity: 'e1' }] })]));
assert.equal(early[0].added[0].name, 'ImageScaleBy');

// Only looking is a quieter line of its own.
assert.equal(taskEvents(task([step('l1')]))[0].type, 'looked');

// The cards the AI read: each once, a pack only looked through unless one of its cards was read, and before a run all read so far.
const card = (id, skill) => step(id, { kind: 'skill', tool: 'use_skill', skill, title: { zh: skill, en: skill } });
const read = event => event.read.map(item => `${item.id} ${item.skill}`);
const carded = taskEvents(task([
    card('s1', 'card:light'), card('s2', 'pack:notes'), card('s3', 'pack:notes:hands'), card('s4', 'cards'), step('old', { kind: 'skill', tool: 'use_skill' }),
    step('r1', { kind: 'run', tool: 'run_workflow', state: 'done', results: [{ type: 'image', filename: 'a.png' }] }),
    card('s5', 'pack:notes/G10'), card('s6', 'card:light'),
    step('r2', { kind: 'run', tool: 'run_workflow', state: 'done', results: [{ type: 'image', filename: 'b.png' }] }),
]));
assert.deepEqual(carded.map(event => event.type), ['looked', 'run', 'looked', 'run']);
assert.deepEqual([carded[0].looks, read(carded[0])], [[], ['s1 card:light', 's3 pack:notes:hands']]);
assert.deepEqual(read(carded[1]), read(carded[0]));
assert.deepEqual(read(carded[2]), ['s5 pack:notes/G10', 's6 card:light']);
assert.deepEqual(read(carded[3]), ['s6 card:light', 's5 pack:notes/G10']);

// A failure later made good is not one.
assert.deepEqual([...unresolvedIds([step('a', { tool: 'set_prompt', ok: false, state: 'error' }), step('b', { tool: 'set_prompt' })])], []);

// Pictures shown and then picked among stand once, in the pick.
const twice = taskEvents(task([step('r1', { kind: 'note', tool: 'report', text: 'Pick one', results: [image('a.png'), image('b.png')] }), step('l9'), picks('p1')]));
assert.ok(twice[0].picturesBelow);
const other = taskEvents(task([step('r1', { kind: 'note', tool: 'report', text: 'Look', results: [image('z.png')] }), picks('p1')]));
assert.ok(!other[0].picturesBelow, 'other pictures stay where they were shown');
assert.equal(taskEvents(task([step('u', { kind: 'user', tool: 'user_privacy', privacy: true })]))[0].type, 'mark');
assert.equal(taskEvents(task([step('u', { kind: 'user', tool: 'user_pictures', results: [image('q.png')] })]))[0].type, 'you');

// A question without an id (a damaged record) cannot be answered: it waits for nobody.
assert.equal(turnOf(task([step('p9', { tool: 'show_panel', kind: 'panel', panel: { title: 'x', blocks: [{ type: 'choices', options: [] }] }, answers: {} })])), null);

// The same switch flipped again and again is one line: the latest, and how many times.
const flips = taskEvents(task([true, false, true, false].map((on, at) => step(`v${at}`, { kind: 'user', tool: 'user_privacy', privacy: on }))));
assert.equal(flips.length, 1);
assert.equal(flips[0].times, 4);
assert.equal(flips[0].step.privacy, false);

// Panels: with a question it is an ask, without one a card to look at.
const asked = taskEvents(task([picks('p1'), step('s1', { tool: 'show_panel', kind: 'panel', panel: { title: 'Plan', blocks: [{ id: 't', type: 'table', rows: [] }] } })]));
assert.deepEqual(asked.map(event => event.type), ['ask', 'show']);
assert.equal(asked[0].asks[0].id, 'pick');

// What the user owes: a gate first, then the oldest open question; none once answered, ended or halted.
const gate = step('g1', { kind: 'run', tool: 'run_workflow', state: 'asking', gate: { gate: 'gpu', lines: [] } });
assert.equal(turnOf(task([picks('p1')])).block.id, 'pick');
assert.equal(turnOf(task([picks('p1'), gate])).type, 'gate');
assert.equal(turnOf(task([picks('p1', { pick: { choice: ['p0'] } })])), null);
assert.equal(turnOf(task([picks('p1')], { ended: NOW })), null);
assert.equal(turnOf(task([picks('p1'), step('h', { kind: 'user', tool: 'user_halt', pause: true })])), null);
assert.equal(taskEvents(task([gate]))[0].type, 'gate', 'a waiting gate is its own event');

// A report on just what the runs over it made keeps its words; the best of them, or others, are shown.
const run = (id, ...names) => step(id, { kind: 'run', tool: 'run_workflow', results: names.map(image) });
const report = (...names) => step('r1', { kind: 'note', tool: 'report', text: 'Done', results: names.map(image) });
const shownBy = (...steps) => taskEvents(task(steps)).find(event => event.type === 'ai').images.map(item => item.filename).join('');
assert.equal(shownBy(run('a', 'a'), step('l1'), run('b', 'b'), report('b', 'a')), '');
assert.equal(shownBy(run('a', 'a', 'b'), report('b')), 'b');
assert.equal(shownBy(run('a', 'a'), step('u', { kind: 'user', tool: 'user_message', text: 'Again?' }), report('a')), 'a', 'made before the user spoke: shown again');

// The bar under the talk says the question whose turn it is: not said twice, unless there is more to it up there.
const asking = (id, type, extra = []) => step(id, { tool: 'ask_user', kind: 'panel', panel: { title: 'Which mood…', blocks: [...extra, { id: 'q', type, question: 'Which mood do you like?' }] } });
const left = (...steps) => { const all = task(steps); return taskEvents(all).filter(event => !saidByTurn(event, turnOf(all))).map(event => event.key).join(' '); };
assert.equal(left(run('a', 'a'), asking('p1', 'choices')), 'run:a');
assert.equal(left(asking('p1', 'choices'), asking('p2', 'input')), 'panel:p2', 'one at a time: the other keeps its line');
assert.equal(left(asking('p1', 'choices', [{ type: 'text', text: 'Why' }])), 'panel:p1');
assert.equal(left(picks('p1')), 'panel:p1');
assert.equal(left(gate), '');

// The beat: what the AI is doing now.
assert.equal(beatOf(task([step('u', { kind: 'user', tool: 'user_message' })], { waiting: true }), NOW).kind, 'waiting');
const running = beatOf(task([step('run', { kind: 'run', tool: 'run_workflow', state: 'running', at: NOW - 42, progress: { state: 'running', percent: 40 } })]), NOW);
assert.equal(running.kind, 'run');
assert.equal(running.seconds, 42);
assert.ok(running.busy);
assert.equal(running.progress.percent, 40);
assert.equal(beatOf(task([gate]), NOW).kind, 'gate');
assert.equal(beatOf(task([step('a')], { ended: NOW }), NOW).kind, 'done');

// Who needs an AI brought: a new task, a finished one written to again, one whose AI has long been quiet.
assert.equal(beatOf(task([step('a')], { waiting: true, client: 'Claude' }), NOW).kind, 'waiting');
assert.ok(needsAi(task([step('a')], { waiting: true, client: 'Claude' }), NOW));
assert.deepEqual([needsAi(task([step('a', { at: NOW - 300 })]), NOW), needsAi(task([step('a', { at: NOW - 900 })], { started: NOW - 1000 }), NOW)], [false, true]);
assert.equal(needsAi(task([step('a', { at: NOW - 900 })], { ended: NOW - 900 }), NOW), false);

// The run over and the AI called back by its app: said so, nobody to bring, until it is there or its time is up.
const over = extra => task([step('r', { kind: 'run', tool: 'run_workflow', state: 'done', at: NOW - 1200, ms: 1195000, woken: NOW - 5, ...extra })], { started: NOW - 1300 });
assert.deepEqual([beatOf(over(), NOW).kind, needsAi(over(), NOW)], ['waking', false]);
assert.deepEqual([beatOf(over({ told: true }), NOW).kind, beatOf(over({ woken: undefined }), NOW).kind, beatOf(over({ woken: NOW - 600 }), NOW).kind], ['idle', 'idle', 'idle']);
assert.equal(beatOf(task([step('r', { kind: 'run', tool: 'run_workflow', state: 'running', at: NOW - 40, listening: 1 })]), NOW).kind, 'run');
// Nobody brings it back: the user is to tell it, at once and not after two minutes of "thinking"; not while its call still hears of it.
const unheard = extra => over({ woken: undefined, call_ai: true, at: NOW - 100, ms: 90000, ...extra });
assert.deepEqual([beatOf(unheard(), NOW).kind, needsAi(unheard(), NOW), beatOf(unheard({ ms: 98000 }), NOW).kind], ['ran', false, 'thinking']);
assert.deepEqual([beatOf(unheard({ at: NOW - 3000 }), NOW).kind, needsAi(unheard({ at: NOW - 3000 }), NOW)], ['ran', true]);

// Every picture, newest round first.
const rounds = pictureRounds(task([
    step('run1', { kind: 'run', tool: 'run_workflow', at: 1, results: [image('a.png'), image('b.png')] }),
    step('l1'),
    step('run2', { kind: 'run', tool: 'run_workflow', at: 2, results: [image('c.png')] }),
    step('r1', { kind: 'note', tool: 'report', at: 3, results: [image('a.png')] }),
]));
assert.deepEqual(rounds.map(round => round.key), ['r1', 'run2', 'run1']);
assert.equal(pictureCount(task(rounds.map(round => round.step))), 3, 'a picture shown again counts once');

// Words kept in both languages are said in the page's one.
import('../web/modules/copilot_events.js').then(({ oneLanguage }) => {
    assert.equal(oneLanguage('ComfyUI 运行出错 / The run failed', 'zh'), 'ComfyUI 运行出错');
    assert.equal(oneLanguage('ComfyUI 运行出错 / The run failed', 'en'), 'The run failed');
    assert.equal(oneLanguage('a / b', 'zh'), 'a / b', 'no Chinese side: as it is');
    assert.equal(oneLanguage('Unknown arguments', 'zh'), 'Unknown arguments');
    console.log('copilot events: ok');
});

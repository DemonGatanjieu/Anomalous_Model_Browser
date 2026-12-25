// node tests/recipe_versions.mjs — a workflow's kept versions as states and what each change changed, for the 版本
// page (recipe_versions.js): when a state came to be and why is on the version kept just before it; nodes put in,
// taken out and rewired beside the values, inside a subgraph too; a fix at a node not here said from its own note.
import assert from 'node:assert/strict';
import { backNotes, versionChanges, versionStates } from '../web/modules/recipe_versions.js';
import { readWhole } from '../web/modules/save_back_changes.js';

// the states: each kept version is the card as it was before a change
const card = { name: 'now', updated_timestamp: 900, timestamp: 900 };
const fix = { kind: 'model_fix', fixes: [{ from: 'old.safetensors', to: 'new.safetensors' }], presets: 2 };
const history = [
    { version: 'b.json', timestamp: 500, archived_at: 800, reason: fix },
    { version: 'a.json', timestamp: 100, archived_at: 500, reason: { kind: 'workflow', fixes: [], presets: 0 } },
];
const states = versionStates(card, history, new Map([['a.json', { name: 'a' }], ['b.json', null]]));
assert.deepEqual(states.map(state => [state.version, state.time, state.cause?.kind, state.reason?.kind]), [
    [null, 800, 'model_fix', undefined], // the fix made it, when the version before was kept
    ['b.json', 500, 'workflow', 'model_fix'],
    ['a.json', 100, undefined, 'workflow'], // the oldest: when it was saved
]);
assert.deepEqual(states.map(state => state.data), [card, null, { name: 'a' }], 'null: it cannot be read');
assert.equal(states[0].before.version, 'b.json');
assert.equal(versionStates(card, [], undefined)[0].time, 900);
assert.equal(versionStates(card, [{ version: 'x.json' }])[1].data, undefined, 'not read yet');

// what a change changed
const node = (id, type, widgets = {}, link = null) => ({
    id, type, title: type, mode: 0, inputs: [{ name: 'in', link }], widgets: Object.entries(widgets).map(([name, value]) => ({ name, value })),
});
const read = (...nodes) => readWhole({ links: { 1: [1, 1, 0, 2, 0], 2: [2, 3, 0, 2, 0] }, _nodes: nodes });
const base = [node(1, 'UNETLoader', { unet_name: 'anima.safetensors' }), node(2, 'KSampler', { seed: 1, steps: 35 }, 1)];
const changes = (was, now, cause) => versionChanges(read(...was), read(...now), (on, name) => name, cause);
assert.deepEqual(changes(base, base), []);
const more = [base[0], node(2, 'KSampler', { seed: 1, steps: 28 }, 2), node(3, 'LoraLoaderModelOnly', { lora_name: 'ink.safetensors' }), node(4, 'PreviewImage')];
const added = changes(base, more);
assert.deepEqual(added.map(change => change.kind), ['value', 'added'], 'a node put between is no other wiring too');
assert.deepEqual(added[1].nodes.map(item => item.file), ['ink.safetensors', undefined], 'a loader is known by its model');
assert.equal(added[1].nodes.length, 2);
assert.deepEqual(changes(more, base).map(change => change.kind), ['value', 'removed']);
assert.deepEqual(changes(base, [base[0], node(2, 'KSampler', { seed: 1, steps: 35 }, 2)]), [{ kind: 'wiring' }]);
const words = text => [node(5, 'CLIPTextEncode', { text })];
assert.deepEqual(changes(words('a, b, c'), words('a, b, d')).map(({ kind, was, now }) => [kind, was, now]), [['text', 'a, b, c', 'a, b, d']], 'both texts, to say which words');

// inside a subgraph: another value, and a node put in
const packed = (steps, ...more) => readWhole({ links: {}, _nodes: [node(1, 'pack')], subgraphs: new Map([['pack', { name: '采样', links: {}, _nodes: [node(2, 'KSampler', { seed: 1, steps }), ...more] }]]) });
assert.deepEqual(versionChanges(packed(20), packed(30), (on, name) => name).map(({ kind, from, to }) => [kind, from, to]), [['value', '20', '30']]);
assert.deepEqual(versionChanges(packed(20), packed(20, node(4, 'PreviewImage'))).map(change => change.kind), ['added']);

// a fix at a node this computer lacks shows nothing here: said from its note; one seen is not said twice
assert.deepEqual(changes(base, base, fix), [{ kind: 'model', label: '', from: 'old.safetensors', to: 'new.safetensors' }]);
const fixed = [node(1, 'UNETLoader', { unet_name: 'new.safetensors' }), base[1]];
assert.equal(changes(base, fixed, fix).length, 1);
const moved = { kind: 'model_fix', fixes: [{ from: 'old.safetensors', to: 'anima/old.safetensors' }] };
assert.deepEqual(changes(base, base, moved).map(change => [change.kind, change.how]), [['place', 'folder']], 'a fix that only followed a moved file');

// before putting one back: only a file's place differs, and what is not found here
const at = (value, currentAvailability) => ({ saved_value: value, currentAvailability });
const back = changes(base, base, { kind: 'model_fix', fixes: [{ from: 'anima/old.safetensors', to: 'old.safetensors' }] });
assert.deepEqual(backNotes(back, [at('old.safetensors', 'missing'), at('vae.safetensors', 'available')]), { onlyPlace: true, moved: ['old.safetensors'], missing: [] });
assert.deepEqual(backNotes(added, [at('x.safetensors', 'missing'), at('vae.safetensors', 'missing'), at('y.safetensors')], [at('vae.safetensors', 'missing')]),
    { onlyPlace: false, moved: [], missing: ['x.safetensors'] }, 'not what the workflow lacks now too, nor what was not looked for yet');
assert.deepEqual(backNotes([], []), { onlyPlace: false, moved: [], missing: [] });
console.log('recipe_versions: ok');

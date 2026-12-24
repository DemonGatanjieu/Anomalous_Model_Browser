import assert from 'node:assert/strict';
import {
    appliedState, applyParameterChanges, bySlot, closestSet, describeSet, groupBySet, isAppliedEntry, loadParameterSets, loadSetPictures, parameterRows,
    realDifferences, rememberApplied, restoreApplied, slotRank, swappable,
} from '../web/modules/node_parameter_sets.js';

// what changes and why the rest stays, as "Apply" takes it
const parameterChanges = (node, values) => parameterRows(node, values).filter(row => row.status !== 'same')
    .map(({ status, ...row }) => ({ ...row, keep: status === 'change' ? '' : status }));

// Both sources, with the same values saved in a material and in a recipe parameter set.
const shared = [123, 'fixed', 30, 5.5, 'euler', 'karras', 1];
const asked = [];
globalThis.fetch = async (url) => ({
    ok: true,
    json: async () => (asked.push(String(url)), String(url).includes('/parameter_pictures')
        ? { pictures: { ['a'.repeat(64)]: { count: 2, newest: { filename: 'p.png', subfolder: '' } } } }
        : String(url).includes('/materials/')
        ? { materials: [
            { name: 'Slow', filename: 'm.json', timestamp: 10, origin: 'generated_image', source_image: { filename: 'kept.png', subfolder: '' }, preview: 'preview-1.webp',
                blocks: [{ title: 'KSampler', widgets_values: shared }] },
            { name: 'Fast', timestamp: 30, blocks: [{ title: 'KSampler', widgets_values: [1, 'fixed', 8, 2, 'lcm', 'sgm_uniform', 1] }] },
        ] }
        : { groups: [
            { recipe_filename: 'r.json', recipe_name: 'Portrait', notebooks: [{ name: 'Slow set', filename: 'params_1.json', signature: 'a'.repeat(64), timestamp: 20, nodes: [{ title: 'KSampler', widgets_values: shared }] }] },
            { recipe_filename: 'unbound', notebooks: [{ name: 'Loose', timestamp: 99, nodes: [{ widgets_values: [9] }] }] },
            { recipe_filename: 'gone.json', recipe_name: 'gone.json', notebooks: [{ name: 'Old', timestamp: 98, nodes: [{ widgets_values: [8] }] }] },
        ] }),
});

{
    const entries = await loadParameterSets('KSampler');
    assert.deepEqual(entries.map(entry => entry.name), ['Fast', 'Slow']);
    assert.deepEqual(entries[1].sources.map(source => [source.kind, source.label]), [['material', 'Slow'], ['recipe', 'Portrait']]);
    assert.equal(entries[1].timestamp, 20);
    assert.deepEqual(entries[1].places, [{ title: 'KSampler', nodeId: null }, { title: 'KSampler', nodeId: null }]); // the nodes both came from
    // Where each came from: the kept picture and its saved preview, the recipe's set file and signature.
    const [kept, set] = entries[1].sources;
    assert.deepEqual([kept.origin, kept.image, kept.preview], ['generated_image', { filename: 'kept.png', subfolder: '' }, '/anomalous/material_asset?filename=m.json&asset=preview-1.webp']);
    assert.deepEqual([set.recipeFile, set.setFile, set.setName, set.signature], ['r.json', 'params_1.json', 'Slow set', 'a'.repeat(64)]);
    assert.equal(entries[0].sources[0].image, null);
    // The pictures made with the sets' values: one request for all of them.
    const pictures = await loadSetPictures(entries);
    assert.equal(pictures['a'.repeat(64)].count, 2);
    assert.equal(asked.filter(url => url.includes('/parameter_pictures')).length, 1);
    assert.deepEqual(await loadSetPictures([entries[0]]), {}); // no recipe set, nothing asked
}

// A combo's values are kept by box name: they go where the node has those boxes, and one that holds none of them is no entry.
{
    const before = globalThis.fetch;
    globalThis.fetch = async url => ({ ok: true, json: async () => (String(url).includes('/notebooks/') ? { combos: [
        { name: 'Night', filename: 'n.json', timestamp: 50, image: { filename: 'c.png', subfolder: '' }, nodes: [{ title: 'Second', role: 'negative', values: { cfg: 4, steps: 12 } }] },
        { name: 'Other', filename: 'o.json', timestamp: 60, nodes: [{ title: '', role: '', values: { strength: 1 } }] },
    ] } : {}) });
    const entries = await loadParameterSets('KSampler', { boxes: ['seed', 'steps', 'cfg'] });
    assert.deepEqual(entries.map(entry => [entry.name, entry.role, entry.values]), [['Night · Second', 'negative', [undefined, 12, 4]]]);
    assert.deepEqual(entries[0].sources, [{ kind: 'combo', label: 'Night', filename: 'n.json', timestamp: 50, image: { filename: 'c.png', subfolder: '' } }]);
    globalThis.fetch = before;
}

// What would change: seeds, model files and missing choices stay.
const widget = (name, value, values) => ({ name, value, ...(values ? { options: { values } } : {}) });
function sampler() {
    return {
        id: 3, type: 'KSampler',
        widgets: [widget('seed', 5), widget('control_after_generate', 'fixed', ['fixed', 'randomize']), widget('steps', 20),
            widget('cfg', 7), widget('sampler_name', 'euler', ['euler', 'dpmpp_2m']), widget('scheduler', 'normal', ['normal', 'karras']), widget('denoise', 1)],
    };
}
{
    const node = sampler();
    const changes = parameterChanges(node, [123, 'randomize', 30, 5.5, 'euler', 'beta57', 1]);
    assert.deepEqual(changes.map(c => [c.label, c.from, c.to, c.keep]), [
        ['seed', 5, 123, 'seed'], ['control_after_generate', 'fixed', 'randomize', 'seed'], ['steps', 20, 30, ''], ['cfg', 7, 5.5, ''], ['scheduler', 'normal', 'beta57', 'missing'],
    ]);
    const loader = { id: 4, type: 'CheckpointLoaderSimple', widgets: [widget('ckpt_name', 'a.safetensors', ['a.safetensors', 'b.safetensors'])] };
    assert.equal(parameterChanges(loader, ['b.safetensors'])[0].keep, 'model');
    assert.deepEqual(parameterChanges(node, ['not a number', 'fixed', 20]), []); // a value of another type is not this input
    // Every value, the equal ones too, for "show all" and the side-by-side table.
    assert.deepEqual(parameterRows(node, [5, 'fixed', 30, 7, 'dpmpp_2m']).map(row => [row.label, row.status]),
        [['seed', 'same'], ['control_after_generate', 'same'], ['steps', 'change'], ['cfg', 'same'], ['sampler_name', 'change']]);
}

// Applying writes only the changes that are made, as one undoable step.
{
    const node = sampler();
    node.widgets_values = node.widgets.map(w => w.value);
    const graph = { getNodeById: id => (id === 3 ? node : null), beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
    const app = { graph, canvas: { setDirty() {} } };
    const result = applyParameterChanges(app, node, parameterChanges(node, [123, 'fixed', 30, 5.5, 'euler', 'beta57', 1]));
    assert.deepEqual(node.widgets.map(w => w.value), [5, 'fixed', 30, 5.5, 'euler', 'normal', 1]);
    result.undo();
    assert.deepEqual(node.widgets.map(w => w.value), [5, 'fixed', 20, 7, 'euler', 'normal', 1]);
}

// What was last put into a node, per workflow and node; what changed since; undone, forgotten.
{
    const saved = new Map();
    globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, String(value)) };
    const app = { extensionManager: { workflow: { activeWorkflow: { key: 'workflows/a.json' } } } };
    const node = sampler();
    const entry = { name: 'Slow', values: [123, 'fixed', 30, 5.5, 'euler', 'normal', 1] };
    const rows = parameterRows(node, entry.values);
    assert.equal(appliedState(app, node), null);
    const previous = rememberApplied(app, node, entry, rows, 1000);
    assert.equal(previous, null);
    for (const change of parameterChanges(node, entry.values).filter(change => !change.keep)) node.widgets[change.index].value = change.to;
    assert.deepEqual(appliedState(app, node).changed, []);
    assert.equal(isAppliedEntry(entry, appliedState(app, node).record), true);
    assert.equal(isAppliedEntry({ ...entry, values: [123, 'fixed', 31] }, appliedState(app, node).record), false);
    node.widgets[3].value = 6; // cfg by hand
    assert.deepEqual(appliedState(app, node).changed.map(change => [change.label, change.from, change.to]), [['cfg', 5.5, 6]]);
    const other = { ...sampler(), id: 9 };
    assert.equal(appliedState(app, other), null); // another node
    app.extensionManager.workflow.activeWorkflow.key = 'workflows/b.json';
    assert.equal(appliedState(app, node), null); // another workflow
    app.extensionManager.workflow.activeWorkflow.key = 'workflows/a.json';
    node.widgets[2].value = 20; // steps and cfg back as before: nothing it changed is left
    node.widgets[3].value = 7;
    assert.equal(appliedState(app, node), null);
    restoreApplied(app, node, previous); // undone: forgotten
    assert.equal(JSON.parse(saved.get('anomalous_applied_sets'))['workflows/a.json||3'], undefined);
}

// Without a record: the set the values are now, or the closest one.
{
    const node = sampler();
    const now = node.widgets.map(w => w.value);
    const entries = [
        { name: 'Far', values: [1, 'fixed', 40, 2, 'dpmpp_2m', 'karras', 0.5] },
        { name: 'Near', values: [1, 'fixed', 20, 7.5, 'euler', 'normal', 1] },
        { name: 'Same', values: now },
        { name: 'Same too', values: [...now] },
    ];
    assert.deepEqual([closestSet(node, entries).entry.name, closestSet(node, entries).others], ['Same', 1]);
    const near = closestSet(node, entries.slice(0, 2));
    assert.deepEqual([near.entry.name, near.changes.map(change => change.label)], ['Near', ['cfg']]);
    assert.equal(closestSet(node, entries.slice(0, 1)), null); // too far to speak of
}

// Another model is never "the same": every other value equal, the model file not, is a difference shown.
{
    const loader = () => ({ id: 7, type: 'UNETLoader', title: '后半段和放大的模型',
        widgets: [widget('unet_name', 'Anima\\realskin_13.safetensors'), widget('weight_dtype', 'default', ['default', 'fp8_e4m3fn'])] });
    const node = loader();
    const other = { name: '底图模型', places: [{ title: '前 21 步的模型', nodeId: 3 }], sources: [], values: ['Anima\\harem_15.safetensors', 'default'] };
    const rows = parameterRows(node, other.values);
    assert.deepEqual(rows.map(row => row.status), ['model', 'same']);
    assert.deepEqual(realDifferences(rows).map(row => row.label), ['unet_name']);
    assert.equal(closestSet(node, [other]), null);
    // The same model too: now it matches.
    const mine = { name: '我的', places: [{ title: '后半段和放大的模型', nodeId: 7 }], sources: [], values: ['Anima\\realskin_13.safetensors', 'default'] };
    const match = closestSet(node, [other, mine]);
    assert.deepEqual([match.entry.name, match.models.length, match.changes.length], ['我的', 0, 0]);
}

// Several nodes of one type: the sets saved from a node in this one's place come first.
{
    const place = { type: 'UNETLoader', title: '后半段和放大的模型', id: 7, role: '', workflow: 'workflows/两段放大.json' };
    const entry = (name, places, sources = []) => ({ name, places, sources, values: [] });
    const first = entry('一阶段', [{ title: '前 21 步的模型', nodeId: 3 }]);
    const plain = entry('没标题', [{ title: '', nodeId: null }]);
    const titled = entry('同标题', [{ title: '后半段和放大的模型', nodeId: 12 }]);
    const sameId = entry('同工作流同 ID', [{ title: 'UNETLoader', nodeId: 7 }], [{ kind: 'recipe', recipeFile: '两段放大.json' }]);
    const otherId = entry('别的工作流同 ID', [{ title: 'UNETLoader', nodeId: 7 }], [{ kind: 'recipe', recipeFile: '别的.json' }]);
    assert.deepEqual([first, plain, titled, sameId, otherId].map(one => slotRank(place, one)), [0, 1, 3, 3, 1]);
    assert.deepEqual(bySlot(place, [first, plain, titled, otherId]).map(one => one.name), ['同标题', '没标题', '别的工作流同 ID', '一阶段']);
    // Prompts: the same role before the other.
    const prompt = { type: 'CLIPTextEncode', title: 'CLIPTextEncode', id: 2, role: 'negative', workflow: '' };
    assert.deepEqual([slotRank(prompt, { ...plain, role: 'negative' }), slotRank(prompt, { ...plain, role: 'positive' }), slotRank(prompt, plain)], [2, 0, 1]);
    // Of two sets the same distance away, the one from this node's place is the closest.
    const node = { id: 7, type: 'CustomSampler', title: '后半段', widgets: [widget('steps', 20), widget('cfg', 7)] };
    const here = { type: 'KSampler', title: '后半段', id: 7, role: '', workflow: '' };
    const sets = [
        { name: '前半段', places: [{ title: '前半段' }], sources: [], values: [20, 6] },
        { name: '后半段', places: [{ title: '后半段' }], sources: [], values: [20, 5] },
    ];
    assert.equal(closestSet(node, sets, 3, here).entry.name, '后半段');
    assert.equal(closestSet(node, sets).entry.name, '前半段'); // no place given: the first of the nearest
}

{
    // The same text from a picture and from a workflow: the role of whichever knows it.
    const text = ['low quality'];
    globalThis.fetch = async url => ({ ok: true, json: async () => (String(url).includes('/materials/')
        ? { materials: [{ name: 'Picture', timestamp: 5, blocks: [{ title: 'Prompt', role: 'unknown', widgets_values: text }] }] }
        : String(url).includes('/parameters/')
            ? { groups: [{ recipe_filename: 'r.json', recipe_name: 'Portrait', notebooks: [{ name: 'Set', timestamp: 4, nodes: [{ role: 'negative', widgets_values: text }] }] }] }
            : { combos: [] }) });
    const [entry] = await loadParameterSets('CLIPTextEncode');
    assert.deepEqual([entry.role, entry.sources.length], ['negative', 2]);
}

{
    // One workflow set with two loaders is one card: the one in this node's place, the other below it.
    const set = { kind: 'recipe', setFile: 'two-pass.json' };
    const back = { name: 'Two pass · 后半段', places: [{ title: '后半段' }], sources: [set], values: ['b'] };
    const front = { name: 'Two pass · 前半段', places: [{ title: '前半段' }], sources: [set], values: ['a'] };
    const saved = { name: 'Mine', places: [{ title: '' }], sources: [{ kind: 'material', filename: 'mine.json' }], values: ['c'] };
    let cards = groupBySet([back, saved, front]);
    assert.deepEqual(cards.map(card => [card.entry.name, card.alternates.map(one => one.title)]), [['Two pass · 后半段', ['前半段']], ['Mine', []]]);
    // An alternate saved somewhere else too keeps a card of its own for that other source.
    front.sources = [set, { kind: 'material', filename: 'also.json' }];
    front.places = [{ title: '前半段' }, { title: '' }];
    cards = groupBySet([back, front]);
    assert.deepEqual(cards.map(card => [card.entry.name, card.alternates.length]), [['Two pass · 后半段', 1], ['Two pass · 前半段', 0]]);
    assert.equal(cards[0].alternates[0].kind, 'recipe');

    // Another model can be put in only when the node's drop-down holds it.
    const loader = { widgets: [{ name: 'unet_name', value: 'a.safetensors', options: { values: ['a.safetensors', 'b.safetensors'] } }] };
    assert.equal(swappable(loader, { index: 0, status: 'model', to: 'b.safetensors' }), true);
    assert.equal(swappable(loader, { index: 0, status: 'model', to: 'gone.safetensors' }), false);
    assert.equal(swappable(loader, { index: 0, status: 'change', to: 'b.safetensors' }), false);
}

// The conclusion and writes come from the same differences, with seeds excluded.
{
    const models = [
        ['a', 'Ink', '1.3', 'Anima'], ['b', 'Ink', '1.5', 'Anima'],
        ['c', 'Paint', '1', 'Anima'], ['d', 'Paper', '1', 'SDXL'],
    ].map(([id, name, version_name, base]) => ({ filename: id + '.safetensors', name, version_name, base }));
    const index = { byPath: new Map(models.map(m => [m.filename, m])) };
    const node = { type: 'Loader', widgets: [
        widget('model', models[0].filename, models.map(m => m.filename)), widget('steps', 35), widget('cfg', 7),
        widget('seed', 13), widget('mode', 'on', ['on', 'off']),
    ] };
    const plan = (model, steps = 35, cfg = 7, mode = 'on') => describeSet(node,
        parameterRows(node, [model + '.safetensors', steps, cfg, 999, mode]), index);
    const writes = descriptor => descriptor.actions.map(a => [a.label, a.rows.map(r => r.index)]);
    assert.equal(plan('a').conclusion, '和当前完全一样');
    assert.deepEqual(writes(plan('a')), []);
    assert.equal(plan('b').conclusion, '仅模型版本不同');
    assert.equal(plan('c').conclusion, '仅模型不同（同 Anima 底模）');
    assert.equal(plan('d').conclusion, '跨底模（Anima → SDXL）');
    assert.equal(plan('d', 28).conclusion, '跨底模（Anima → SDXL），另改 1 项参数');
    assert.equal(plan('c', 28).conclusion, '换了模型（同 Anima 底模），另改 1 项参数');
    assert.equal(plan('a', 28, 5).conclusion, '改了 2 项参数（步数、CFG）');
    assert.equal(plan('gone').conclusion, '仅模型不同 · 本机未安装');
    assert.deepEqual(writes(plan('b')), [['换上这个模型', [0]]]);
    assert.deepEqual(writes(plan('gone')), [['本机缺少此模型', []]]);
    assert.deepEqual(writes(plan('c', 28)), [['套用这 1 项参数', [1]], ['只换模型', [0]]]);
    assert.deepEqual(writes(plan('gone', 28)), [['套用这 1 项参数', [1]]]);
    assert.deepEqual(writes(plan('a', 35, 7, 'absent')), [['本机缺少此选项', []]]);
    // Some custom nodes compute their native choices from the live widget and node.
    const choices = node.widgets[0].options.values;
    node.widgets[0].options.values = (live, owner) => owner === node && live === node.widgets[0] ? choices : [];
    const action = plan('b').actions[0];
    assert.equal(action.rows.length, 1);
    const graph = { getNodeById: () => node };
    const result = applyParameterChanges({ graph }, node, action.rows);
    assert.equal(node.widgets[0].value, 'b.safetensors');
    result.undo();
    assert.equal(node.widgets[0].value, 'a.safetensors');
    assert.deepEqual(writes(plan('a', 28)), [['套用这 1 项', [1]]]);
}

console.log('node parameter sets: merged sources, kept values, undoable apply, last applied, one card per set OK');

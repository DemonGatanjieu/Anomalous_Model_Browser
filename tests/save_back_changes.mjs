// node tests/save_back_changes.mjs — what a canvas has unlike the saved workflow it came from
// (save_back_changes.js): one model put in two nodes and a LoRA row's switch said once with every place they are
// at; a node added is nothing a preset can hold; a value shown on the subgraph's box is not said twice; a file that
// only moved is no change. One change put back leaves the others, and a model swapped at the other nodes that still
// use the old one. And a preset opened (recipe_actions.js: workflowWithValues, and on the canvas) gives its values and
// its switched-off nodes, inside a subgraph too, the seeds left out of all comparing; the workflow a preset's
// changed nodes go to keeps its own values (save_back.js keepingValues).
import assert from 'node:assert/strict';
import './load_order/page.mjs';

const host = {};
globalThis.__loadOrderStand = host;
const { readWhole, wholeChanges, sameModelElsewhere, putInPlace, valuesMark } = await import('../web/modules/save_back_changes.js');
const { applyRecipeParametersToCanvas, workflowWithValues } = await import('../web/modules/recipe_actions.js');
const { keepingValues } = await import('../web/modules/save_back.js');

const widget = (name, value) => ({ name, value });
const node = (id, type, widgets, mode = 0) => ({ id, type, title: type, mode, inputs: [], widgets, widgets_values: widgets.map(item => item.value) });

function graph({ nodes, inner = {} }) {
    const made = { extra: {}, _nodes: nodes, links: new Map(), getNodeById: id => nodes.find(item => item.id === id) || null };
    for (const item of nodes) item.graph = made;
    made.subgraphs = new Map(Object.entries(inner).map(([id, list]) => [id, graph({ nodes: list })]));
    return made;
}

const canvas = () => graph({
    nodes: [
        node(1, 'UNETLoader', [widget('unet_name', 'a.safetensors')]),
        node(2, 'UNETLoader', [widget('unet_name', 'a.safetensors')]),
        node(3, 'KSampler', [widget('seed', 1), widget('control_after_generate', 'randomize'), widget('steps', 20), widget('cfg', 5)]),
        node(4, 'Power Lora Loader (rgthree)', [widget('lora_1', { on: true, lora: 'l.safetensors', strength: 1 })]),
        node(5, 'box', [widget('text', 'one')]),
        node(6, 'EmptyLatentImage', [widget('width', 832), widget('height', 1216)]),
    ],
    inner: { box: [node(7, 'CLIPTextEncode', [widget('text', 'one')]), node(8, 'KSampler', [widget('seed', 1), widget('control_after_generate', 'fixed'), widget('steps', 8)])] },
});
const set = (one, id, name, value) => { one.getNodeById(id).widgets.find(item => item.name === name).value = value; };
const base = readWhole(canvas());
const kinds = found => found.changes.map(change => change.kind);

{
    const live = canvas();
    set(live, 3, 'seed', 99);
    assert.deepEqual(wholeChanges(base, readWhole(live)), { changes: [], places: new Map(), fits: true }, 'a new seed is no change');
    set(live, 1, 'unet_name', 'b.safetensors');
    set(live, 3, 'steps', 30);
    set(live, 6, 'width', 1024);
    set(live, 6, 'height', 1024);
    live.getNodeById(4).widgets[0].value = { on: false, lora: 'l.safetensors', strength: 1 };
    const found = wholeChanges(base, readWhole(live));
    assert.deepEqual(kinds(found), ['size', 'switch', 'model', 'value']);
    assert.ok(found.fits, 'values of the canvas\'s own nodes: a preset holds them');
    const [size, lora, model, steps] = found.changes;
    assert.deepEqual([size.from, size.to], ['832×1216', '1024×1024']);
    assert.deepEqual(sameModelElsewhere(readWhole(live), model).map(place => place.node), ['2'], 'the other loader still uses the old one');

    host.graph = live;
    putInPlace(host, live, sameModelElsewhere(readWhole(live), model), 'b.safetensors');
    const both = wholeChanges(base, readWhole(live));
    assert.equal(both.changes.length, 4, 'the two loaders are one change');
    putInPlace(host, live, both.places.get(both.changes[2]));
    assert.deepEqual([1, 2].map(id => live.getNodeById(id).widgets[0].value), ['a.safetensors', 'a.safetensors'], 'put back in both');
    putInPlace(host, live, found.places.get(size));
    putInPlace(host, live, found.places.get(lora));
    assert.deepEqual(live.getNodeById(4).widgets[0].value, { on: true, lora: 'l.safetensors', strength: 1 });
    assert.deepEqual(wholeChanges(base, readWhole(live)).changes, [steps], 'only the steps are left');
    putInPlace(host, live, found.places.get(steps));
    assert.deepEqual(wholeChanges(base, readWhole(live)).changes, [], 'back at what was saved');
    assert.equal(live.getNodeById(3).widgets[0].value, 99, 'the seed stays');
}

{ // inside a subgraph
    const live = canvas();
    set(live, 5, 'text', 'two');
    set(live.subgraphs.get('box'), 7, 'text', 'two');
    const shown = wholeChanges(base, readWhole(live));
    assert.deepEqual([kinds(shown), shown.fits], [['text'], true], 'shown on its box: said once, a preset holds it');
    set(live.subgraphs.get('box'), 8, 'steps', 12);
    const inside = wholeChanges(base, readWhole(live));
    assert.deepEqual([kinds(inside), inside.fits], [['text', 'value'], true], 'a preset holds what is inside too');
    host.graph = live;
    putInPlace(host, live, inside.places.get(inside.changes[1]));
    assert.equal(live.subgraphs.get('box').getNodeById(8).widgets[2].value, 8, 'put back inside');
}

{ // nodes and switched-off nodes
    const live = canvas();
    live.getNodeById(4).mode = 4;
    const off = wholeChanges(base, readWhole(live));
    assert.deepEqual([kinds(off), off.fits], [['switch'], true]);
    host.graph = live;
    putInPlace(host, live, off.places.get(off.changes[0]));
    assert.equal(live.getNodeById(4).mode, 0);
    live._nodes.push(node(9, 'SaveImage', []));
    const more = wholeChanges(base, readWhole(live));
    assert.deepEqual([kinds(more), more.fits], [['added'], false], 'a node put in is no preset\'s');
}

{ // the mark of the values a canvas was opened with: a seed is none of them
    const live = canvas();
    const opened = valuesMark(readWhole(live));
    set(live, 3, 'seed', 99);
    assert.equal(valuesMark(readWhole(live)), opened);
    set(live, 3, 'steps', 21);
    assert.notEqual(valuesMark(readWhole(live)), opened);
}

{ // only the file's place: no change
    const live = canvas();
    set(live, 1, 'unet_name', 'moved/a.safetensors');
    assert.deepEqual(wholeChanges(base, readWhole(live)).changes, []);
}

{ // a preset opened
    const card = { nodes: [{ id: 1, type: 'KSampler', widgets_values: [1, 'fixed', 20] }, { id: 2, type: 'LoraLoader', widgets_values: ['l', 1] }], extra: { kept: true } };
    const preset = { nodes: [{ id: 1, type: 'KSampler', widgets_values: [5, 'fixed', 30] }, { id: 2, type: 'LoraLoader', widgets_values: ['l', 0.5], mode: 4 }] };
    const opened = workflowWithValues(card, preset);
    assert.deepEqual(opened.nodes.map(item => [item.widgets_values, item.mode]), [[[5, 'fixed', 30], 0], [['l', 0.5], 4]]);
    assert.deepEqual([opened.extra, card.nodes[0].widgets_values], [{ kept: true }, [1, 'fixed', 20]], 'the card is left as it is');
    assert.throws(() => workflowWithValues({ nodes: [] }, preset), /skeleton/);
}

{ // a preset opened that changes what is inside a subgraph, and one inside that
    const sampler = (steps, mode = 0) => ({ id: 2, type: 'KSampler', widgets_values: [1, 'fixed', steps], mode });
    const packed = (steps, size, mode) => ({
        nodes: [{ id: 1, type: 'pack', widgets_values: [] }],
        definitions: { subgraphs: [{ id: 'pack', nodes: [sampler(steps, mode), { id: 3, type: 'deep', widgets_values: [] }] }, { id: 'deep', nodes: [{ id: 2, type: 'EmptyLatentImage', widgets_values: [size] }] }] },
    });
    const inside = workflow => workflow.definitions.subgraphs.map(item => item.nodes[0].widgets_values.at(-1));
    const card = packed(20, 512);
    assert.deepEqual([inside(workflowWithValues(card, packed(30, 1024))), inside(card)], [[30, 1024], [20, 512]]);
    const other = packed(30, 1024);
    other.definitions.subgraphs[1].nodes.push({ id: 9, type: 'SaveImage' });
    assert.throws(() => workflowWithValues(card, other), /skeleton nodes: SaveImage/, 'its nodes do not match inside');
    assert.throws(() => workflowWithValues({ ...card, definitions: undefined }, card), /skeleton/);

    const live = graph({ nodes: [node(1, 'pack', [])], inner: {
        pack: [node(2, 'KSampler', [widget('seed', 77), widget('control_after_generate', 'fixed'), widget('steps', 20)]), node(3, 'deep', [])],
        deep: [node(2, 'EmptyLatentImage', [widget('width', 512)])],
    } });
    live.serialize = () => packed(20, 512);
    host.graph = live;
    assert.equal(applyRecipeParametersToCanvas({ workflow: packed(30, 1024, 4) }).nodes, 4);
    const [steps, size] = [live.subgraphs.get('pack').getNodeById(2), live.subgraphs.get('deep').getNodeById(2)];
    assert.deepEqual([steps.widgets.map(item => item.value), steps.mode, size.widgets[0].value], [[77, 'fixed', 30], 4, 1024], 'the seed stays');

    const more = packed(30, 1024);
    more.definitions.subgraphs[0].nodes.push({ id: 5, type: 'PreviewImage' });
    const kept = keepingValues(more, card);
    assert.deepEqual([inside(kept), kept.definitions.subgraphs[0].nodes.length, inside(more)], [[20, 512], 3, [30, 1024]], 'the card takes the node, not the preset\'s values');
}

console.log('save_back_changes: ok');

// node tests/reading_compose.mjs — putting a reading view together without DOM (web/modules/reading_compose.js):
// the tray's parts (values that change on every run left out until asked, key values grouped by stage, 已放),
// a part dropped between blocks or into a block of its kind, entries and blocks moved (one emptied goes),
// blocks of one kind more than once, a click putting a part where it fits best, the limits, where a pointer
// lands among boxes, and the composed view checked against the shape the Python side checks too
// (tests/fixtures/reading_view_composed.json, read by tests/test_reading_view.py).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { readFlow } from '../web/modules/recipe_flow.js';
import { LIMITS, draftReadingView, tidyReadingView } from '../web/modules/reading_view.js';
import {
    addPart, applyDrop, dropSpot, findPlaced, gapSpot, homeFor, isNoiseWidget, moveBlockBy, moveEntryBy, placedKeys,
    removeBlock, removeEntry, takes, trayParts,
} from '../web/modules/reading_compose.js';

const FIXTURE = new URL('./fixtures/reading_view_composed.json', import.meta.url);
const NAMES = {
    CheckpointLoaderSimple: ['ckpt_name'], LoraLoader: ['lora_name', 'strength_model', 'strength_clip'],
    CLIPTextEncode: ['text'], EmptyLatentImage: ['width', 'height', 'batch_size'],
    KSampler: ['seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
    LatentUpscaleBy: ['upscale_method', 'scale_by'], SaveImage: ['filename_prefix'], ColorMatch: ['method', 'strength', 'multithread'],
};
const names = type => NAMES[type] || [];

// A classic two-stage picture: base, then a 1.5x enlargement redrawn at 0.45, colours matched.
function classic() {
    const nodes = [];
    const links = [];
    const node = (id, type, values = [], feeds = {}) => {
        const inputs = Object.entries(feeds).map(([name, from]) => {
            links.push([links.length + 1, from, 0, id, 0, '*']);
            return { name, link: links.length };
        });
        nodes.push({ id, type, widgets_values: values, inputs, mode: 0 });
    };
    node(1, 'CheckpointLoaderSimple', ['sdxl/base.safetensors']);
    node(2, 'LoraLoader', ['style/ink.safetensors', 0.7, 0.7], { model: 1, clip: 1 });
    node(3, 'CLIPTextEncode', ['a fox in the snow'], { clip: 2 });
    node(4, 'EmptyLatentImage', [832, 1216, 1]);
    node(5, 'KSampler', [7, 'fixed', 28, 6, 'euler', 'normal', 1], { model: 2, positive: 3, negative: 3, latent_image: 4 });
    node(6, 'LatentUpscaleBy', ['bislerp', 1.5], { samples: 5 });
    node(7, 'KSampler', [7, 'fixed', 20, 6, 'euler', 'normal', 0.45], { model: 2, positive: 3, negative: 3, latent_image: 6 });
    node(8, 'VAEDecode', [], { samples: 7 });
    node(9, 'ColorMatch', ['mkl', 1, true], { image_ref: 8, image_target: 8 });
    node(10, 'SaveImage', ['fox'], { images: 9 });
    return { nodes, links };
}

const recipe = { name: 'Snow fox', notes: 'Base, then a light redraw.', workflow: classic(), source_image: { type: 'output', filename: 'fox.png', subfolder: 'renders' } };
const flow = readFlow(recipe.workflow, names);
const draft = draftReadingView({ recipe, flow, names, images: [] });
const types = view => view.blocks.map(block => block.type);
const MODEL = { node: '1', value: 'sdxl/base.safetensors' };
const LORA = { node: '2', value: 'style/ink.safetensors' };

// 1. The tray: a seed and what moves it are left out until 显示全部; key values grouped by stage; 已放 for what is on the paper.
{
    for (const widget of ['seed', 'noise_seed', 'control_after_generate', 'control_before_generate']) assert.ok(isNoiseWidget(widget), widget);
    for (const widget of ['steps', 'cfg', 'seed_behavior', 'denoise', 'sampler_name']) assert.ok(!isNoiseWidget(widget), widget);
    const tray = trayParts({ flow, view: draft, names, sourceImage: recipe.source_image, images: [{ filename: 'other.png', subfolder: '' }, { filename: 'fox.png', subfolder: 'renders' }] });
    const widgets = tray.params.flatMap(group => group.parts.map(part => part.item.widget));
    assert.ok(!widgets.includes('seed') && !widgets.includes('control_after_generate'), 'no seed by default');
    assert.equal(tray.hiddenParams, 4, 'two samplers, each a seed and its control');
    assert.deepEqual(tray.params.map(group => group.label), ['① 出底图', '② 放大重画'], 'grouped by the stage they belong to');
    assert.deepEqual(tray.params[0].parts.map(part => part.item.widget), ['steps', 'cfg', 'sampler_name', 'scheduler', 'denoise', 'strength_model', 'strength_clip', 'width', 'height', 'batch_size']);
    const all = trayParts({ flow, view: draft, names, all: true });
    assert.ok(all.params[0].parts.some(part => part.item.widget === 'seed'), '显示全部 shows the seed');
    assert.deepEqual(tray.models.map(part => [part.item.value, part.placed, part.modelKind]), [['sdxl/base.safetensors', true, 'model'], ['style/ink.safetensors', true, 'lora']]);
    assert.deepEqual(tray.steps.map(part => [part.item.stage, part.item.title, part.placed]), [['5', '出底图', true], ['7', '放大重画', true], ['9', '颜色对齐', true]]);
    assert.deepEqual(tray.pictures.map(part => `${part.item.subfolder}/${part.item.filename}:${part.placed}`), ['renders/fox.png:true', '/other.png:false'], 'the workflow\'s own first, each once');
    const steps = tray.params[0].parts.find(part => part.item.widget === 'steps');
    assert.equal(steps.placed, true, 'the drafted ① steps reads 已放');
    assert.equal(steps.value, 28);
    assert.deepEqual([steps.label, steps.short], ['① 步数', '步数'], 'under its stage heading the stage number goes');
    assert.equal(tray.params[0].parts.find(part => part.item.widget === 'width').short, '空白画布 · width');
    assert.ok(placedKeys(draft).has('p|5|steps'));
}

// 2. Dropping: between blocks makes a block of its own there; into a block of its kind goes in at that place.
{
    const empty = { version: 1, blocks: [{ type: 'idea', title: 'Fox', text: '' }, { type: 'params', title: '', items: [{ node: '5', widget: 'steps', note: '' }] }] };
    let result = applyDrop(empty, { kind: 'model', item: MODEL }, { gap: 1 });
    assert.deepEqual(types(result.view), ['idea', 'models', 'params']);
    assert.deepEqual(result.at, { block: 1, index: 0 });
    assert.deepEqual(result.view.blocks[1].items, [{ node: '1', value: 'sdxl/base.safetensors', why: '' }]);
    assert.deepEqual(types(empty), ['idea', 'params'], 'the view handed in is never changed');
    result = applyDrop(result.view, { kind: 'model', item: LORA }, { block: 1, index: 0 });
    assert.deepEqual(result.view.blocks[1].items.map(item => item.value), ['style/ink.safetensors', 'sdxl/base.safetensors'], 'in front of the first');
    result = applyDrop(result.view, { kind: 'param', item: { node: '7', widget: 'denoise' } }, { block: 2, index: 1 });
    assert.deepEqual(result.view.blocks[2].items.map(item => item.widget), ['steps', 'denoise']);
    // a second models block after the key values: blocks of one kind may come more than once
    result = applyDrop(result.view, { kind: 'model', item: { node: '', value: 'upscale/4x.pth' } }, { gap: 3 });
    assert.deepEqual(types(result.view), ['idea', 'models', 'params', 'models']);
    assert.equal(applyDrop(result.view, { kind: 'idea', item: null }, { gap: 2 }).view.blocks[2].type, 'idea', 'a text block anywhere');
    assert.equal(applyDrop(result.view, { kind: 'model', item: MODEL }, { block: 2, index: 0 }).refused, 'full', 'a model never goes in the key values');
}

// 3. Moving: an entry within its block and across blocks of its kind (one emptied goes); a part on the paper moves, never doubles.
{
    const view = { version: 1, blocks: [
        { type: 'models', title: '', items: [{ node: '1', value: 'a', why: 'A' }, { node: '2', value: 'b', why: '' }, { node: '3', value: 'c', why: '' }] },
        { type: 'idea', title: 'Note', text: '' },
        { type: 'models', title: 'More', items: [{ node: '4', value: 'd', why: '' }] },
    ] };
    let result = applyDrop(view, { kind: 'model', from: { block: 0, index: 0 } }, { block: 0, index: 3 });
    assert.deepEqual(result.view.blocks[0].items.map(item => item.value), ['b', 'c', 'a'], 'to the end, its why with it');
    assert.equal(result.view.blocks[0].items[2].why, 'A');
    assert.deepEqual(result.at, { block: 0, index: 2 });
    assert.equal(applyDrop(view, { kind: 'model', from: { block: 0, index: 1 } }, { block: 0, index: 2 }).refused, 'same', 'where it already is');
    result = applyDrop(view, { kind: 'model', from: { block: 2, index: 0 } }, { block: 0, index: 1 });
    assert.deepEqual(types(result.view), ['models', 'idea'], 'the emptied block goes');
    assert.deepEqual(result.view.blocks[0].items.map(item => item.value), ['a', 'd', 'b', 'c']);
    result = applyDrop(view, { kind: 'model', item: { node: '4', value: 'd' } }, { block: 0, index: 0 });
    assert.deepEqual(result.view.blocks[0].items.map(item => item.value), ['d', 'a', 'b', 'c'], 'a tray part already on the paper moves');
    assert.equal(result.view.blocks.length, 2);
    result = applyDrop(view, { kind: 'model', from: { block: 0, index: 2 } }, { gap: 0 });
    assert.deepEqual(types(result.view), ['models', 'models', 'idea', 'models'], 'out between blocks: a block of its own');
    assert.deepEqual(result.view.blocks[0].items.map(item => item.value), ['c']);
    assert.deepEqual(applyDrop(view, { kind: 'model', from: { block: 2, index: 0 } }, { gap: 3 }).view.blocks.map(block => block.title), ['', 'Note', ''], 'a lone entry dragged out of its block makes a fresh one');
}

// 4. Blocks move by a gap (not to where they are) and by a key, entries by a key; they go with ✕.
{
    const view = structuredClone(draft);
    assert.deepEqual(types(applyDrop(view, { move: 4 }, { gap: 0 }).view), ['pictures', 'idea', 'flow', 'models', 'params']);
    assert.deepEqual(types(applyDrop(view, { move: 0 }, { gap: 3 }).view), ['flow', 'models', 'idea', 'params', 'pictures']);
    assert.equal(applyDrop(view, { move: 1 }, { gap: 1 }).refused, 'same');
    assert.equal(applyDrop(view, { move: 1 }, { gap: 2 }).refused, 'same');
    assert.deepEqual(types(moveBlockBy(view, 1, -1)), ['flow', 'idea', 'models', 'params', 'pictures']);
    assert.deepEqual(types(moveBlockBy(view, 1, 1)), ['idea', 'models', 'flow', 'params', 'pictures']);
    assert.equal(moveBlockBy(view, 0, -1), null, 'nowhere above the first');
    assert.deepEqual(moveEntryBy(view, 1, 0, 1).blocks[1].steps.map(step => step.stage), ['7', '5', '9']);
    assert.equal(moveEntryBy(view, 1, 2, 1), null);
    assert.deepEqual(types(removeBlock(view, 0)), ['flow', 'models', 'params', 'pictures']);
    assert.equal(removeEntry(view, 2, 0).blocks[2].items.length, 1, 'the block stays, waiting for parts');
}

// 5. A click: the last block of its kind with room, else a new one where it reads best; one on the paper stays.
{
    const view = { version: 1, blocks: [{ type: 'idea', title: 'Fox', text: '' }, { type: 'pictures', title: '', items: [{ filename: 'a.png', subfolder: '', caption: '' }] }] };
    let result = addPart(view, 'model', MODEL);
    assert.deepEqual(types(result.view), ['idea', 'models', 'pictures'], 'models read before the pictures');
    result = addPart(result.view, 'model', LORA);
    assert.deepEqual(result.view.blocks[1].items.map(item => item.value), [MODEL.value, LORA.value], 'into the models block');
    assert.deepEqual(addPart(result.view, 'model', MODEL), { view: result.view, at: { block: 1, index: 0 }, placed: true }, 'already on: found, not doubled');
    result = addPart(result.view, 'step', { title: '出底图', text: '', stage: '5' });
    assert.deepEqual(types(result.view), ['idea', 'flow', 'models', 'pictures']);
    result = addPart(result.view, 'picture', { filename: 'b.png', subfolder: '' });
    assert.equal(result.view.blocks[3].items.length, 2);
    result = addPart(result.view, 'picture', { filename: 'c.png', subfolder: '' });
    assert.deepEqual(types(result.view), ['idea', 'flow', 'models', 'pictures', 'pictures'], 'two pictures at most in one block: a second block');
    assert.equal(homeFor({ version: 1, blocks: [] }, 'idea'), 0);
    assert.equal(addPart(result.view, 'idea', null).at.block, 5, 'a second text block goes at the end');
    assert.equal(addPart({ version: 1, blocks: [{ type: 'flow', title: '', steps: [{ title: 'x', text: '', stage: '' }] }] }, 'idea', null).at.block, 0, 'the first one on top');
}

// 6. The limits: 12 blocks, each block's own count.
{
    const many = { version: 1, blocks: Array.from({ length: LIMITS.blocks }, (_, at) => ({ type: 'idea', title: `n${at}`, text: '' })) };
    assert.equal(addPart(many, 'model', MODEL).refused, 'blocks');
    assert.equal(applyDrop(many, { kind: 'idea', item: null }, { gap: 3 }).refused, 'blocks');
    const full = { version: 1, blocks: [{ type: 'models', title: '', items: Array.from({ length: LIMITS.models }, (_, at) => ({ node: '', value: `m${at}`, why: '' })) }] };
    assert.equal(takes(full, 0, 'model'), false);
    assert.equal(takes(full, 0, 'model', { block: 0, index: 3 }), true, 'one of its own moving inside it');
    assert.deepEqual(types(addPart(full, 'model', MODEL).view), ['models', 'models']);
    assert.deepEqual(findPlaced(full, 'model', { value: 'm5' }), { block: 0, index: 5 });
}

// 7. Where a pointer lands: among wrapping boxes by row then middle; between blocks by their middles.
{
    // two rows of two boxes: [0 1] at y 0-40, [2 3] at y 50-90
    const rects = [[0, 0], [110, 0], [0, 50], [110, 50]].map(([left, top]) => ({ left, top, right: left + 100, bottom: top + 40 }));
    assert.equal(dropSpot(rects, { x: 10, y: 20 }), 0, 'left half of the first');
    assert.equal(dropSpot(rects, { x: 80, y: 20 }), 1, 'right half of the first: before the second');
    assert.equal(dropSpot(rects, { x: 200, y: 20 }), 2, 'right of the row: before the next row');
    assert.equal(dropSpot(rects, { x: 150, y: 45 }), 2, 'between the rows: before the second row');
    assert.equal(dropSpot(rects, { x: 190, y: 70 }), 4, 'past the last');
    assert.equal(dropSpot([], { x: 0, y: 0 }), 0);
    const blocks = [{ top: 0, bottom: 100 }, { top: 120, bottom: 160 }, { top: 180, bottom: 400 }];
    assert.deepEqual([-10, 49, 51, 139, 141, 289, 291, 999].map(y => gapSpot(blocks, y)), [0, 0, 1, 1, 2, 2, 3, 3]);
}

// 8. A composed view comes out the shape the Python side takes (tests/test_reading_view.py reads the same file).
{
    let view = { version: 1, blocks: [] };
    view = addPart(view, 'idea', null).view;
    Object.assign(view.blocks[0], { title: 'Snow fox', text: 'Base first,\nthen a light redraw.' });
    view = addPart(view, 'step', { title: '出底图', text: '28 步', stage: '5' }).view;
    view = addPart(view, 'step', { title: '放大重画', text: '', stage: '7' }).view;
    view = addPart(view, 'model', MODEL).view;
    view.blocks[2].items[0].why = 'Clean skin.';
    view = addPart(view, 'param', { node: '5', widget: 'steps' }).view;
    view = applyDrop(view, { kind: 'idea', item: null }, { gap: 3 }).view;
    view.blocks[3].text = 'The LoRA below only adds ink lines.';
    view = applyDrop(view, { kind: 'model', item: LORA }, { gap: 4 }).view;
    view = addPart(view, 'picture', { filename: 'fox.png', subfolder: 'renders' }).view;
    view = applyDrop(view, { kind: 'step', item: { title: '收尾', text: '', stage: '' } }, { block: 1, index: 2 }).view;
    const tidy = tidyReadingView(view);
    assert.deepEqual(types(tidy), ['idea', 'flow', 'models', 'idea', 'models', 'params', 'pictures'], 'two ideas, two models blocks');
    if (process.env.WRITE_FIXTURE) writeFileSync(FIXTURE, `${JSON.stringify(tidy, null, 2)}\n`);
    assert.deepEqual(tidy, JSON.parse(readFileSync(FIXTURE, 'utf8')), 'the shared fixture is what the editor makes');
}

console.log('reading_compose ok');

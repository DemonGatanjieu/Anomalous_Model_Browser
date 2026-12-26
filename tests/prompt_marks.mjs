// What the user marks a text box as (prompt_boxes.js markPrompt, the canvas's right-click menu): it goes before the
// wires everywhere a prompt is looked for, 'ignored' leaves the box alone until it is taken off, and the file keeps it.
// Beside it, a muted stage: its prompts keep their roles, and have no say in those of the stage that runs.
import assert from 'node:assert/strict';
import { installPage, recordingFetch, settle } from './fake_page/dom.mjs';

installPage({ fetch: recordingFetch(() => ({})).fetch });
const { app, open, pick } = await import('./fake_page/prompt_graph.mjs');
const { markPrompt, partnerBox, promptBoxes, promptMark, promptPlaces, wiredRole } = await import('../web/modules/prompt_boxes.js');
const { nodeMenuItems } = await import('../web/modules/canvas_menu.js');
const { translate: t } = await import('../web/modules/locales.js');
const roles = node => promptBoxes(node).map(box => box.role);

// ---- the mark goes before name and wires, box by box, and comes off without a trace ----
{
    const { add, link, encode, sampler } = open();
    const [clip, ks] = [encode(2, 'girl'), sampler(3)];
    link(clip, ks, 'positive');
    markPrompt(clip, 'text', 'negative');
    assert.deepEqual(roles(clip), ['negative'], 'before the wires');
    assert.deepEqual(JSON.parse(JSON.stringify(clip.properties)), { anomalous_prompt_roles: { text: 'negative' } }, 'with the node, so with the workflow');
    markPrompt(clip, 'text', 'ignored');
    assert.deepEqual([roles(clip), promptPlaces(clip)], [[], []]);
    assert.equal(promptBoxes(clip, { ignored: true })[0].mark, 'ignored', 'still found by who asks, to take it off');
    markPrompt(clip, 'text', '');
    assert.deepEqual([roles(clip), clip.properties], [['positive'], {}], 'AMB tells by itself again');
    const loader = add(5, 'Loader', [], 'PIPE', { positive: 'girl', negative: 'blurry' });
    markPrompt(loader, 'positive', 'ignored');
    assert.deepEqual(promptBoxes(loader).map(box => `${box.name}:${box.role}`), ['negative:negative'], 'the other box as it was');
    clip.properties = { anomalous_prompt_roles: { text: 'whatever' } };
    assert.deepEqual([roles(clip), promptMark(clip)], [['positive'], ''], 'a word it does not know is none');
}

// ---- wires that cannot be followed (a wireless bus): the two marked are a pair, and the AI fills them ----
const { fillPlan } = await import('../web/modules/mcp_fill.js');
const { promptTargets } = await import('../web/modules/lora_canvas.js');
const { extractRecipeMetadata } = await import('../web/modules/recipe_parser.js');
const wireless = () => {
    const kit = open();
    const [one, two] = [kit.encode(2, 'girl'), kit.encode(4, 'blurry')];
    for (const [id, node] of [[12, one], [14, two]]) kit.link(node, kit.add(id, 'SetNode', ['*'], '*'), '*');
    return { ...kit, one, two };
};
{
    const { add, link, one, two, encode, sampler } = wireless();
    assert.deepEqual([roles(one), partnerBox(one, 'positive')], [[''], null]);
    markPrompt(one, 'text', 'positive');
    assert.equal(partnerBox(one, 'positive'), null, 'only one marked: no pair');
    markPrompt(two, 'text', 'negative');
    assert.equal(partnerBox(one, 'positive').node, two);
    assert.deepEqual(fillPlan(app.graph, { prompt: 'a cat', negative: 'low quality' }).set, { prompt: [2], negative: [4] });
    const saved = extractRecipeMetadata(app.graph);
    assert.deepEqual([saved.promptPositive, saved.promptNegative], [['girl'], ['blurry']], 'a workflow kept in AMB has them too');
    // A LoRA whose sampler is known: a prompt wired to it goes before one only marked.
    const [lora, ks] = [add(20, 'LoraLoaderModelOnly', ['model'], 'MODEL'), sampler(21)];
    link(lora, ks, 'model');
    assert.deepEqual(promptTargets(app.graph, lora).map(item => item.node.id), [2]);
    const wired = encode(22, 'rain');
    link(wired, ks, 'positive');
    assert.deepEqual(promptTargets(app.graph, lora).map(item => item.node.id), [22]);
}
{
    const { one, two } = wireless();
    markPrompt(one, 'text', 'positive');
    markPrompt(two, 'text', 'positive');
    assert.throws(() => fillPlan(app.graph, { prompt: 'a cat' }), /may feed one sampler \(#2, #4\)/, 'two of one side: not the same words into both');
}

// ---- a muted stage ----
{
    const { link, encode, sampler } = open();
    const [clip, only, neg, ran, off] = [encode(2, 'girl'), encode(4, 'sea'), encode(5, 'blurry'), sampler(3), sampler(6)];
    off.mode = 2;
    link(clip, ran, 'positive'); link(clip, off, 'negative'); link(only, off, 'positive'); link(neg, off, 'negative');
    assert.deepEqual([wiredRole(clip).role, [...wiredRole(clip).samplers]], ['positive', [3]], 'the one that runs decides');
    assert.deepEqual([roles(only), partnerBox(only, 'positive')?.node], [['positive'], neg], 'only the muted one: known all the same');
    off.mode = 4;
    assert.equal(wiredRole(clip).role, 'both', 'a bypassed node lets its links through: not left out');
}

// ---- the right-click menu ----
globalThis.app = app;
let steps = 0;
app.extensionManager = { workflow: { activeWorkflow: { changeTracker: { captureCanvasState() { steps++; } } } } };
const MARKS = ['auto', 'positive', 'negative', 'ignored'].map(mark => t(`canvasMenuMark_${mark}`));
const entries = node => (nodeMenuItems(node, () => null).find(entry => entry?.submenu)?.submenu.options || [])
    .filter(entry => MARKS.some(name => entry?.content.startsWith(name)));
const labels = node => entries(node).map(entry => entry.content);
{
    const { link, text, encode, add } = open();
    const [source, clip] = [text(1, 'girl'), encode(2, 'old')];
    assert.deepEqual(labels(clip), MARKS.slice(1), 'not marked: the three marks');
    assert.ok(entries(clip).every(entry => !entry.submenu), 'on one level: a third does not open in the new node design');
    entries(clip)[2].callback();
    assert.deepEqual([promptMark(clip, 'text'), steps], ['ignored', 1], 'and the workflow is changed');
    assert.deepEqual(labels(clip), MARKS.slice(0, 3), 'left alone, but the way back is there');
    entries(clip)[0].callback();
    assert.equal(promptMark(clip), '');
    link(source, clip, 'text');
    assert.equal(entries(clip).length, 0, 'fed by a link: it is said of the box that feeds it');
    assert.deepEqual(labels(add(5, 'Loader', [], 'PIPE', { positive: '', negative: '' })).filter(name => name.endsWith(': negative')).length, 3, 'each box its own');
    assert.equal(entries(add(6, 'KSampler', ['positive'], 'LATENT')).length, 0);
}

// ---- the Prompts page follows ----
const { createViewScope } = await import('../web/modules/ui_lifecycle.js');
const { createPromptWorkbench } = await import('../web/modules/ui_prompt_workbench.js');
const { promptRefusal } = await import('../web/modules/prompt_drop.js');
const { one, two } = wireless();
pick(one);
const host = document.createElement('div');
document.body.append(host);
const scope = createViewScope();
createPromptWorkbench({}, host, scope, { mode: 'page', onDock() {} });
const look = async () => { document.activeElement = document.body; await new Promise(resolve => setTimeout(resolve, 460)); await settle(); };
const sides = () => host.querySelectorAll('.anomalous-ps-box').map(box => box.querySelector('.anomalous-ps-role').textContent);
const note = () => host.querySelector('.anomalous-ps-target-note');
await look();
assert.ok(!note().hidden && note().textContent.includes(t('canvasMenuMark_positive')), 'not clear: how to say it');
markPrompt(one, 'text', 'positive');
markPrompt(two, 'text', 'negative');
await look();
assert.deepEqual(sides(), [t('recipePromptRolePositive'), t('recipePromptRoleNegative')], 'marked: shown so at once, the two together');
assert.ok(note().hidden);
markPrompt(one, 'text', 'ignored');
await look();
assert.deepEqual(sides(), [t('recipePromptRoleNegative')], 'left alone: gone from the page');
assert.equal(promptRefusal(one, { target: null }), t('promptDropIgnored'), 'a card dropped on it: why not');
markPrompt(one, 'text', '');
await look();
assert.ok(host.querySelector('.anomalous-ps-target-name').textContent.includes('#2'), 'taken off, still picked: back');

// Fed by joined text and wired to no sampler: no side is claimed.
const { link, text, encode, add } = open();
const [joined, clip] = [add(8, 'StringConcatenate', [], 'STRING', { string_a: '', string_b: '' }), encode(2, 'old')];
link(text(1, 'girl'), joined, 'string_a'); link(joined, clip, 'text');
pick(clip);
await look();
const line = host.querySelector('.anomalous-ps-fed').textContent;
assert.ok(line.includes('#8') && !line.includes(t('recipePromptRolePositive')) && !line.includes(t('recipePromptRoleNegative')));
scope.dispose();
console.log('prompt_marks: ok');
process.exit(0);

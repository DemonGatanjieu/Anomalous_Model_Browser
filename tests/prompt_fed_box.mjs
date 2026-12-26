// A prompt box whose text comes by a link from another node (prompt_boxes.js promptPlaces): where it is written, by
// each way a link can run, and that the Prompts page, Current node, a dropped card and the AI's tools write there or
// say where to, never into the box nothing reads.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

installPage({ fetch: recordingFetch(() => ({})).fetch });
const { app, open, pick } = await import('./fake_page/prompt_graph.mjs');

const { promptBoxes, promptPlaces } = await import('../web/modules/prompt_boxes.js');
const { translate: t } = await import('../web/modules/locales.js');
const said = node => promptPlaces(node).map(({ node: at, box, role, into, writers }) => (
    `${role}:${into ? `${into.id}<` : ''}${at?.id ?? '-'}${box ? `.${box.name}` : ` [${writers.map(item => item.id)}]`}`));

// ---- where the text is written ----
{
    const { link, text, encode, sampler } = open();
    const [source, clip, ks] = [text(1, 'girl'), encode(2, 'old'), sampler(3)];
    link(clip, ks, 'positive');
    assert.deepEqual(said(clip), ['positive:2.text'], 'no link: the box itself');
    link(source, clip, 'text');
    assert.deepEqual(said(clip), ['positive:2<1.value']);
    assert.deepEqual(promptBoxes(clip), [], 'the box fed is none to write to');
    assert.equal(promptBoxes(source)[0].role, 'positive', 'the one that feeds it has its role');
}
const through = (build) => {
    const kit = open();
    const [clip, ks] = [kit.encode(2, 'old'), kit.sampler(3)];
    kit.link(clip, ks, 'positive');
    kit.link(build(kit), clip, 'text');
    return said(clip)[0];
};
const chained = (kit, node, name, source = kit.text(1, 'girl')) => { kit.link(source, node, name); return node; };
assert.equal(through(kit => chained(kit, kit.add(8, 'Reroute', [''], '*'), '')), 'positive:2<1.value', 'through a reroute');
assert.equal(through(kit => chained(kit, kit.text(8, 'stale'), 'value')), 'positive:2<1.value', 'through a text node fed itself');
assert.equal(through(kit => chained(kit, kit.add(8, 'CaseConverter', [], 'STRING', { string: '', mode: 'UPPER' }), 'string')),
    'positive:2<8 [1]', 'changed on the way: only where it is written is known');
assert.equal(through(kit => kit.add(8, 'CaseConverter', [], 'STRING', { string: 'girl', mode: 'UPPER' })), 'positive:2<8 [8]', 'changed where it is written');
assert.equal(through((kit) => {
    const joined = chained(kit, kit.add(8, 'StringConcatenate', [], 'STRING', { string_a: '', string_b: '' }), 'string_a');
    return chained(kit, joined, 'string_b', kit.text(9, 'rain'));
}), 'positive:2<8 [1,9]', 'joined: both places');
assert.equal(through(kit => kit.text(1, 'girl', 4)), 'positive:2<1 [1]', 'a bypassed node hands nothing on');
assert.equal(through(kit => kit.add(8, 'SomeCaptioner', ['image'], 'STRING')), 'positive:2<8 []', 'made, written nowhere');
assert.equal(through(() => null), 'positive:2<- []', "from a subgraph's input: outside");
assert.equal(through(kit => Object.assign(kit.text(1, 'girl'), { outputs: [{ type: 'INT', links: [] }] })), 'positive:2<1 [1]', 'not its text but a number of it');

// ---- the Prompts page ----
const { createViewScope } = await import('../web/modules/ui_lifecycle.js');
const { createPromptWorkbench } = await import('../web/modules/ui_prompt_workbench.js');
const { renderNodePrompts } = await import('../web/modules/ui_node_prompts.js');
const look = async () => { document.activeElement = document.body; await new Promise(resolve => setTimeout(resolve, 460)); await settle(); };
const kit = open();
const [source, clip, neg, ks] = [kit.text(1, 'girl, rain'), kit.encode(2, 'an old cat'), kit.encode(4, 'blurry'), kit.sampler(3)];
kit.link(clip, ks, 'positive'); kit.link(neg, ks, 'negative'); kit.link(source, clip, 'text');
pick(clip);
const host = document.createElement('div');
document.body.append(host);
const scope = createViewScope();
createPromptWorkbench({}, host, scope, { mode: 'page', onDock() {} });
await look();
const boxes = () => host.querySelectorAll('.anomalous-ps-box').filter(box => !box.hidden);
const note = () => host.querySelector('.anomalous-ps-target-note');
const type1 = async (box, words) => {
    const typing = box.querySelector('.anomalous-ps-add');
    typing.value = words;
    fire(typing, 'keydown', { key: 'Enter' });
    await settle();
};
assert.equal(boxes().length, 2, 'the positive where it is written, the negative with it');
assert.ok(!host.textContent.includes('an old cat'), 'what nothing reads is not shown');
assert.ok(!note().hidden && note().textContent.includes('#1') && note().textContent.includes('#2'));
await type1(boxes()[0], 'umbrella');
assert.equal(source.widgets[0].value, 'girl, rain, umbrella');
assert.equal(clip.widgets[0].value, 'an old cat', 'the box fed is left as it is');
fire(buttonNamed(host, t('promptStudioUndo')), 'click');
assert.equal(source.widgets[0].value, 'girl, rain');

const kept = boxes()[0];
pick(source);
await look();
assert.equal(boxes()[0], kept, 'the text node itself picked: the same box, nothing drawn anew');

// Joined on the way now: no box for it, and the way to where it is written.
const [joined, more] = [kit.add(8, 'StringConcatenate', [], 'STRING', { string_a: '', string_b: '' }), kit.text(9, 'rain')];
source.outputs[0].links = [];
kit.link(source, joined, 'string_a'); kit.link(more, joined, 'string_b'); kit.link(joined, clip, 'text');
pick(clip);
await look();
assert.equal(boxes().length, 1, 'only the negative');
const line = host.querySelector('.anomalous-ps-fed');
assert.ok(line.textContent.includes('#8') && line.textContent.includes(t('promptStudioFedEdit')));
assert.ok(note().hidden);
fire(line.querySelectorAll('button')[1], 'click');
await look();
assert.ok(host.querySelector('.anomalous-ps-target-name').textContent.includes('#9'), 'pressed: that node, picked on the canvas');
await type1(boxes()[0], 'fog');
assert.equal(more.widgets[0].value, 'rain, fog');

// ---- Current node, a dropped card, the AI ----
const { promptBoxAt, promptRefusal } = await import('../web/modules/prompt_drop.js');
const { fillPlan } = await import('../web/modules/mcp_fill.js');
const panel = document.createElement('div');
renderNodePrompts({ openPromptStudio() {} }, clip, panel, new AbortController().signal);
assert.ok(panel.textContent.includes('#8') && panel.textContent.includes(t('currentNodePromptMade')) && !panel.textContent.includes('an old cat'));
assert.equal(promptRefusal(clip, { target: null }), t('promptDropFed', { node: '#1' }));
assert.throws(() => fillPlan(app.graph, { prompt: 'a cat' }), /Several positive prompt boxes/, 'two texts joined: which one is not guessed');
{
    const { link, text, encode, sampler, add } = open();
    const [from, to, end] = [text(1, 'girl'), encode(2, 'old'), sampler(3)];
    link(to, end, 'positive'); link(from, to, 'text');
    assert.deepEqual(fillPlan(app.graph, { prompt: 'a cat' }).plans.map(item => item.node.id), [1], 'filled in where it is written');
    // The one box left of two is no "only box": a positive card must not land in the negative one.
    const loader = add(5, 'Loader', [], 'PIPE', { positive: 'old', negative: 'blurry' });
    link(from, loader, 'positive');
    assert.equal(promptBoxAt(loader, { target: null }), null);
}
scope.dispose();
console.log('prompt_fed_box: ok');
process.exit(0);

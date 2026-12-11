// A LoRA's word packs (v1.68): the packs as read (old data is one pack), Current node's card for a LoRA with
// no pack (its trigger words brought in, own words after them, a weight, Save and put in: one Ctrl+Z step,
// Undo from the toast), a second pack and switching to it (the first one's words out, a word another LoRA
// on uses kept), the words tick off, Delete with Undo, Make default, the form's checks; then what goes with a
// LoRA put on or swapped in the picker (ui_lora_auto_sync.js): done at once, unrecorded so the picker's step
// holds it, as the remembered ticks say, nothing written with no single positive box. No native dialog.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

const META = {
    'ink.safetensors': { trainedWords: ['inkstyle'], custom_name: '水墨' },
    'other.safetensors': { prompt_words: 'shared', custom_name: '另一个' },
    'new.safetensors': { prompt_words: 'newword, shared', prompt_weight: 0.7, custom_name: '新的' },
    'old.safetensors': { trainedWords: ['oldword', 'shared'], custom_name: '旧的' },
};
const tidy = text => [...new Set(String(text || '').split(/[,，]/).map(word => word.trim()).filter(Boolean))].join(', ');
const server = recordingFetch(call => {
    if (call.url.startsWith('/anomalous/resolve_paths_to_previews')) {
        const { paths } = JSON.parse(call.body);
        return { models: Object.fromEntries(paths.filter(name => META[name]).map(name => [name, { type: 'loras', filename: name, metadata: META[name] }])) };
    }
    if (call.url === '/anomalous/update_metadata') {
        const body = JSON.parse(call.body);
        const packs = body.prompt_packs.map(pack => ({ name: pack.name, words: tidy(pack.words), weight: pack.weight ?? null }));
        Object.assign(META[body.filename], { prompt_packs: packs, prompt_words: packs[0]?.words || '', prompt_weight: packs[0]?.weight ?? null });
        return { status: 'success', prompt_packs: packs };
    }
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;

const multiline = ['STRING', { multiline: true }];
globalThis.LiteGraph = { registered_node_types: { CLIPTextEncode: { nodeData: { input: { required: { text: multiline } } } } } };
const steps = [];
const nodes = [];
const links = new Map();
const graph = { _nodes: nodes, getLink: id => links.get(id), getNodeById: id => nodes.find(node => node.id === id) || null,
    beforeChange() {}, afterChange() {}, change() {}, setDirtyCanvas() {} };
const app = { graph, canvas: { setDirty() {} },
    extensionManager: { workflow: { activeWorkflow: { changeTracker: { captureCanvasState: () => steps.push('step') } } } } };
globalThis.__loadOrderStand = new Proxy(app, { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined) });
let nextLink = 1;
const add = (id, type, inputs, outputs, widgets = []) => {
    const node = { id, type, graph, mode: 0, inputs: inputs.map(name => ({ name })), outputs: outputs.map(kind => ({ type: kind, links: [] })), widgets };
    node.widgets_values = widgets.map(widget => widget.value);
    nodes.push(node);
    return node;
};
const connect = (from, slot, to, input) => {
    links.set(nextLink, { target_id: to.id, target_slot: to.inputs.findIndex(item => item.name === input) });
    from.outputs[slot].links.push(nextLink++);
};
const names = Object.keys(META);
const loader = (id, name) => add(id, 'LoraLoader', ['model', 'clip'], ['MODEL', 'CLIP'], [
    { name: 'lora_name', value: name, options: { values: names } }, { name: 'strength_model', value: 1 }, { name: 'strength_clip', value: 1 }]);
const lora = loader(2, 'ink.safetensors');
const other = loader(6, 'other.safetensors');
const pos = add(3, 'CLIPTextEncode', ['clip'], ['CONDITIONING'], [{ name: 'text', value: 'girl, shared' }]);
const neg = add(4, 'CLIPTextEncode', ['clip'], ['CONDITIONING'], [{ name: 'text', value: 'blurry' }]);
const ks = add(5, 'KSampler', ['model', 'positive', 'negative'], ['LATENT']);
connect(lora, 0, other, 'model');
connect(other, 0, ks, 'model');
connect(pos, 0, ks, 'positive');
connect(neg, 0, ks, 'negative');

const { translate: t } = await import('../web/modules/locales.js');
const { activePack, everyWord, officialWords, wordPacks } = await import('../web/modules/lora_words.js');
const { renderLoraWordsCard } = await import('../web/modules/ui_lora_words_card.js');
const { loraSyncPrefs, loraSyncTicks, readLoraPacks, syncLoraChange, tellLoraSync } = await import('../web/modules/ui_lora_auto_sync.js');

// ---- the packs as read ----
assert.deepEqual(wordPacks({}), []);
assert.deepEqual(wordPacks({ prompt_words: 'a, b', prompt_weight: 0.7 }), [{ name: '', words: ['a', 'b'], weight: 0.7 }], 'old data: one pack');
const two = wordPacks({ prompt_packs: [{ name: '', words: 'a, b', weight: null }, { name: '夜', words: 'n, m', weight: 0.6 }, { words: '' }] });
assert.deepEqual(two.map(pack => pack.name), ['', '夜'], 'an empty pack is dropped');
assert.deepEqual(officialWords({ trainedWords: ['x'], prompt_words: 'mine' }), ['x']);
assert.deepEqual(everyWord({ prompt_packs: [{ words: 'a, b' }, { words: 'b, c' }], prompt_words: 'a, b' }), ['a', 'b', 'c']);
assert.equal(activePack(two, 'girl, n, m'), 1);
assert.equal(activePack(two, 'girl, n'), 1, 'most of it');
assert.equal(activePack(two, 'girl'), 0, 'none: the default');

// ---- Current node's card ----
const toast = () => document.querySelectorAll('.anomalous-mixer-toast').at(-1);
const posts = () => server.writes('/anomalous/update_metadata').map(call => JSON.parse(call.body).prompt_packs);
const zone = document.createElement('div');
document.body.append(zone);
const meta = { ...META['ink.safetensors'] };
const place = { type: 'loras', path_idx: 0, subfolder: '/', filename: 'ink.safetensors' };
assert.equal(renderLoraWordsCard(zone, { node: lora, name: 'ink.safetensors', meta, place }), true, 'shown with no pack');
const card = () => zone.querySelector('.anomalous-lorawords');
assert.ok(!card().textContent.includes(t('loraPacksEmpty')) && card().textContent.includes(t('loraPackOfficial')));
assert.equal(card().querySelectorAll('.anomalous-lora-tick input').filter(box => box.checked).length, 2, 'both ticks on at first');

const prefsDisclosure = card().querySelector('details');
assert.ok(prefsDisclosure && !prefsDisclosure.open);
fire(buttonNamed(card(), 'inkstyle'), 'click');
assert.ok(pos.widgets[0].value.includes('inkstyle'));
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
steps.length = 0;

// A new pack: the trigger words brought in, own words after them, a weight; Save and put in.
fire(buttonNamed(card(), t('loraPackCreate')), 'click');
const form = () => card().querySelector('.anomalous-lorapack-form');
assert.ok(form());
fire(buttonNamed(form(), t('loraPackTakeOfficial')), 'click');
const words = () => form().querySelector('.anomalous-lorapack-words');
assert.equal(words().value, 'inkstyle, ');
words().value += 'brush strokes, shared';
form().querySelector('.anomalous-lorapack-weight').value = '0.65';
fire(buttonNamed(form(), t('loraPackSaveAndPut')), 'click');
for (let i = 0; i < 6; i++) await settle();
assert.deepEqual(posts().at(-1), [{ name: '', words: 'inkstyle, brush strokes, shared', weight: 0.65 }]);
assert.equal(pos.widgets[0].value, 'girl, shared, inkstyle, brush strokes', 'its words in once');
assert.deepEqual([lora.widgets[1].value, lora.widgets[2].value], [0.65, 0.65]);
assert.deepEqual([neg.widgets[0].value, other.widgets[1].value], ['blurry', 1], 'nothing else changed');
assert.deepEqual(steps, ['step'], 'one Ctrl+Z step');
assert.ok(toast().textContent.includes(t('loraAutoAdded', { words: 'inkstyle, brush strokes' })) && toast().textContent.includes(t('loraAutoWeighted', { weight: 0.65 })));
assert.ok(card().querySelector('.anomalous-lorapack-tab.is-in'), 'its tab marked: in the prompt');
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
assert.equal(pos.widgets[0].value, 'girl, shared');
assert.equal(lora.widgets[1].value, 1);
fire(buttonNamed(card(), t('loraPackPut')), 'click');
await settle();
assert.equal(pos.widgets[0].value, 'girl, shared, inkstyle, brush strokes', 'put in again from the card');

// A second pack, saved; switching to it takes the first one's words out, the word another LoRA uses stays.
fire(buttonNamed(card(), t('loraPackNew')), 'click');
form().querySelector('.anomalous-lorapack-name').value = '夜晚';
words().value = 'night, moon';
fire(form(), 'submit');
for (let i = 0; i < 4; i++) await settle();
assert.deepEqual(posts().at(-1).map(pack => pack.name), ['', '夜晚']);
assert.equal(card().querySelector('.anomalous-lorapack-tab[aria-pressed="true"]').textContent, '夜晚', 'the new pack shown');
assert.equal(pos.widgets[0].value, 'girl, shared, inkstyle, brush strokes', 'Save alone writes nothing');
steps.length = 0;
fire(buttonNamed(card(), t('loraPackSwitch')), 'click');
for (let i = 0; i < 4; i++) await settle();
assert.equal(pos.widgets[0].value, 'girl, shared, night, moon');
assert.equal(lora.widgets[1].value, 0.65, 'no weight in this pack: the strength stays');
assert.deepEqual(steps, ['step']);
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
assert.equal(pos.widgets[0].value, 'girl, shared, inkstyle, brush strokes', 'Undo: the first pack back');

// The words tick off: the other pack's words stay.
const tickIn = (root, key) => root.querySelectorAll('.anomalous-lora-tick input').find(box => box.dataset.pref === key);
const wordsTick = tickIn(card(), 'words');
wordsTick.checked = false;
fire(wordsTick, 'change');
assert.equal(loraSyncPrefs().words, false, 'remembered');
fire(buttonNamed(card(), t('loraPackSwitch')), 'click');
for (let i = 0; i < 4; i++) await settle();
assert.equal(pos.widgets[0].value, 'girl, shared, inkstyle, brush strokes, night, moon');
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
const back = tickIn(card(), 'words');
back.checked = true;
fire(back, 'change');

// Make default, Delete with Undo.
fire(buttonNamed(card(), t('loraPackMakeDefault')), 'click');
for (let i = 0; i < 4; i++) await settle();
assert.deepEqual(posts().at(-1).map(pack => pack.name), ['夜晚', '']);
assert.equal(META['ink.safetensors'].prompt_words, 'night, moon', 'the default is what the model editor shows');
fire(buttonNamed(card(), t('loraPackDelete')), 'click');
for (let i = 0; i < 4; i++) await settle();
assert.equal(posts().at(-1).length, 1);
assert.ok(toast().textContent.includes(t('loraPackDeleted', { name: '夜晚' })));
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
for (let i = 0; i < 4; i++) await settle();
assert.deepEqual(posts().at(-1).map(pack => pack.name), ['夜晚', ''], 'back as it was');

// The form's checks: nothing written, nothing sent.
const sent = posts().length;
fire(buttonNamed(card(), t('loraPackNew')), 'click');
fire(form(), 'submit');
assert.equal(form().querySelector('.anomalous-lorapack-note').textContent, t('loraPackNeedWords'));
words().value = 'x';
form().querySelector('.anomalous-lorapack-weight').value = '12';
fire(form(), 'submit');
assert.equal(form().querySelector('.anomalous-lorapack-note').textContent, t('loraPackBadWeight'));
fire(form(), 'keydown', { key: 'Escape' });
assert.equal(form(), null, 'Esc leaves the form');
await settle();
assert.equal(posts().length, sent);

// Not ComfyUI's own loader (rgthree's rows): only the default's words, as before; nothing at all: no card.
const power = add(8, 'Power Lora Loader (rgthree)', ['model'], ['MODEL'], []);
assert.equal(renderLoraWordsCard(zone, { node: power, name: 'ink.safetensors', meta: { trainedWords: [] }, place }), false);

// ---- what goes with a LoRA from the picker ----
const lone = loader(9, 'new.safetensors');
const swap = async (node = lora) => {
    node.widgets[0].value = 'new.safetensors';
    const packs = await readLoraPacks(graph, ['new.safetensors', 'old.safetensors']);
    return syncLoraChange(graph, packs, { added: [{ node, name: 'new.safetensors' }], removed: ['old.safetensors'] });
};
const reset = () => {
    pos.widgets[0].value = 'girl, oldword, shared';
    for (const node of [lora, lone]) [node.widgets[1].value, node.widgets[2].value] = [1, 1];
    steps.length = 0;
};
reset();
let result = await swap();
assert.equal(pos.widgets[0].value, 'girl, shared, newword', 'new words in, the old ones out, the shared one kept');
assert.deepEqual([lora.widgets[1].value, lora.widgets[2].value], [0.7, 0.7]);
assert.deepEqual(steps, [], 'not recorded: the picker records the swap with it');
tellLoraSync(result);
for (const said of [t('loraAutoAdded', { words: 'newword' }), t('loraAutoRemoved', { words: 'oldword' }), t('loraAutoWeighted', { weight: 0.7 })]) {
    assert.ok(toast().textContent.includes(said), said);
}
fire(buttonNamed(toast(), t('loraSyncUndo')), 'click');
assert.equal(pos.widgets[0].value, 'girl, oldword, shared');
assert.equal(lora.widgets[1].value, 1);

// Ticks off: that part is left alone.
const ticks = loraSyncTicks();
const tickOf = key => tickIn(ticks, key);
tickOf('words').checked = false;
fire(tickOf('words'), 'change');
reset();
result = await swap();
assert.equal(pos.widgets[0].value, 'girl, oldword, shared', 'words off: the prompt as it was');
assert.equal(lora.widgets[1].value, 0.7, 'the weight still set');
tickOf('weight').checked = false;
fire(tickOf('weight'), 'change');
reset();
assert.equal(await swap(), null, 'both off: nothing');
assert.equal(lora.widgets[1].value, 1);
assert.deepEqual(loraSyncTicks().querySelectorAll('input').map(box => box.checked), [false, false], 'remembered for the next picker');
for (const key of ['words', 'weight']) {
    tickOf(key).checked = true;
    fire(tickOf(key), 'change');
}

// Wired to no prompt: no word written, Copy offered; the weight still set, with Undo.
reset();
result = await swap(lone);
assert.equal(pos.widgets[0].value, 'girl, oldword, shared');
assert.deepEqual(result.unwritten, ['newword', 'shared']);
assert.equal(lone.widgets[1].value, 0.7);
tellLoraSync(result);
assert.ok(toast().textContent.includes(t('loraAutoNoTarget')));
assert.ok(buttonNamed(toast(), t('loraSyncCopy')) && buttonNamed(toast(), t('loraSyncUndo')));

await settle();
assert.deepEqual(nativeCalls, []);
console.log('lora_packs: ok');
process.exit(0);

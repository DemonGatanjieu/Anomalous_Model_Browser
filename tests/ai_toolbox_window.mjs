// node tests/ai_toolbox_window.mjs — "给 AI 的素材" (ui_ai_toolbox.js) as a person uses it, with the real modules and
// texts: a press on a card takes the thing along and another puts it back; the right column lists what goes along,
// the newest on top, each with the line that says what the AI should do with it; 详情 shows one thing in full there
// without taking it along, and the way back; models and a combo's model go by AMB's names, never the file's.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const model = (file, name, more = {}) => ({ id: `checkpoints:0:${file}`, name, file, type: 'checkpoints', group: 'checkpoints', base: 'Anima', words: [], cover: '', folder: '', ai_name: '', metadata: {}, ...more });
const CATALOG = {
    models: [model('anima_v10.safetensors', 'Anima base'), model('wai_v150.safetensors', 'WAI Illustrious', { base: 'Illustrious', metadata: { version_name: 'v15.0' } })],
    combos: [{ name: 'Fennec days', model: 'anima_v10.safetensors', loras: ['a.safetensors', 'b.safetensors'], base: 'Anima', prompt: 'fennec girl', cover: '', image: null }],
    workflows: [{ name: 'Two stages', filename: 'recipe_1.json', tags: [], notes: '', partial: false, nodes: 16, base: 'anima_v10.safetensors', prompt: 'a lake', negative: 'blurry', cover_asset: null, thumbnail: null, image: null }],
    prompts: [], ways: {},
};
const server = recordingFetch((call) => {
    if (call.url.startsWith('/anomalous/ai_toolbox?kind=all')) return CATALOG;
    if (call.url.startsWith('/anomalous/ai_toolbox/favorites')) return { favorites: call.body ? JSON.parse(call.body) : {} };
    if (call.url.startsWith('/anomalous/ai_model_choice')) return { paragraphs: [], picked: [], name: '' };
    if (call.url.startsWith('/anomalous/quick_index')) return { models: [{ type: 'checkpoints', path_idx: 0, subfolder: '', filename: 'anima_v10.safetensors', name: 'Anima base', civitai_name: '', version_name: '' }] };
    if (call.url.startsWith('/anomalous/ai_blocks')) return { blocks: [] };
    return {};
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
globalThis.__loadOrderStand = new Proxy({}, { get: (own, key) => (key === 'then' ? undefined : () => undefined) });

const { translate: t } = await import('../web/modules/locales.js');
const { openToolbox } = await import('../web/modules/ui_ai_toolbox.js');

const box = document.createElement('div');
let refs = [];
let room = 3;
const tell = () => box.dispatchEvent(new Event('anomalous-refs'));
const at = (kind, id) => refs.find(ref => ref.kind === kind && ref.id === id);
box.refs = {
    has: (kind, id) => Boolean(at(kind, id)), count: () => refs.length, countOf: kind => refs.filter(ref => ref.kind === kind).length,
    itemsOf: kind => refs.filter(ref => ref.kind === kind), items: () => refs.map(ref => ({ ...ref })), noteOf: (kind, id) => at(kind, id)?.note || '',
    setNote: (kind, id, note) => { at(kind, id).note = note; return true; }, room: () => room - refs.length,
    add(item) { if (room <= refs.length) return false; refs.push({ kind: item.kind, id: item.id, label: item.title, item, note: '' }); tell(); return true; },
    remove(kind, id) { refs = refs.filter(ref => ref !== at(kind, id)); tell(); },
};
const all = selector => document.querySelectorAll(selector);
const card = name => all('.anomalous-tb-card').find(node => node.textContent.includes(name));
const going = () => all('.anomalous-tb-got-name').map(node => node.children[0].textContent);
const kindTab = kind => all('.anomalous-tb-kind').find(node => node.textContent.includes(t(`aiToolboxKind_${kind}`)));

await openToolbox({ id: '', title: 'New' }, () => {}, { kind: 'models', messageBox: box });
await settle();
assert.ok(card('Anima base') && card('WAI Illustrious'));
assert.ok(!card('Anima base').textContent.includes('safetensors'), 'no file names on a card');
assert.ok(document.body.textContent.includes(t('aiTbPaneTips')), 'nothing goes along yet: how it works');

// a press takes along, the newest on top; the note belongs to the thing
fire(card('Anima base'), 'click');
fire(card('WAI Illustrious'), 'keydown', { key: 'Enter' });
assert.deepEqual(going(), ['WAI Illustrious', 'Anima base']);
assert.equal(card('Anima base').getAttribute('aria-pressed'), 'true');
const note = all('.anomalous-tb-got .anomalous-tb-note-input')[1];
note.value = 'for the faces';
fire(note, 'input');
assert.equal(at('models', 'checkpoints:0:anima_v10.safetensors').note, 'for the faces');

// 详情 takes nothing along and has the way back
fire(card('Anima base'), 'click');
assert.deepEqual(going(), ['WAI Illustrious'], 'pressed again: put back');
fire(card('Anima base').querySelector('.anomalous-tb-open'), 'click');
assert.equal(refs.length, 1);
assert.ok(all('.anomalous-tb-detail')[0].textContent.includes('Anima base') && !going().length);
fire(all('.anomalous-tb-take')[0], 'click');
assert.equal(refs.length, 2, 'from its detail too');
fire(all('.anomalous-tb-back')[0], 'click');
assert.deepEqual(going(), ['Anima base', 'WAI Illustrious']);

// the other kinds: a combo and a workflow by their model's name, a prompt alone
fire(kindTab('combos'), 'click');
await settle();
assert.ok(card('Fennec days').textContent.includes('Anima base') && !card('Fennec days').textContent.includes('safetensors'));
fire(kindTab('workflows'), 'click');
fire(card('Two stages'), 'click');
assert.equal(refs.length, 3);
fire(kindTab('combos'), 'click');
fire(card('Fennec days'), 'click');
assert.equal(refs.length, 3, 'full');
assert.ok(document.body.textContent.includes(t('aiTbMessageFull', { max: 3 })));
fire(all('.anomalous-tb-got-x')[0], 'click');
assert.deepEqual(going(), ['Anima base', 'WAI Illustrious']);
assert.ok(!document.body.textContent.includes(t('aiTbMessageFull', { max: 3 })), 'room again');
assert.equal(all('.anomalous-tb-modes').length, 0, 'a task not made yet has no rule to keep');

fire(buttonNamed(document.body, t('aiTbDone')), 'click');
await settle();
assert.equal(all('.anomalous-tb').length, 0);
console.log('ai_toolbox_window: ok');

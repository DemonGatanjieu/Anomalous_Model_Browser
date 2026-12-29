// A combo's editor as it runs (ui_notebook_editor.js and what it is made of): a word pack put in from a model's card and
// taken out, a LoRA taken out and put back, several added in one go, a main model of another base, a missing model, the
// prompt's Undo, words typed and not entered kept, a node group's model changed for this placing only; what the card is of,
// its note and a LoRA's strength.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const model = (type, name, title, base, words) => ({ type, path_idx: 0, subfolder: '', filename: `${name}.safetensors`, preview_url: `/${name}.png`,
    metadata: { custom_name: title, baseModel: base, ...(words ? { prompt_packs: [{ name: '常用', words }] } : {}) } });
const MODELS = {
    checkpoints: [],
    diffusion_models: [model('diffusion_models', 'castle', '城堡', 'Anima', 'masterpiece, best quality'), model('diffusion_models', 'old', '旧底模', 'SDXL 1.0')],
    loras: [model('loras', 'ink', '墨线', 'Anima', 'ink wash, thick outline'), model('loras', 'glow', '暖光', 'Anima'), model('loras', 'line', '线稿', 'Anima')],
};
const all = Object.values(MODELS).flat();
const server = recordingFetch(call => {
    if (call.url.startsWith('/anomalous/type_models')) return { models: MODELS[new URL(call.url, 'http://x').searchParams.get('type')] || [] };
    if (call.url.startsWith('/anomalous/quick_index')) return { models: all.map(({ metadata, ...item }) => ({ ...item, name: metadata.custom_name, base: metadata.baseModel })) };
    if (!call.url.startsWith('/anomalous/resolve_paths_to_previews')) return {};
    const { paths } = JSON.parse(call.body);
    return { models: Object.fromEntries(paths.map(path => [path, all.find(item => item.filename === path)]).filter(([, found]) => found)) };
});
installPage({ fetch: server.fetch });
globalThis.Node = document.createElement('div').constructor;
globalThis.Option = function Option(label, value) {
    return Object.assign(document.createElement('option'), { textContent: label, value });
};
globalThis.LiteGraph = { registered_node_types: {} };
const app = { graph: { _nodes: [] }, canvas: {} };
globalThis.__loadOrderStand = new Proxy(app, { get: (target, key) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined) });

const { translate: t } = await import('../web/modules/locales.js');
const { STRUCTURED } = await import('../web/modules/combo_slots.js');
const { renderNotebookEditor } = await import('../web/modules/ui_notebook_editor.js');

let saves = 0;
const owner = { nbEditor: document.createElement('div'), comboTitle: document.createElement('div'), async saveCurrentNotebook() { saves++; return true; } };
document.body.append(owner.comboTitle, owner.nbEditor);
const open = async (data) => {
    owner.currentNotebook = { name: data.name, data };
    renderNotebookEditor.call(owner);
    for (let i = 0; i < 6; i++) await settle();
    return data;
};
const wait = async () => { for (let i = 0; i < 6; i++) await settle(); };
const cards = () => owner.nbEditor.querySelectorAll('.amb-combo-item');
const names = () => cards().map(card => card.querySelector('.amb-combo-item-name').textContent);
const labels = () => cards().map(card => card.querySelector('.amb-combo-item-label').textContent);
const card = name => cards().find(item => item.querySelector('.amb-combo-item-name').textContent === name);
const press = async (root, label) => { fire(buttonNamed(root, label), 'click'); await wait(); };
const packs = name => card(name).querySelectorAll('.amb-combo-word');
const picker = () => document.querySelectorAll('.anomalous-structure-model');
const choice = title => picker().find(item => item.textContent.includes(title));

// ---- a default combo ----
const [castle, oldBase] = MODELS.diffusion_models;
const [ink, glow] = MODELS.loras;
const gone = { ...model('loras', 'gone', '', 'Anima'), preview_url: '', metadata: {} };
const data = await open({ name: '山村', baseModel: 'Anima', mainModel: castle, loras: [ink, gone], promptEn: 'a village, rain' });
assert.equal(owner.comboTitle.querySelector('.amb-combo-title-name').textContent, '山村', 'the name is in the page\'s bar');
assert.deepEqual(labels(), [t('mainModel'), 'LoRA 1', 'LoRA 2']);
const missing = name => !card(name).querySelector('.amb-combo-item-missing').hidden;
assert.ok(missing('gone'), 'a model this computer lacks says so');
assert.ok(!missing('城堡') && !missing('墨线'), 'one it has says nothing');

// The note and the strength go into the file as they are written.
const note = owner.nbEditor.querySelector('.amb-combo-note');
note.value = '下雨的山村';
fire(note, 'input');
assert.equal(data.note, '下雨的山村');
const strength = card('墨线').querySelector('input');
assert.equal(strength.value, '1');
Object.assign(strength, { value: '0.65', valueAsNumber: 0.65 }); // the fake page has no numbers of its own
fire(strength, 'input'); await wait();
assert.equal(data.loras[0].strength, 0.65);
assert.equal(data.loras[1].strength, undefined, 'the other as it was');
assert.equal(data.promptEn, 'a village, rain');

// A word pack from the card: into the prompt, then out again.
assert.equal(packs('墨线')[0].getAttribute('aria-pressed'), 'false');
fire(packs('墨线')[0], 'click'); await wait();
assert.ok(data.promptEn.includes('ink wash, thick outline') && data.promptEn.includes('a village, rain'), data.promptEn);
assert.equal(packs('墨线')[0].getAttribute('aria-pressed'), 'true');
fire(packs('墨线')[0], 'click'); await wait();
assert.equal(data.promptEn, 'a village, rain');
assert.equal(packs('墨线')[0].getAttribute('aria-pressed'), 'false');

// Undo takes back the last change of the prompt.
await press(owner.nbEditor.querySelector('.amb-combo-part.is-prompts'), t('promptStudioUndo'));
assert.ok(data.promptEn.includes('ink wash'), 'the pack is back');
await press(owner.nbEditor.querySelector('.amb-combo-part.is-prompts'), t('promptStudioUndo'));
assert.equal(data.promptEn, 'a village, rain');

// A LoRA taken out comes back where it was.
let before = saves;
await press(card('墨线'), t('comboRemove'));
assert.deepEqual(data.loras.map(lora => lora.filename), ['gone.safetensors']);
assert.equal(saves, before + 1, 'saved at once');
await press(document.querySelector('.anomalous-mixer-toast'), t('activityUndo'));
assert.deepEqual(data.loras.map(lora => lora.filename), ['ink.safetensors', 'gone.safetensors']);

// Several added in one go; one pressed again goes out.
fire(owner.nbEditor.querySelectorAll('.amb-combo-add').at(-1), 'click'); await wait();
fire(choice('暖光'), 'click'); await wait();
fire(choice('线稿'), 'click'); await wait();
fire(choice('线稿'), 'click'); await wait();
assert.equal(choice('墨线').getAttribute('aria-pressed'), 'true', 'one already in it is marked');
await press(document.body, t('comboPickDone'));
assert.equal(picker().length, 0, 'Done closes the window');
assert.deepEqual(names(), ['城堡', '墨线', 'gone', '暖光']);

// Another main model: the base follows it, the LoRAs stay and say they are of another one.
await press(card('城堡'), t('comboChange'));
if (!choice('旧底模')) { fire(document.querySelectorAll('.anomalous-structure-bases button').find(item => item.textContent.startsWith(t('comboPickAllBases'))), 'click'); await wait(); }
fire(choice('旧底模'), 'click'); await wait();
assert.equal(data.mainModel.filename, oldBase.filename);
assert.equal(data.baseModel, 'SDXL 1.0');
assert.equal(data.loras.length, 3);
assert.ok(card('暖光').textContent.includes(t('comboBaseDiffers', { base: 'Anima' })));
assert.equal(glow.metadata.baseModel, 'Anima');

// Words typed and not entered are in once the editor is left.
owner.nbEditor.querySelector('.anomalous-ps-add').value = 'morning fog';
await owner.comboPrompts.settle();
assert.equal(data.promptEn, 'a village, rain, morning fog');

// ---- a node group ----
const group = await open({ name: '一组', kind: STRUCTURED, covers: {}, values: { m: 'castle.safetensors', l: 'ink.safetensors', n: 'blurry', p: 'a lake' }, structure: {
    nodes: [{ key: 1, type: 'UNETLoader', widgets: [['unet_name', 'castle.safetensors']] }, { key: 2, type: 'LoraLoaderModelOnly', widgets: [['lora_name', 'ink.safetensors'], ['strength_model', 0.65]] },
        { key: 3, type: 'CLIPTextEncode', widgets: [] }, { key: 4, type: 'CLIPTextEncode', widgets: [] }],
    links: [{ from: 1, to: 2 }], open: [],
    slots: [{ id: 'n', node: 3, name: 'text', kind: 'text', role: 'negative', label: '' }, { id: 'p', node: 4, name: 'text', kind: 'text', role: 'positive', label: '' },
        { id: 'l', node: 2, name: 'lora_name', kind: 'model', folder: 'loras', label: '' }, { id: 'm', node: 1, name: 'unet_name', kind: 'model', folder: 'diffusion_models', label: '' }],
} });
assert.deepEqual(names(), ['城堡', '墨线'], 'in the order the models flow');
assert.ok(card('墨线').textContent.includes('0.65'), 'the node\'s own strength is shown, not edited');
assert.deepEqual(owner.nbEditor.querySelectorAll('.anomalous-ps-role').map(role => role.textContent), [t('recipePromptRolePositive'), t('recipePromptRoleNegative')]);
before = saves;
await press(card('墨线'), t('comboPick'));
fire(choice('线稿'), 'click'); await wait();
assert.deepEqual(names(), ['城堡', '线稿']);
assert.ok(card('线稿').textContent.includes(t('comboSwapOnce')));
assert.equal(group.values.l, 'ink.safetensors', 'the combo is as it was');
assert.equal(saves, before);
assert.equal(owner.nbEditor.placementValues().l, 'line.safetensors', 'this placing has the new one');
await press(card('线稿'), t('modelEditReset'));
assert.deepEqual(names(), ['城堡', '墨线']);
assert.equal(owner.nbEditor.placementValues(), null);
await press(card('墨线'), t('comboPick'));
fire(choice('线稿'), 'click'); await wait();
await press(card('线稿'), t('comboFromSelectionSave'));
assert.equal(group.values.l, 'line.safetensors', 'kept once asked to');
fire(packs('城堡')[0], 'click'); await wait();
assert.ok(group.values.p.includes('masterpiece, best quality'), 'a pack goes into the positive box');
assert.equal(group.values.n, 'blurry');
assert.equal(owner.nbEditor.querySelectorAll('.amb-combo-disclosure').length, 0, 'its nodes are all on the page: none is listed again');

// Nodes that are neither a model nor a prompt are listed for the numbers they hold, one without any is not.
await open({ name: '带采样', kind: STRUCTURED, covers: {}, values: { m: 'castle.safetensors' }, structure: { links: [],
    nodes: [{ key: 1, type: 'UNETLoader', widgets: [['unet_name', 'castle.safetensors']] }, { key: 2, type: 'KSampler', widgets: [['steps', 28], ['cfg', 4.5]] }, { key: 3, type: 'VAEDecode', widgets: [] }],
    open: [{ node: 2, name: 'positive', type: 'CONDITIONING' }], slots: [{ id: 'm', node: 1, name: 'unet_name', kind: 'model', folder: 'diffusion_models', label: '' }] } });
assert.deepEqual(owner.nbEditor.querySelectorAll('.amb-combo-node').map(row => row.querySelector('strong').textContent), ['KSampler']);
const folded = owner.nbEditor.querySelector('.amb-combo-disclosure');
assert.ok(folded.querySelector('summary').textContent === t('comboStructureOthers', { count: 1 }) && folded.textContent.includes('28') && folded.textContent.includes('4.5'));
assert.ok(owner.nbEditor.querySelector('.amb-combo-wire').title.includes('KSampler'), 'which input is to be wired is said where the reminder stands');

// ---- the models of a card on the Characters page (ui_cast_models.js) ----
const { castModels } = await import('../web/modules/ui_cast_models.js');
const { withoutWords } = await import('../web/modules/cast_cards.js');
const older = { mainModel: null, loras: [{ subfolder: '', filename: 'ink.safetensors', strength: 0.65, clip: 0.4, note: '别超 0.7' }] };
let kept = 0;
const theirs = castModels(older, { main: true, changed: () => { kept += 1; }, words: { text: () => '', add() {} } });
document.body.append(theirs.element);
await wait();
assert.deepEqual([theirs.element.querySelector('input').value, theirs.element.querySelector('.amb-cast-note-words').value], ['0.65', '别超 0.7'], 'a LoRA that does not say it is one is shown as one');
assert.ok(!theirs.element.querySelector('.amb-cast-note').classList.contains('is-empty'), 'a note that is written stands out');
await press(theirs.element, t('castModelsChange'));
fire(choice('线稿'), 'click'); await wait();
assert.deepEqual([older.loras.map(lora => [lora.type, lora.filename, lora.strength, lora.clip, lora.note]), kept], [[['loras', 'line.safetensors', 0.65, 0.4, undefined]], 1], 'the other one is as strong, the note was about the first');
assert.ok(theirs.element.querySelector('.amb-cast-note').classList.contains('is-empty'), 'nothing written: a quiet line');
await press(document.querySelector('.anomalous-mixer-toast'), t('activityUndo'));
assert.deepEqual([older.loras.length, older.loras[0].filename, older.loras[0].note, kept], [1, 'ink.safetensors', '别超 0.7', 2]);

// The words a model knows are ticked while they are in the prompt; a press puts in what is missing, another takes them out.
let prompt = 'a village, (ink wash:1.2)';
const words = { text: () => prompt, add: (text) => { prompt += `, ${text}`; }, drop: (gone) => { prompt = withoutWords(prompt, gone); } };
const knows = castModels({ mainModel: null, loras: [{ type: 'loras', subfolder: '', filename: 'ink.safetensors', strength: 1 }] }, { words });
document.body.append(knows.element);
await wait();
const chip = () => knows.element.querySelector('.amb-cast-word');
assert.deepEqual([chip().getAttribute('aria-pressed'), chip().textContent], ['false', '常用ink wash, thick outline'], 'one of its words is missing');
fire(chip(), 'click'); await wait();
assert.deepEqual([prompt, chip().getAttribute('aria-pressed'), chip().textContent], ['a village, (ink wash:1.2), thick outline', 'true', '常用ink wash, thick outline'], 'it stays where it is, ticked');
fire(chip(), 'click'); await wait();
assert.deepEqual([prompt, chip().getAttribute('aria-pressed')], ['a village', 'false']);

// Its base model is said where the card is for another, and nowhere else.
for (const [base, said] of [['', false], ['Anima', false], ['Krea', true]]) {
    const beside = castModels({ mainModel: null, loras: [{ type: 'loras', subfolder: '', filename: 'glow.safetensors', strength: 1 }] }, { base: () => base, words: { text: () => '', add() {} } });
    document.body.append(beside.element);
    await wait();
    assert.equal(!beside.element.querySelector('.amb-cast-tag').hidden, said, base);
}

console.log('combo editor: ok');
process.exit(0);

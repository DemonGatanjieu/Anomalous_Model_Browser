// What the Tab list says (web/modules/tab_names.js): plain names in AMB's language, which goes with ComfyUI's; ComfyUI's own where it
// speaks one AMB does not; or, asked for, all in English with ComfyUI's English names, which only the server has.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, next) {
        return specifier.endsWith('scripts/app.js') ? { url: 'virtual:app.js', shortCircuit: true } : next(specifier, context);
    },
    load(url, context, next) {
        return url === 'virtual:app.js' ? { format: 'module', shortCircuit: true, source: 'export const app = globalThis.app;' } : next(url, context);
    },
});
const kept = new Map(), titles = { CLIPTextEncode: 'CLIP文本编码', ModelSamplingSD3: '采样算法（SD3）', ModelSamplingAuraFlow: '采样算法（AuraFlow）', PackNode: 'Pack Node' };
let locale = 'zh', asked = 0, english = { CLIPTextEncode: 'CLIP Text Encode (Prompt)' };
globalThis.localStorage = { get length() { return kept.size; }, key: at => [...kept.keys()][at], getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
globalThis.window = globalThis;
globalThis.addEventListener = globalThis.dispatchEvent = () => true;
globalThis.MutationObserver = class { observe() {} };
globalThis.app = { extensionManager: { setting: { get: id => (id === 'Comfy.Locale' ? locale : undefined) } } };
globalThis.LiteGraph = { registered_node_types: Object.fromEntries(Object.entries(titles).map(([type, title]) => [type, { title }])) };
globalThis.document = { documentElement: { classList: { contains: () => false, toggle() {}, add() {}, remove() {} }, style: {} }, getElementById: () => null };
globalThis.fetch = async (url) => { asked += 1; assert.equal(url, '/anomalous/next_nodes?names=1'); return english ? { ok: true, json: async () => english } : { ok: false, status: 500 }; };
console.warn = () => {};

const { followComfyLanguage } = await import('../web/modules/interface_settings.js');
const { apart, calledInput, calledNode, canSwitch, readNames, say, setTabEnglish, tabInEnglish } = await import('../web/modules/tab_names.js');
const named = type => calledNode({ type, title: titles[type] });
const node = { inputs: [{ name: 'latent_image', localized_name: 'Latent图像' }, { name: 'model' }] };

// In a Chinese ComfyUI: plain Chinese names, also for what ComfyUI itself leaves in English; a pack's node keeps its own.
followComfyLanguage();
assert.deepEqual(['CLIPTextEncode', 'EasyCache', 'FaceDetailer', 'PackNode'].map(named), ['提示词', '跳步加速（EasyCache）', '脸部精修', 'Pack Node']);
assert.deepEqual(['latent_image', 'model', 'gone'].map(name => calledInput(node, name)), ['Latent图像', 'model', 'gone']);
assert.match(say('tabFoot'), /换/);
// Two of one name are told apart by what their titles have in brackets, else by their type; one alone, and what is no node, are left as they are.
const rows = types => types.map(type => ({ type, name: named(type) }));
assert.deepEqual(apart([...rows(['ModelSamplingSD3', 'ModelSamplingAuraFlow', 'PackNode']), { name: '采样偏移' }]).map(row => row.name),
    ['采样偏移（SD3）', '采样偏移（AuraFlow）', 'Pack Node', '采样偏移']);
assert.deepEqual(apart([{ type: 'PackNode', name: 'A' }, { type: 'Other', name: 'A' }]).map(row => row.name), ['A（PackNode）', 'A（Other）']);

// Nothing is read before English is asked for; then once. A server that does not say leaves the names of the canvas.
await readNames();
assert.equal(asked, 0);
assert.ok(canSwitch());
setTabEnglish(true);
const names = english;
english = null;
await readNames();
assert.equal(named('CLIPTextEncode'), 'CLIP文本编码');
english = names;
await readNames();
await readNames();
assert.equal(asked, 2);
assert.deepEqual([named('CLIPTextEncode'), named('PackNode'), calledInput(node, 'latent_image')], ['CLIP Text Encode (Prompt)', 'Pack Node', 'latent_image']);
assert.match(say('tabFoot'), /leave/);

// ComfyUI switched to English: there is nothing to switch from, and the names are the plain ones.
locale = 'en';
followComfyLanguage();
assert.deepEqual([canSwitch(), tabInEnglish(), named('CLIPTextEncode')], [false, false, 'Prompt']);
// In a language AMB does not speak ComfyUI's own names are the ones understood.
locale = 'ja';
setTabEnglish(false);
titles.CLIPTextEncode = 'CLIPテキストエンコード';
followComfyLanguage();
assert.deepEqual([canSwitch(), named('CLIPTextEncode')], [true, 'CLIPテキストエンコード']);
console.log('tab_names: ok');

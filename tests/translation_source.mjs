// The translation source (web/modules/translation_provider.js, translation_service.js): the provider chosen is
// remembered and sent with every translation, a cached translation by another provider is not reused, and the
// pill's state says truthfully which provider translated, a fall back and a failure (with why).
import assert from 'node:assert/strict';
import { i18n } from '../web/modules/locales.js';

const stored = new Map();
globalThis.localStorage = {
    getItem: key => (stored.has(key) ? stored.get(key) : null),
    setItem: (key, value) => stored.set(key, String(value)),
    removeItem: key => stored.delete(key),
};
const sent = [];
let answer = () => ({ status: 'success', translated: '一个女孩', engine: 'google', provider: 'auto' });
globalThis.fetch = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => answer(JSON.parse(init.body)) };
};

const provider = await import('../web/modules/translation_provider.js');
const { translatePromptText } = await import('../web/modules/translation_service.js');
const heard = [];
provider.onTranslationSource(() => heard.push(provider.sourceState(provider.translationProvider())));

// Auto until something else is chosen; nothing translated yet: idle.
assert.equal(provider.translationProvider(), 'auto');
assert.deepEqual(provider.sourceState('auto'), { provider: 'auto', engine: null, state: 'idle', code: null });

// Auto, DeepL refused its key and Google translated: the provider is sent, the pill says Google and why.
answer = () => ({ status: 'success', translated: '一个女孩', engine: 'google', provider: 'auto', deepl_error: 'bad_key' });
let result = await translatePromptText('a girl', { targetLang: 'zh-CN' });
assert.equal(result.ok, true);
assert.equal(sent.at(-1).url, '/anomalous/translate');
assert.deepEqual(sent.at(-1).body, { text: 'a girl', target_lang: 'zh-CN', provider: 'auto' });
assert.deepEqual(heard.at(-1), { provider: 'auto', engine: 'google', state: 'fell_back', code: 'bad_key' });

// The same words again come from the cache: nothing sent, nothing new said.
const before = sent.length;
await translatePromptText('a girl', { targetLang: 'zh-CN' });
assert.equal(sent.length, before);

// MyMemory chosen: remembered in the browser, the earlier answer forgotten, and Auto's cached words not reused.
provider.setTranslationProvider('mymemory');
assert.equal(stored.get('anomalous_translation_provider'), 'mymemory');
assert.deepEqual(heard.at(-1), { provider: 'mymemory', engine: 'mymemory', state: 'idle', code: null });
answer = () => ({ status: 'success', translated: '女孩', engine: 'mymemory', provider: 'mymemory' });
result = await translatePromptText('a girl', { targetLang: 'zh-CN' });
assert.equal(result.translated, '女孩');
assert.equal(sent.at(-1).body.provider, 'mymemory');
assert.deepEqual(heard.at(-1), { provider: 'mymemory', engine: 'mymemory', state: 'ok', code: null });

// A chosen provider that fails: an error naming it and why, the text left as it was, the pill marked.
provider.setTranslationProvider('deepl');
answer = () => ({ status: 'error', translated: 'a boy', provider: 'deepl', engine: 'deepl', code: 'no_key', error: 'no_key', deepl_error: 'no_key' });
result = await translatePromptText('a boy', { targetLang: 'zh-CN' });
assert.deepEqual([result.ok, result.engine, result.code, result.translated], [false, 'deepl', 'no_key', 'a boy']);
assert.deepEqual(heard.at(-1), { provider: 'deepl', engine: 'deepl', state: 'failed', code: 'no_key' });

// Every provider failing in Auto: failed, no provider to name.
assert.deepEqual(provider.sourceState('auto', { provider: 'auto', engine: null, ok: false, code: 'failed' }),
    { provider: 'auto', engine: null, state: 'failed', code: 'failed' });
// An answer from before the provider changed does not speak for the new one.
assert.equal(provider.sourceState('google', { provider: 'auto', engine: 'deepl', ok: true }).state, 'idle');
// Something unknown is not taken.
provider.setTranslationProvider('bing');
assert.equal(provider.translationProvider(), 'deepl');

// The words the pill and the menu use exist in both languages, and the names are the plain ones asked for.
const keys = ['translatePillLabel', 'translateMenuTitle', 'translateChoiceAuto', 'translateSourceAuto', 'translateSourceDeepl',
    'translateSourceGoogle', 'translateSourceMymemory', 'translateSourceAutoBy', 'translateSourceAutoTip', 'translateSourceAutoByTip',
    'translateSourceFellBack', 'translateSourceOnlyTip', 'translateAllFailedTip', 'translateFailedTip',
    'translateFailedToast', 'translateWhyNoKey', 'translateWhyLanguage', 'translateWhyFailed', 'translateDeeplKeySet', 'translateDeeplNoKey',
    'translateDeeplFillKey', 'translateManageKeys', 'translateDeeplNeedsKey', 'settingsDeeplKeyPlaceholder', 'settingsDeeplKeySave',
    'settingsDeeplKeyRemove', 'settingsDeeplKeyRemoveAsk'];
for (const lang of ['zh', 'en']) for (const key of keys) assert.ok(i18n[lang][key], `${lang} has no '${key}'`);
assert.equal(i18n.zh.translateSourceGoogle, '谷歌翻译（免费）');
assert.equal(i18n.en.translateSourceGoogle, 'Google Translate (free)');
assert.equal(i18n.zh.translateSourceMymemory, 'MyMemory（免费）');
assert.equal(i18n.en.translateSourceMymemory, 'MyMemory (free)');
assert.equal(i18n.zh.translateChoiceAuto, '自动（优先 DeepL → 谷歌 → MyMemory）');
console.log('translation source ok');

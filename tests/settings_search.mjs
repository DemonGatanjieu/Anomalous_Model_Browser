// The settings page's words: a help text is cut after its first sentence and nothing of it is lost, and a setting is
// found by its name in either language or by what people call it (web/modules/ui_settings_rows.js, ui_settings_search.js).
import assert from 'node:assert/strict';
import { splitHelp } from '../web/modules/ui_settings_rows.js';
import { WORDS, holds, wordsFor } from '../web/modules/ui_settings_search.js';
import { i18n } from '../web/modules/locales.js';
import '../web/modules/locales_gallery.js'; // the shield's and the gallery's words

// Short texts stand whole; long ones are cut after a sentence, not at a dot inside an address or a file name.
assert.deepEqual(splitHelp('一句话。还有一句。'), ['一句话。还有一句。', '']);
assert.deepEqual(splitHelp(''), ['', '']);
assert.deepEqual(splitHelp(undefined), ['', '']);
const long = 'The proxy, e.g. '.replace('e.g. ', '') + '127.0.0.1:7890 or model.safetensors, whichever it is. Then the rest of it, which is long.';
assert.deepEqual(splitHelp(long), ['The proxy, 127.0.0.1:7890 or model.safetensors, whichever it is.', 'Then the rest of it, which is long.']);
const endless = '没有句号的一长串说明'.repeat(9);
assert.deepEqual(splitHelp(endless), [endless, ''], 'no sentence to cut after');

// Every settings help keeps all its words, and what is shown first is short.
for (const lang of ['zh', 'en']) {
    for (const [key, text] of Object.entries(i18n[lang])) {
        if (!/^settings\w+Help$/.test(key) || text.includes('{')) continue;
        const [first, rest] = splitHelp(text);
        assert.equal((first + rest).replace(/\s/g, ''), text.replace(/\s/g, ''), `${lang}.${key} loses words`);
        assert.ok([...first].length <= (lang === 'zh' ? 60 : 125), `${lang}.${key}: a long first sentence (${first})`);
    }
}

// Found by name in both languages, any case, any order; every word typed must be there.
assert.ok(holds('代理', wordsFor('settingsProxy')));
assert.ok(holds('PROXY', wordsFor('settingsProxy')));
assert.ok(holds('address proxy', wordsFor('settingsProxy')));
assert.ok(!holds('proxy theme', wordsFor('settingsProxy')));
assert.ok(holds('ＶＰＮ', wordsFor('settingsProxy')), 'full-width letters too');
assert.ok(!holds('   ', wordsFor('settingsProxy')), 'nothing typed finds nothing');
assert.ok(holds('草稿', wordsFor('gone', '画草稿')), 'by what stands on the page');
for (const [word, key] of [['梯子', 'settingsProxy'], ['夜间', 'settingsTheme'], ['字体', 'sidebarUiScale'], ['换电脑', 'settingsBackup'], ['改名', 'settingsElseScan']]) {
    assert.ok(holds(word, wordsFor(key)), word);
}
for (const key of Object.keys(WORDS)) for (const lang of ['zh', 'en']) assert.ok(i18n[lang][key], `${lang} has no '${key}'`);
console.log('settings search: ok');

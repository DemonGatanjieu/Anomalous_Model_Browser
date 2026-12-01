// Settings -> Models & Network -> Fast engine (web/modules/ui_settings_engine.js): what each health answer of
// evolution_engine.py says to the user, and every reason the install route gives has words of its own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { i18n } from '../web/modules/locales.js';

globalThis.window = { anomalous_browser_lang: 'zh' };
const { engineSays, INSTALL_ERRORS } = await import('../web/modules/ui_settings_engine.js');
const zh = i18n.zh;
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
const health = (over) => ({ engine: 'amb-engine', available: false, reason: 'missing', source: null, platform: 'windows-x86_64',
    protocol_version: null, expected_protocol_version: 2, ...over });

// On: which one, and its protocol.
assert.equal(engineSays(health({ available: true, reason: 'ready', source: 'local', protocol_version: 2 })), fill(zh.engineOnLocal, { protocol: 2 }));
assert.equal(engineSays(health({ available: true, reason: 'ready', source: 'downloaded', protocol_version: 2 })),
    fill(zh.engineOnDownloaded, { protocol: 2 }));
// Not used: plain Python does everything, and the download is offered where an official build exists.
assert.equal(engineSays(health({})), `${zh.engineMissing}${zh.engineOffer}`); // Chinese: no space between sentences
assert.equal(engineSays(health({ reason: 'protocol_mismatch', protocol_version: 1 })), `${fill(zh.engineOld, { found: 1, need: 2 })}${zh.engineOffer}`);
assert.equal(engineSays(health({ reason: 'probe_failed' })), `${zh.engineBroken}${zh.engineOffer}`);
assert.equal(engineSays(health({ platform: null })), `${zh.engineMissing}${zh.enginePlatform}`);
assert.match(zh.engineMissing, /纯 Python 兼容模式/);
assert.match(zh.engineOffer, /SHA-256/);

// Every code engine_download.py raises (and the sandbox's, the local guard's, a missing asset's) has its words.
const route = fs.readFileSync(new URL('../api/engine_download.py', import.meta.url), 'utf8');
const codes = new Set([...route.matchAll(/DownloadError\("([a-z_]+)"\)/g)].map(match => match[1]));
for (const code of ['release_asset_missing', 'sandbox', 'local_only']) codes.add(code);
assert.ok(codes.size >= 11, [...codes].join(', '));
for (const code of codes) {
    assert.ok(INSTALL_ERRORS[code], `no words for ${code}`);
    for (const lang of ['zh', 'en']) assert.ok(i18n[lang][INSTALL_ERRORS[code]], `${lang} has no '${INSTALL_ERRORS[code]}'`);
}
for (const key of ['settingsEngine', 'settingsEngineRow', 'engineTagOn', 'engineTagPython', 'engineChecking', 'engineUnknown',
    'engineInstall', 'engineInstallAsk', 'engineInstalling', 'engineInstalled', 'engineErrFailed']) {
    for (const lang of ['zh', 'en']) assert.ok(i18n[lang][key], `${lang} has no '${key}'`);
}
console.log('settings engine ok');

// "Set Civitai key" (ui_scan_settings.js saveApiKey, used by the scan page and Settings) asks in AMB's own
// box, never the browser's prompt()/alert(): a page told to block extra dialogs got null from prompt() at
// once and the button looked dead (#33). The real module is loaded; only its imports are replaced.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';


let source = '';
for (const name of ['settings_save.js', 'ui_scan_settings.js']) source += await fs.readFile(new URL(`../web/modules/${name}`, import.meta.url), 'utf8');
source = source.replace(/^import .*;\r?\n/gm, '');
source = 'const { t, anomalousPrompt, anomalousAlert, scanIcon } = globalThis.keyHost;\n' + source;

const asked = [];
const told = [];
const sent = [];
let answer = null;
let reply = { ok: true, status: 200, data: { status: 'ok' } };
globalThis.keyHost = {
    t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
    scanIcon: () => null,
    anomalousPrompt: async (message, value, title, options) => { asked.push({ message, value, title, options }); return answer; },
    anomalousAlert: async (message, title) => { told.push({ message, title }); },
};
globalThis.prompt = () => { throw new Error('the browser prompt() was used'); };
globalThis.alert = () => { throw new Error('the browser alert() was used'); };
globalThis.fetch = async (url, init) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return { ok: reply.ok, status: reply.status, json: async () => reply.data };
};
const { saveApiKey } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

function reset(value) {
    asked.length = told.length = sent.length = 0;
    answer = value;
    reply = { ok: true, status: 200, data: { status: 'ok' } };
}

// A long key (Civitai's token-like keys run past the box's default 200 characters) is saved whole.
const longKey = 'k'.repeat(320);
reset(longKey);
assert.equal(await saveApiKey(), true);
assert.equal(asked.length, 1);
assert.equal(asked[0].message, 'scanPageApiKeyPrompt');
assert.ok(asked[0].options.maxLength >= 4096, 'room for long keys');
assert.deepEqual(sent, [{ url: '/anomalous/save_config', body: { api_key: longKey } }]);
assert.equal(sent[0].body.api_key.length, 320);
assert.deepEqual(told.map(item => item.message), ['scanPageApiKeySaved']);

// The old settings file could not be read: where it is now is said, then that the key was saved.
reset(longKey);
reply.data = { status: 'ok', kept_aside: 'config.json.unreadable-1.bak' };
assert.equal(await saveApiKey(), true);
assert.deepEqual(told.map(item => item.message), ['settingsFileKept {"file":"config.json.unreadable-1.bak"}', 'scanPageApiKeySaved']);

// Empty and OK: the key is cleared.
reset('');
assert.equal(await saveApiKey(), true);
assert.deepEqual(sent.map(item => item.body), [{ api_key: '' }]);
assert.deepEqual(told.map(item => item.message), ['scanPageApiKeyCleared']);

// Cancel or Esc (the box answers null): nothing is sent, nothing is said.
reset(null);
assert.equal(await saveApiKey(), false);
assert.equal(sent.length, 0);
assert.equal(told.length, 0);

// The server refuses: said in our box, not reported as saved.
reset('abc');
reply = { ok: true, status: 200, data: { status: 'error', message: 'disk full' } };
assert.equal(await saveApiKey(), false);
assert.equal(told.length, 1);
assert.match(told[0].message, /^scanPageApiKeyFailed .*disk full/);

// An HTTP error with an ok-looking body is still a failure.
reset('abc');
reply = { ok: false, status: 403, data: { status: 'ok' } };
assert.equal(await saveApiKey(), false);
assert.match(told[0].message, /^scanPageApiKeyFailed .*HTTP 403/);

console.log('scan_api_key: ok');

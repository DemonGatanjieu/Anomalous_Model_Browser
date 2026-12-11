// "Fill in from a link" (ui_link_fetch.js, ui_link_preview.js, link_fetch_data.js) and its ways in: the scan page's
// unmatched rows, an unmatched model's note, the model editor. A ModelScope page previewed and saved with what starts
// ticked; the user's own name, notes, AI note and cover protected; another file's fingerprint needing its own tick;
// a link to another site kept as the source link only; Esc and errors saving nothing. Real modules and texts; the
// page and the server are stand-ins, and no native dialog may open.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle } from './fake_page/dom.mjs';

let answer = () => ({});
const server = recordingFetch(call => answer(call));
installPage({ fetch: (url, options) => String(url).includes('/link_fetch/picture?')
    ? Promise.resolve({ ok: true, headers: new Map([['content-type', 'application/octet-stream']]),
        blob: async () => new Blob(['fixture'], { type: String(url).includes('index=1') ? 'video/webm' : 'image/png' }) })
    : server.fetch(url, options) });
const { translate: t } = await import('../web/modules/locales.js');
const data = await import('../web/modules/link_fetch_data.js');
const { openLinkFetch } = await import('../web/modules/ui_link_fetch.js');
const { renderInferredNote } = await import('../web/modules/model_source.js');
const { renderListPage } = await import('../web/modules/ui_scan_lists.js');

const PLACE = { type: 'loras', path_idx: 0, subfolder: '/styles', filename: '3d.safetensors' };
const SHA_FILE = '3D-lora_st2000.safetensors';

function preview({ check = { state: 'match', file: SHA_FILE }, local = {}, versions } = {}) {
    return {
        status: 'success', token: 'tok', site: 'modelscope', page: 'https://www.modelscope.cn/models/o/n', name: '3D 风格 LoRA',
        kind: 'LoRA', hint: '推荐权重 0.8', text: '现代 3D 人物 <b>LoRA</b>', more: true, chosen: '2',
        versions: versions || [
            { key: '2', name: 'st2000', base: 'Qwen 2.1', trigger: ['3D'], check,
              images: ['/anomalous/link_fetch/picture?token=tok&version=2&index=0', '/anomalous/link_fetch/picture?token=tok&version=2&index=1'] },
            { key: '1', name: 'st1000', base: 'Qwen 2.1', trigger: ['3D'], check: { state: 'unknown', file: '' }, images: [] }],
        local: { size: 9, name: '3d', custom_name: '', custom_notes: '', ai_note: '', source_url: '', info_source: 'local',
            cover: false, cover_custom: false, hash_known: true, ...local },
    };
}

const dialog = () => document.querySelector('.anomalous-linkfetch');
const overlay = () => document.querySelector('.anomalous-medit-overlay');
const lastWrite = path => JSON.parse(server.writes(path).at(-1).body);
function tickBox(label) {
    const row = dialog().querySelectorAll('label').find(node => node.textContent.includes(label));
    assert.ok(row, `no tick "${label}"`);
    const box = row.querySelector('input');
    box.checked = !box.checked;
    fire(box, 'change');
    return box;
}

// What starts ticked, and what goes to the server.
assert.deepEqual(data.placeOfItem({ type: 'loras', path_idx: 1, rel: 'a/b/c.safetensors' }),
    { type: 'loras', path_idx: 1, subfolder: '/a/b', filename: 'c.safetensors' });
assert.deepEqual(data.placeOfItem({ type: 'loras', path_idx: 0, rel: 'c.safetensors' }).subfolder, '/');
{
    const fresh = preview();
    const version = fresh.versions[0];
    assert.deepEqual(data.defaultChoices(fresh, version), { cover: 0, replace_cover: false, source_url: true, notes: true, use_name: false });
    assert.equal(data.notesText(fresh, version), `${t('linkNotesTrigger', { words: '3D' })}\n${t('linkNotesWeight', { line: '推荐权重 0.8' })}`);
    const mine = preview({ local: { cover: true, cover_custom: true, custom_notes: '我的', custom_name: '我的名字', source_url: fresh.page } });
    assert.deepEqual(data.defaultChoices(mine, version), { cover: -1, replace_cover: false, source_url: false, notes: false, use_name: false });
    // Even ticked by hand: no cover over the user's without its own tick, no notes over theirs.
    assert.deepEqual(data.choicesToSend(mine, version, { cover: 1, replace_cover: false, source_url: false, notes: true, use_name: true }),
        { cover: -1, replace_cover: false, source_url: false, notes: '', use_name: true });
    assert.equal(data.checkWords({ state: 'unknown' }, { hash_known: false }).text, t('linkCheckNoLocal'));
    assert.equal(data.checkWords({ state: 'mismatch', file: 'x' }).tone, 'warn');
}

// A ModelScope page: fetched at once when opened with a link, looked over, saved.
answer = call => (call.url.endsWith('/preview') ? preview() : { status: 'success', check: { state: 'match' }, cover: 'new', user: [] });
let saved = null;
openLinkFetch({ place: PLACE, url: ' https://modelscope.cn/models/o/n/files ', onSaved: result => { saved = result; } });
await settle();
assert.deepEqual(lastWrite('/anomalous/link_fetch/preview'), { ...PLACE, url: 'https://modelscope.cn/models/o/n/files' });
let text = dialog().textContent;
for (const words of ['3D 风格 LoRA', t('linkSiteModelscope'), 'Qwen 2.1', '推荐权重 0.8', t('linkCheckMatch', { file: SHA_FILE }),
    t('linkNameShown', { name: '3D 风格 LoRA - st2000' }), t('linkNotesFill'), t('linkSourceKeep')]) {
    assert.ok(text.includes(words), `missing "${words}"`);
}
assert.ok(dialog().querySelector('.anomalous-linkfetch-about').textContent.includes('<b>LoRA</b>'), 'the page\'s words stay text');
assert.equal(dialog().querySelectorAll('img').length, 1);
assert.ok(dialog().querySelector('video').muted && dialog().querySelector('video').loop);
assert.equal(dialog().querySelectorAll('.anomalous-linkfetch-cover.is-on').length, 1);
dialog().querySelectorAll('.anomalous-linkfetch-cover')[2].click(); // the second picture
assert.equal(dialog().querySelectorAll('.anomalous-linkfetch-cover')[2].getAttribute('aria-pressed'), 'true');
buttonNamed(dialog(), t('linkSave')).click();
await settle();
assert.deepEqual(lastWrite('/anomalous/link_fetch/apply'), {
    ...PLACE, token: 'tok', version: '2', confirmed: false,
    choices: { cover: 1, replace_cover: false, source_url: true, notes: data.notesText(preview(), preview().versions[0]), use_name: false },
});
assert.equal(overlay(), null);
assert.equal(saved.cover, 'new');

// Another version picked: its own check and pictures; Esc closes without saving.
answer = () => preview();
openLinkFetch({ place: PLACE, url: 'https://modelscope.cn/models/o/n' });
await settle();
const select = dialog().querySelector('select');
select.value = '1';
fire(select, 'change');
assert.ok(dialog().textContent.includes(t('linkCoverNone')));
assert.ok(dialog().textContent.includes(t('linkCheckNoRemote')));
const writes = server.writes('/anomalous/link_fetch/apply').length;
fire(dialog().querySelector('input'), 'keydown', { key: 'Escape' });
assert.equal(overlay(), null);
assert.equal(server.writes('/anomalous/link_fetch/apply').length, writes);

// The user's own name, notes, AI note and cover: kept unless ticked.
answer = call => (call.url.endsWith('/preview')
    ? preview({ local: { custom_name: '我的名字', custom_notes: '我的备注', ai_note: '画猫', cover: true, cover_custom: true, source_url: 'https://old.example.com/x' } })
    : { status: 'success', check: { state: 'match' }, cover: 'new', user: ['custom_name'] });
openLinkFetch({ place: PLACE, url: 'https://modelscope.cn/models/o/n' });
await settle();
text = dialog().textContent;
for (const words of [t('linkUseName', { mine: '我的名字' }), t('linkNotesKept'), t('linkAiNoteKept'), t('linkCoverYours'), t('linkSourceKeep')]) {
    assert.ok(text.includes(words), `missing "${words}"`);
}
assert.equal(dialog().querySelectorAll('.anomalous-linkfetch-cover.is-keep.is-on').length, 1, 'their cover stays picked');
dialog().querySelectorAll('.anomalous-linkfetch-cover')[1].click();
assert.ok(dialog().textContent.includes(t('linkCoverReplace')));
buttonNamed(dialog(), t('linkSave')).click();
await settle();
assert.deepEqual(lastWrite('/anomalous/link_fetch/apply').choices, { cover: -1, replace_cover: false, source_url: false, notes: '', use_name: false });
openLinkFetch({ place: PLACE, url: 'https://modelscope.cn/models/o/n' });
await settle();
dialog().querySelectorAll('.anomalous-linkfetch-cover')[1].click();
tickBox(t('linkCoverReplace'));
tickBox(t('linkUseName', { mine: '我的名字' }));
buttonNamed(dialog(), t('linkSave')).click();
await settle();
assert.deepEqual(lastWrite('/anomalous/link_fetch/apply').choices, { cover: 0, replace_cover: true, source_url: false, notes: '', use_name: true });

// Another file's fingerprint: Save waits for its own tick, which goes along.
answer = call => (call.url.endsWith('/preview') ? preview({ check: { state: 'mismatch', file: 'other.safetensors' } })
    : { status: 'success', check: { state: 'mismatch' }, cover: 'none', user: [] });
openLinkFetch({ place: PLACE, url: 'https://modelscope.cn/models/o/n' });
await settle();
assert.ok(dialog().textContent.includes(t('linkCheckMismatch', { file: 'other.safetensors' })));
const save = buttonNamed(dialog(), t('linkSave'));
assert.equal(save.disabled, true);
tickBox(t('linkCheckConfirm'));
assert.equal(buttonNamed(dialog(), t('linkSave')).disabled, false);
buttonNamed(dialog(), t('linkSave')).click();
await settle();
assert.equal(lastWrite('/anomalous/link_fetch/apply').confirmed, true);

// A link to another site: kept as the source link only, and said why.
answer = call => (call.url.endsWith('/preview') ? { status: 'success', site: 'web', page: 'https://huggingface.co/a/b' } : { status: 'success' });
saved = null;
openLinkFetch({ place: PLACE, onSaved: result => { saved = result; } });
const input = dialog().querySelector('input');
buttonNamed(dialog(), t('linkFetch')).click();
assert.ok(dialog().textContent.includes(t('linkErrEmpty')));
input.value = 'https://huggingface.co/a/b';
fire(input, 'keydown', { key: 'Enter' });
await settle();
assert.ok(dialog().textContent.includes(t('linkWebOnly')));
buttonNamed(dialog(), t('linkKeepOnly')).click();
await settle();
assert.deepEqual(lastWrite('/anomalous/update_metadata'), { ...PLACE, custom_source_url: 'https://huggingface.co/a/b', physical_rename: false });
assert.equal(saved.sourceOnly, true);

// The site cannot be reached: said in words, nothing saved, the dialog stays.
answer = () => ({ ok: false, status: 502, json: async () => ({ status: 'error', error: 'unreachable', why: 'timeout' }) });
openLinkFetch({ place: PLACE, url: 'https://modelscope.cn/models/o/n' });
await settle();
assert.ok(dialog().textContent.includes(t('linkErrUnreachable', { why: 'timeout' })));
assert.equal(buttonNamed(dialog(), t('linkSave')).hidden, true);
buttonNamed(dialog(), t('modelEditCancel')).click();
assert.equal(overlay(), null);

// Ways in: an unmatched model's note has the paste box (not a damaged one's); the unmatched rows lead with it.
let pasted = null;
const note = renderInferredNote({ info_source: 'local', unmatched_reason: 'not_found', source_url: 'https://civitai.com/models/9' }, () => {}, link => { pasted = link; });
const box = note.querySelector('.anomalous-inferred-link-input');
assert.equal(box.value, 'https://civitai.com/models/9');
box.value = 'https://modelscope.cn/models/o/n';
buttonNamed(note, t('linkInlineFetch')).click();
assert.equal(pasted, 'https://modelscope.cn/models/o/n');
assert.equal(renderInferredNote({ info_source: 'local', unmatched_reason: 'damaged' }, () => {}, () => {}).querySelector('.anomalous-inferred-link-input'), null);
assert.equal(renderInferredNote({ info_source: 'civitai' }, () => {}, () => {}), null);
let linked = null;
const item = { type: 'loras', path_idx: 0, rel: 'styles/3d.safetensors', filename: '3d.safetensors', reason: 'not_found' };
const list = renderListPage('unmatched', { unmatched_models: [item] }, null,
    { busy: false, offline: false, back() {}, open() {}, scan() {}, choose() {}, link: row => { linked = row; } }, document.createElement('div'));
const rowButtons = list.querySelectorAll('.anomalous-scan-row-btn');
assert.equal(rowButtons[0].textContent, t('linkRowButton'));
rowButtons[0].click();
assert.equal(linked, item);

assert.deepEqual(nativeCalls, []);
console.log('link_fetch: ok');

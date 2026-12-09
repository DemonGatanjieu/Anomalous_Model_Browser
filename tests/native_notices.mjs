// Notices that were the browser's alert() (which a browser set to block this page's dialogs drops without a
// word) come in AMB's own dialog: a scan choice not saved (the model detail and the scan page), a listed model
// gone, a node pack mark not saved, ComfyUI Manager not found or not opening, no model to pick, a LoRA that
// cannot go in.
// Each shows its title and words, and OK or Esc closes it; Esc on a notice over the model picker closes the
// notice only. The real modules, dialog and texts are loaded; only the page and fetch are stand-ins, and any
// native alert/confirm/prompt fails the test.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle, topDialog } from './fake_page/dom.mjs';

let choiceAnswer = { status: 'error', message: 'fixture: not saved' };
let managerInstalled = false;
const net = recordingFetch(({ url }) => {
    if (url === '/anomalous/scan_choice') return choiceAnswer;
    if (url.startsWith('/anomalous/scan_model?')) return {};
    if (url === '/anomalous/usage/keep') return { ok: false, status: 500, json: async () => ({ message: 'fixture: not saved' }) };
    if (url.includes('/manager/version')) return managerInstalled ? { version: 'fixture' } : { ok: false, status: 404, json: async () => ({}) };
    if (url === '/anomalous/scan_summary' || url.startsWith('/anomalous/scan_summary?')) return summary;
    if (url === '/anomalous/last_scan') return {};
    if (url === '/anomalous/config') return { has_api_key: false };
    return {};
});
const document = installPage({ fetch: net.fetch });
const { translate: t } = await import('../web/modules/locales.js');
const { anomalousAlert } = await import('../web/modules/ui_dialog.js');
const { renderSourceLine } = await import('../web/modules/model_source.js');
const { openListedModel } = await import('../web/modules/ui_scan_lists.js');
const { renderScanPage } = await import('../web/modules/ui_scan_page.js');
const { scanOptions } = await import('../web/modules/ui_scan_settings.js');
const { openManager, renderPackUsage } = await import('../web/modules/ui_pack_usage.js');
const { _openGalleryReplacer } = await import('../web/modules/ui_node_model_picker.js');
const { openLoraInsertionPicker } = await import('../web/modules/ui_node_assistant.js');

const summary = {
    total: 2, matched: 0, unmatched: 0, new: 2, pending: 0, covers: [], unmatched_models: [],
    new_models: [{ type: 'checkpoints', path_idx: 0, rel: 'voice_a.safetensors', filename: 'voice_a.safetensors', not_drawing: true },
        { type: 'checkpoints', path_idx: 0, rel: 'voice_b.safetensors', filename: 'voice_b.safetensors', not_drawing: true }],
    components: { total: 0, matched: 0, unmatched: 0, new: 0 },
};
const silently = async run => {
    const quiet = [console.error, console.warn];
    console.error = console.warn = () => {}; // the failure's own console line, expected here
    try { await run(); } finally { [console.error, console.warn] = quiet; }
};

/** A notice is up with `title` and `words`; `close` ('ok' or 'esc') takes it away and nothing else. */
async function notice(label, title, words, close = 'ok') {
    await settle();
    const dialog = topDialog();
    assert.ok(dialog, `${label}: shown in AMB's own dialog`);
    assert.equal(document.querySelectorAll('.anomalous-dialog-overlay').length, 1, `${label}: one notice`);
    assert.equal(dialog.querySelector('h3').textContent, title, `${label}: its title`);
    assert.ok(dialog.textContent.includes(words), `${label}: its words`);
    if (close === 'esc') fire(document.activeElement, 'keydown', { key: 'Escape' });
    else buttonNamed(dialog, t('dialogOk')).click();
    await settle();
    assert.equal(topDialog(), null, `${label}: ${close === 'esc' ? 'Esc' : 'OK'} closes it`);
}

// The model detail's "Scan it after all": not saved, so the notice says so and the button works again.
{
    const span = document.createElement('span');
    document.body.append(span);
    const model = { type: 'checkpoints', path_idx: 0, subfolder: '', filename: 'skipped.safetensors', size_mb: 100 };
    renderSourceLine(span, model, { scan_choice: 'skip' });
    const choice = span.querySelector('.anomalous-source-choice');
    await silently(async () => {
        choice.click();
        await notice('detail scan choice', t('scanChoiceFailedTitle'), t('scanChoiceFailed', { count: 1 }), 'esc');
    });
    assert.equal(choice.disabled, false, 'the choice can be tried again');
    span.remove();
}

// The scan page's "Don't scan them": one of two not changed, then the whole request failing.
{
    Object.assign(scanOptions, { offline: true, forceOverwrite: false, picked: [] });
    const panel = document.createElement('div');
    panel.style.display = 'flex';
    document.body.append(panel);
    const owner = { modal: document.createElement('div'), loadModels() {} };
    owner.modal.classList.add('visible');
    await renderScanPage(owner, panel);
    choiceAnswer = { status: 'success', changed: 1, failed: ['voice_b.safetensors'] };
    buttonNamed(panel, t('scanPageSkipThem')).click();
    await notice('scan page, some not changed', t('scanChoiceFailedTitle'), t('scanChoiceFailed', { count: 1 }));
    choiceAnswer = { status: 'error', message: 'fixture: not saved' };
    await renderScanPage(owner, panel);
    await silently(async () => {
        buttonNamed(panel, t('scanPageSkipThem')).click();
        await notice('scan page, none changed', t('scanChoiceFailedTitle'), t('scanChoiceFailed', { count: 2 }), 'esc');
    });
    panel.remove();
}

// A listed model gone meanwhile.
{
    await openListedModel({}, { type: 'loras', path_idx: 0, rel: 'gone.safetensors', filename: 'gone.safetensors' }, () => {});
    await notice('listed model gone', t('scanModelGoneTitle'), t('scanModelGone', { name: 'gone.safetensors' }));
}

// Settings' node packs: a mark not saved; "Find" with no ComfyUI Manager installed.
{
    const owner = { modelUsage: { filter: '90', picked: new Set(), running: false, error: false,
        data: { now: 400 * 86400, ledger_since: 1, seen: { outputs: 3, saved: 0 },
            packs: [{ name: 'old-pack', nodes: 2, added: 1, last_used: 0, kept: false }] } } };
    const host = document.createElement('div');
    document.body.append(host);
    host.append(renderPackUsage(owner, () => {}));
    const keep = buttonNamed(host, t('tidyUsageKeep'));
    await silently(async () => {
        keep.click();
        await notice('pack mark not saved', t('tidyUsagePacksTitle'), t('tidyUsageKeepFailed'));
    });
    assert.equal(keep.disabled, false, 'the mark can be tried again');
    buttonNamed(host, t('tidyUsageFind')).click();
    await notice('no ComfyUI Manager (Find)', t('tidyUsagePacksTitle'), t('tidyUsageNoManager'), 'esc');
    await openManager(owner, { name: 'old-pack' });
    await notice('no ComfyUI Manager', t('tidyUsagePacksTitle'), t('tidyUsageNoManager'));
    managerInstalled = true; // installed, but none of its commands opens here
    await openManager(owner, { name: 'old-pack' });
    await notice('ComfyUI Manager does not open', t('tidyUsagePacksTitle'), t('tidyUsageNoManager'));
    host.remove();
}

// The model picker: no model to pick says so under the picker's own title; Esc on a notice shown over an open
// picker closes the notice, and the next Esc the picker.
{
    const widget = { name: 'ckpt_name', value: 'a.safetensors', options: { values: [] } };
    const node = { type: 'CheckpointLoaderSimple', title: 'Load Checkpoint', widgets: [widget], inputs: [], outputs: [] };
    _openGalleryReplacer.call({}, node, widget);
    await notice('no model to pick', t('pickerChangeTitle'), t('pickerNoCompatible'));
    assert.equal(document.querySelector('.anomalous-picker-overlay'), null, 'no picker without models');

    const owner = { loadModels() {}, diagnoseNode() {}, getModelsByType: async () => [] };
    widget.options.values = ['a.safetensors', 'b.safetensors'];
    try { _openGalleryReplacer.call(owner, node, widget); } catch (error) { assert.fail('the picker opens: ' + error.message); }
    await settle();
    const picker = document.querySelector('.anomalous-picker-overlay');
    assert.ok(picker, 'the picker opens');
    void anomalousAlert(t('pickerOperationFailed') + 'fixture', t('pickerChangeTitle'));
    await settle();
    fire(document.activeElement, 'keydown', { key: 'Escape' });
    await settle();
    assert.equal(topDialog(), null, 'Esc closes the notice over the picker');
    assert.ok(picker.isConnected, 'and leaves the picker open');
    fire(document.activeElement, 'keydown', { key: 'Escape' });
    await settle();
    assert.equal(picker.isConnected, false, 'the next Esc closes the picker');
}

// A LoRA that cannot go in here (no graph to wire into): said under "Insert LoRA after".
{
    openLoraInsertionPicker.call({ _openGalleryReplacer() { assert.fail('no picker for a LoRA that cannot go in'); } }, { outputs: [] }, 'after');
    const dialog = topDialog();
    assert.ok(dialog?.querySelector('h3').textContent === t('assistantInsertAfter'), 'the LoRA notice has its title');
    buttonNamed(dialog, t('dialogOk')).click();
    await settle();
    assert.equal(topDialog(), null);
}

assert.deepEqual(nativeCalls, [], 'no native alert, confirm or prompt');
console.log('native notices: ok');

// The three presses that remove or redo a lot ask in AMB's own dialog, not the browser's confirm() (which a
// browser set to block this page's dialogs answers "no" without showing anything, so the button looked dead):
// recycling a duplicate's extra copies (ui_model_tidy.js), recycling models not used lately
// (ui_model_usage.js), and fetching every scanned model again (ui_scan_page.js). Cancel and Esc send no write
// request; the answer yes sends exactly one, even after a double click. The real modules, dialog and texts
// are loaded; only the page and fetch are stand-ins (native dialogs throw).
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle, topDialog } from './fake_page/dom.mjs';

const net = recordingFetch(({ url, method }) => {
    if (url.startsWith('/anomalous/placement/check')) return placement;
    if (url === '/anomalous/delete_model' && method === 'POST') return { status: 'success' };
    if (url === '/anomalous/scan_summary' || url.startsWith('/anomalous/scan_summary?')) return summary;
    if (url === '/anomalous/scan_all') return { status: 'error', message: 'fixture: the scan stops here' };
    if (url === '/anomalous/last_scan') return {};
    if (url === '/anomalous/config') return { has_api_key: false };
    if (url === '/anomalous/civitai_check') return { reachable: true };
    return {};
});
const document = installPage({ fetch: net.fetch });
const { translate: t } = await import('../web/modules/locales.js');
const { renderModelTidyView } = await import('../web/modules/ui_model_tidy.js');
const { renderUsageSection } = await import('../web/modules/ui_model_usage.js');
const { renderScanPage } = await import('../web/modules/ui_scan_page.js');
const { scanOptions } = await import('../web/modules/ui_scan_settings.js');

const file = (rel, extra = {}) => ({ type: 'checkpoints', root: 0, rel, name: 'Demo', size: 2048, ...extra });
const placement = {
    checked: 2, misplaced: [], shared: [], loose: [],
    duplicates: [{ size: 2048, files: [file('keep/demo.safetensors', { fits: true }), file('extra/demo.safetensors')] }],
};
const summary = {
    total: 3, matched: 2, unmatched: 0, new: 1, pending: 0, covers: [], unmatched_models: [], new_models: [],
    components: { total: 0, matched: 0, unmatched: 0, new: 0 },
};
const esc = () => fire(document.activeElement, 'keydown', { key: 'Escape' });

/** Cancel, Esc, then a double click answered yes: 0, 0, then exactly 1 write to `path`. */
async function guarded(label, press, path, okLabel) {
    const before = net.writes(path).length;
    press().click();
    await settle();
    assert.ok(topDialog(), `${label}: asks in AMB's own dialog`);
    buttonNamed(topDialog(), t('dialogCancel')).click();
    await settle();
    assert.equal(topDialog(), null);
    assert.equal(net.writes(path).length, before, `${label}: Cancel sends no write`);
    assert.equal(press().disabled, false, `${label}: the button works again after Cancel`);

    press().click();
    await settle();
    assert.ok(topDialog());
    esc();
    await settle();
    assert.equal(topDialog(), null, `${label}: Esc closes the question`);
    assert.equal(net.writes(path).length, before, `${label}: Esc sends no write`);

    press().click();
    press().click(); // a double click
    await settle();
    assert.equal(document.querySelectorAll('.anomalous-dialog-overlay').length, 1, `${label}: a double click asks once`);
    buttonNamed(topDialog(), okLabel).click();
    await settle();
    assert.equal(net.writes(path).length, before + 1, `${label}: yes sends exactly one write`);
}

// Duplicates: the extra copy (not the kept one) goes to the Recycle Bin.
{
    const grid = document.createElement('div');
    document.body.append(grid);
    const owner = { loadFolders() {}, loadModels() {} };
    renderModelTidyView(owner, grid);
    await settle();
    const label = t('tidyRecycleExtra', { count: 1 });
    await guarded('duplicates', () => buttonNamed(grid, label), '/anomalous/delete_model', t('tidyRecycleOk'));
    const sent = JSON.parse(net.writes('/anomalous/delete_model').at(-1).body);
    assert.equal(sent.subfolder, '/extra', 'the extra copy is recycled, the kept one stays');
    grid.remove();
}

// Not used lately: the picked model goes to the Recycle Bin.
{
    const owner = { modelUsage: {
        filter: '90', picked: new Set(['checkpoints|0|old/unused.safetensors']), running: false, error: false,
        data: { now: 400 * 86400, ledger_since: 1, seen: { outputs: 3, saved: 0 },
            models: [file('old/unused.safetensors', { name: 'Unused', last_used: 0, added: 1 })] },
    }, loadModels() {} };
    const host = document.createElement('div');
    document.body.append(host);
    host.append(renderUsageSection(owner, () => {}));
    const before = net.writes('/anomalous/delete_model').length;
    await guarded('not used lately', () => buttonNamed(host, t('tidyUsageRecycle')), '/anomalous/delete_model', t('tidyRecycleOk'));
    assert.equal(net.writes('/anomalous/delete_model').length, before + 1);
    host.remove();
}

// Fetching every scanned model again: the whole scan starts once.
{
    Object.assign(scanOptions, { offline: false, forceOverwrite: true, picked: [] });
    const panel = document.createElement('div');
    panel.style.display = 'flex';
    document.body.append(panel);
    const owner = { modal: document.createElement('div'), loadModels() {} };
    owner.modal.classList.add('visible');
    await renderScanPage(owner, panel);
    await guarded('fetch again', () => panel.querySelector('.anomalous-scan-primary'), '/anomalous/scan_all', t('scanPageForceOk'));
    assert.equal(JSON.parse(net.writes('/anomalous/scan_all')[0].body).force_overwrite, true, 'the scan that starts is the forced one');
}

console.log('risky confirms: ok');

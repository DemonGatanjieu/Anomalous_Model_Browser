// Presses that remove, move or redo a lot ask in AMB's own dialog, not the browser's confirm() (which a browser
// set to block this page's dialogs answers "no" without showing anything, so the button looked dead):
// recycling a duplicate's extra copies and "Move all" into base model folders (ui_model_tidy.js), recycling
// models not used lately (ui_model_usage.js), fetching every scanned model again (ui_scan_page.js) and resetting
// the window layout (ui_settings_page.js). Cancel and Esc change nothing; the answer yes acts once, even after a
// double click. A recycle that fails says so in AMB's own dialog too. The real modules, dialog and texts are
// loaded; only the page and fetch are stand-ins, and any native alert/confirm/prompt fails the test.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle, topDialog } from './fake_page/dom.mjs';

let recycleFails = false;
const net = recordingFetch(({ url, method }) => {
    if (url.startsWith('/anomalous/placement/check')) return placement;
    if (url === '/anomalous/import/folders') return folders;
    if (url === '/anomalous/placement/move') return { type: 'checkpoints', root: 0, rel: 'moved.safetensors' };
    if (url === '/anomalous/delete_model' && method === 'POST') {
        return recycleFails ? { ok: false, status: 500, json: async () => ({ message: 'fixture: file in use' }) } : { status: 'success' };
    }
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
const { openSettingsPage } = await import('../web/modules/ui_settings_page.js');

const file = (rel, extra = {}) => ({ type: 'checkpoints', root: 0, rel, name: 'Demo', size: 2048, ...extra });
const placement = {
    checked: 4, misplaced: [], shared: [],
    duplicates: [{ size: 2048, files: [file('keep/demo.safetensors', { fits: true }), file('extra/demo.safetensors')] }],
    loose: [file('loose_a.safetensors', { base: 'SDXL 1.0' }), file('loose_b.safetensors', { base: 'SDXL 1.0' })],
};
const folders = { settings: { folder: '{base}' }, types: { checkpoints: [{ index: 0, subfolders: [] }] } };
const summary = {
    total: 3, matched: 2, unmatched: 0, new: 1, pending: 0, covers: [], unmatched_models: [], new_models: [],
    components: { total: 0, matched: 0, unmatched: 0, new: 0 },
};
const esc = () => fire(document.activeElement, 'keydown', { key: 'Escape' });
const writesTo = path => () => net.writes(path).length;

/** Cancel, Esc, then a double click answered yes: no change, no change, then `count()` grows by `once`. */
async function guarded(label, press, count, okLabel, once = 1) {
    const before = count();
    press().click();
    await settle();
    assert.ok(topDialog(), `${label}: asks in AMB's own dialog`);
    buttonNamed(topDialog(), t('dialogCancel')).click();
    await settle();
    assert.equal(topDialog(), null);
    assert.equal(count(), before, `${label}: Cancel changes nothing`);
    assert.equal(press().disabled, false, `${label}: the button works again after Cancel`);

    press().click();
    await settle();
    assert.ok(topDialog());
    esc();
    await settle();
    assert.equal(topDialog(), null, `${label}: Esc closes the question`);
    assert.equal(count(), before, `${label}: Esc changes nothing`);

    press().click();
    press().click(); // a double click
    await settle();
    assert.equal(document.querySelectorAll('.anomalous-dialog-overlay').length, 1, `${label}: a double click asks once`);
    buttonNamed(topDialog(), okLabel).click();
    await settle();
    assert.equal(count(), before + once, `${label}: yes acts once`);
}

// Duplicates: the extra copy (not the kept one) goes to the Recycle Bin.
// "Move all": each loose model moves into its base model folder, once.
{
    const grid = document.createElement('div');
    document.body.append(grid);
    const owner = { loadFolders() {}, loadModels() {} };
    renderModelTidyView(owner, grid);
    await settle();
    const label = t('tidyRecycleExtra', { count: 1 });
    await guarded('duplicates', () => buttonNamed(grid, label), writesTo('/anomalous/delete_model'), t('tidyRecycleOk'));
    const sent = JSON.parse(net.writes('/anomalous/delete_model').at(-1).body);
    assert.equal(sent.subfolder, '/extra', 'the extra copy is recycled, the kept one stays');

    const all = t('tidyByBaseAll', { count: 2 });
    await guarded('move all', () => buttonNamed(grid, all), writesTo('/anomalous/placement/move'), t('tidyByBaseOk'), 2);
    assert.deepEqual(net.writes('/anomalous/placement/move').map(call => JSON.parse(call.body).to_rel),
        ['SDXL/loose_a.safetensors', 'SDXL/loose_b.safetensors'], 'each model into its base model folder');
    grid.remove();
}

// Not used lately: the picked model goes to the Recycle Bin; when that fails, AMB's own dialog says so.
{
    const usage = () => ({
        filter: '90', picked: new Set(['checkpoints|0|old/unused.safetensors']), running: false, error: false,
        data: { now: 400 * 86400, ledger_since: 1, seen: { outputs: 3, saved: 0 },
            models: [file('old/unused.safetensors', { name: 'Unused', last_used: 0, added: 1 })] },
    });
    const owner = { modelUsage: usage(), loadModels() {} };
    const host = document.createElement('div');
    document.body.append(host);
    host.append(renderUsageSection(owner, () => {}));
    await guarded('not used lately', () => buttonNamed(host, t('tidyUsageRecycle')), writesTo('/anomalous/delete_model'), t('tidyRecycleOk'));
    host.replaceChildren();

    recycleFails = true;
    const warn = console.warn;
    console.warn = () => {}; // the failure's own console line, expected here
    owner.modelUsage = usage();
    host.append(renderUsageSection(owner, () => {}));
    buttonNamed(host, t('tidyUsageRecycle')).click();
    await settle();
    buttonNamed(topDialog(), t('tidyRecycleOk')).click();
    await settle();
    assert.ok(topDialog()?.textContent.includes(t('tidyUsageRecycleFailed')), "a failed recycle says so in AMB's own dialog");
    buttonNamed(topDialog(), t('dialogOk')).click();
    await settle();
    recycleFails = false;
    console.warn = warn;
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
    await guarded('fetch again', () => panel.querySelector('.anomalous-scan-primary'), writesTo('/anomalous/scan_all'), t('scanPageForceOk'));
    assert.equal(JSON.parse(net.writes('/anomalous/scan_all')[0].body).force_overwrite, true, 'the scan that starts is the forced one');
    panel.remove();
}

// Settings -> Window layout -> Reset: the layout resets once.
{
    let resets = 0;
    const owner = {
        settingsPanel: document.createElement('div'), settingsTab: 'look', hideAllPanels() {},
        // The window's display settings (ui_settings_hub.js): what the page reads, and Reset counted.
        displayPrefs: new Proxy({ get: () => ({ viewMode: 'compact', scale: 1, bgOpacity: 0.2 }), resetLayout() { resets += 1; } },
            { get: (prefs, key) => prefs[key] ?? (() => undefined) }),
    };
    document.body.append(owner.settingsPanel);
    openSettingsPage(owner, { tab: 'look' });
    await settle();
    const layoutRow = () => owner.settingsPanel.querySelectorAll('.anomalous-scan-setting').find(row => row.textContent.includes(t('settingsLayout')));
    await guarded('window layout', () => buttonNamed(layoutRow(), t('settingsReset')), () => resets, t('settingsReset'));
    owner.settingsPanel.remove();
}

assert.deepEqual(nativeCalls, [], 'no native alert, confirm or prompt');
console.log('risky confirms: ok');

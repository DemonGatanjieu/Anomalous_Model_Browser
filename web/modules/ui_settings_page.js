/**
 * The settings page (the rail's gear), in four tabs (settings_tabs.js; `owner.settingsTab`, kept while
 * the page is away): Look & Interaction, Models & Network, Workflows & Tools and Backup & Help. A tab shows the
 * card people change most; its other cards are one line each, opened in place (`owner.settingsOpened` keeps
 * which; ui_settings_rows.js builds rows and cards). The box on top searches every tab's settings at once
 * (ui_settings_search.js; `owner.settingsQuery`, empty again on the next visit). Model folders is a view of its
 * own (ui_folder_manager.js, `owner.settingsView === 'folders'`). A link may name a card (`section`):
 * `owner.settingsSection` holds it until the page is drawn, which opens it, scrolls to it and clears it.
 * A tool page like the scan page, with a way back to the page you came from. Display preferences go through
 * `owner.displayPrefs` (ui_settings_hub.js); language, theme and opening mode are ComfyUI settings.
 */

import { app } from "../../../scripts/app.js";
import { translate as t } from './locales.js';
import { LANGUAGE_SETTING_ID, applyLanguagePreference, setThemePreference, themePreference } from './interface_settings.js';
import { ENTRY_MODE_SETTING_ID } from './browser_entry.js';
import { showUpdateGuide } from './ui_update_guide.js';
import { showFirstSteps } from './ui_first_steps.js';
import { copyDiagnostics, openRepoPage } from './feedback.js';
import { renderFolderPage } from './ui_folder_manager.js';
import { openFeedbackDialog } from './ui_feedback_dialog.js';
import { checkOnOpen, setCheckOnOpen } from './ui_doctor_banner.js';
import { putBackOnOpen, setPutBackOnOpen } from './model_check_open.js';
import { fetchDownloadSettings, hfMirrorOn, saveDownloadSettings } from './model_download.js';
import { saveApiKey } from './ui_scan_settings.js';
import { exportBackup, importBackup } from './ui_backup.js';
import { followsSelection, setFollowsSelection } from './shell_open_rules.js';
import { detailVideoAudio, detailVideoAutoplay, setDetailVideoAudio, setDetailVideoAutoplay } from './detail_video_prefs.js';
import { FOLDER_PRESETS, expandFolder } from './download_places.js';
import { createGalleryFormatSettings } from './ui_gallery_filter.js';
import { manageRules } from './ui_visibility.js';
import { levelChooser } from './ui_shield_panel.js';
import { failureWords } from './net_failure.js';
import { applySidecars, planSidecars } from './sidecar_layout.js';
import { saveSettings, tellKeptAside } from './settings_save.js';
import { anomalousConfirm } from './ui_dialog.js';
import { renderPackUsage } from './ui_pack_usage.js';
import { canvasMenuRows } from './ui_canvas_menu_settings.js';
import { setTabComplete, tabCompleteOn } from './tab_complete.js';
import { canSwitch, setTabEnglish, tabInEnglish } from './tab_names.js';
import { SETTINGS_TABS, resolveSettingsTarget } from './settings_tabs.js';
import { translationGroup } from './ui_settings_translation.js';
import { engineGroup } from './ui_settings_engine.js';
import { sandboxGroup } from './sandbox_mode.js';
import { button, el } from './ui_dom.js';
import { modelDisplayRows } from './ui_model_display.js';
import { fold, group, leap, row, segment, setHelp, slider, smallButton, toggleSwitch } from './ui_settings_rows.js';
import { searchBox, searchResults } from './ui_settings_search.js';

// The full written guide: the README, at its Chinese half for Chinese.
const README_URL = 'https://github.com/DemonGatanjieu/Anomalous_Model_Browser#readme';
const README_ZH_URL = 'https://github.com/DemonGatanjieu/Anomalous_Model_Browser#中文';

function comfySetting(id) {
    try { return app.extensionManager?.setting?.get(id); } catch (_) { return undefined; }
}

async function setComfySetting(id, value) {
    const settings = app.extensionManager?.setting;
    if (typeof settings?.set !== 'function') return false;
    try {
        await settings.set(id, value);
        return true;
    } catch (_) {
        return false;
    }
}

function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The card image cache: how much it holds, and a way to empty it. */
function cacheRow() {
    const clear = smallButton(t('settingsCacheClear'), async () => {
        clear.disabled = true;
        try {
            await fetch('/anomalous/card_cache/clear', { method: 'POST' });
        } finally {
            clear.disabled = false;
            refresh();
        }
    });
    const line = row('settingsCacheTitle', null, clear, { help: t('settingsCacheLoading') });
    const refresh = async () => {
        try {
            const data = await (await fetch('/anomalous/card_cache')).json();
            setHelp(line, t('settingsCacheHelp', { count: data.count, size: formatBytes(data.bytes), limit: formatBytes(data.limit) }));
            clear.disabled = !data.count;
        } catch (_) {
            setHelp(line, t('settingsCacheUnknown'));
        }
    };
    refresh();
    return line;
}

function appearanceGroup(owner, redraw) {
    const prefs = owner.displayPrefs.get();
    const language = localStorage.getItem('anomalous_lang') || 'auto';
    const rows = [
        row('sidebarViewMode', 'settingsViewModeHelp', segment(
            [['compact', 'sidebarViewModeCompact'], ['standard', 'sidebarViewModeStandard'], ['aesthetic', 'sidebarViewModeAesthetic']],
            prefs.viewMode, mode => { owner.displayPrefs.setViewMode(mode); redraw(); })),
    ];
    if (prefs.viewMode === 'aesthetic') {
        rows.push(row('sidebarBgAtmosphere', 'settingsAtmosphereHelp',
            slider(prefs.bgOpacity, { min: 0, max: 1, step: 0.05 }, value => owner.displayPrefs.setBgOpacity(value))));
    }
    rows.push(
        row('sidebarUiScale', 'settingsScaleHelp', slider(prefs.scale, { min: 0.5, max: 1.5, step: 0.1 }, value => owner.displayPrefs.setScale(value))),
        row('settingsTheme', 'settingsThemeHelp', segment(
            [['auto', 'settingsThemeAuto'], ['dark', 'settingsThemeDark'], ['light', 'settingsThemeLight'], ['abyssal', 'settingsThemeAbyssal']],
            themePreference(), value => { setThemePreference(value, true); redraw(); })),
        row('mainLanguageSetting', null, segment([['auto', 'mainLanguageAuto'], ['zh', 'mainLanguageChinese'], ['en', 'mainLanguageEnglish']],
            language, async value => {
                // The ComfyUI setting's own change handler switches the language; without it, switch here.
                if (!await setComfySetting(LANGUAGE_SETTING_ID, value)) applyLanguagePreference(value);
            })),
    );
    return group('settingsAppearance', ...rows);
}

function cardsGroup(owner, redraw) {
    const reload = () => {
        owner.galleryLoaded = false; // the gallery's video cards follow Video covers too
        owner.loadModels();
        redraw();
    };
    return group('settingsCards',
        row('sidebarCardQuality', 'settingsCardQualityHelp', segment(
            [['balanced', 'sidebarOptimizedThumbnail'], ['original', 'sidebarOriginalCover']], owner.cardThumbnailMode, value => {
                owner.cardThumbnailMode = value === 'original' ? 'original' : 'balanced';
                localStorage.setItem('anomalous_card_thumbnail_mode', owner.cardThumbnailMode);
                reload();
            })),
        row('sidebarVideoPlayback', 'settingsVideoHelp', segment(
            [['hover', 'sidebarHoverPlay'], ['always', 'sidebarAlwaysPlay']], owner.energySaving ? 'hover' : 'always', value => {
                owner.energySaving = value === 'hover';
                localStorage.setItem('anomalous_energy_saving', String(owner.energySaving));
                reload();
            })),
        row('settingsDetailVideoAutoplay', 'settingsDetailVideoAutoplayHelp', toggleSwitch(detailVideoAutoplay(), setDetailVideoAutoplay)),
        row('settingsDetailVideoAudio', 'settingsDetailVideoAudioHelp', toggleSwitch(detailVideoAudio(), setDetailVideoAudio)),
        ...modelDisplayRows(owner, { row, segment, toggleSwitch, redraw }),
        cacheRow(),
    );
}

function galleryGroup(owner) {
    const levels = document.createElement('div');
    levelChooser(levels); // the shield's levels, saying what the chosen one does
    return group('settingsGallery',
        row('visTitle', 'visHelp', levels),
        row('rulesTitle', 'rulesHelp', smallButton(t('manageRatings'), () => manageRules())),
        // The gallery lists again when it is next shown.
        row('galleryFormatsTitle', 'galleryFormatsHelp', createGalleryFormatSettings(() => { owner.galleryLoaded = false; })),
    );
}

function openFolders(owner) {
    owner.settingsView = 'folders';
    owner.settingsViewDirect = false;
    render(owner);
}

const foldersGroup = owner => group('settingsFolders',
    row('sidebarManageFolders', 'settingsFoldersHelp', smallButton(t('settingsOpen'), () => openFolders(owner))));

function workflowGroup(owner) {
    return group('settingsWorkflows',
        row('settingsPutBackOnOpen', 'settingsPutBackOnOpenHelp', toggleSwitch(putBackOnOpen(), setPutBackOnOpen)),
        row('settingsCheckOnOpen', 'settingsCheckOnOpenHelp', toggleSwitch(checkOnOpen(), on => setCheckOnOpen(owner, on))),
        row('sidebarProvenance', 'sidebarProvenanceDesc', toggleSwitch(localStorage.getItem('anomalous_inject_hash') !== 'false', on => {
            // Read by hash_resolver.js when a workflow is saved.
            localStorage.setItem('anomalous_inject_hash', on ? 'true' : 'false');
        })));
}

/** The download folder: a ready-made choice, or one typed by hand; an example path below. */
function folderChoice(current) {
    const box = el('div', 'anomalous-download-folder-choice');
    const select = el('select', 'anomalous-download-root');
    FOLDER_PRESETS.forEach((value, index) => {
        const option = el('option', '', t(`settingsDownloadFolderPreset${index}`));
        option.value = value;
        select.append(option);
    });
    const custom = el('option', '', t('settingsDownloadFolderCustom'));
    custom.value = '*'; // never a folder name
    select.append(custom);
    const input = el('input', 'anomalous-download-folder');
    input.type = 'text';
    input.spellcheck = false;
    input.placeholder = t('settingsDownloadFolderRoot');
    const example = el('small', 'anomalous-download-folder-example');
    const show = (folder) => {
        const preset = FOLDER_PRESETS.includes(folder);
        select.value = preset && !input.dataset.typing ? folder : custom.value;
        input.hidden = select.value !== custom.value;
        input.value = folder;
        const sub = expandFolder(folder, 'SDXL 1.0', []);
        example.textContent = t('settingsDownloadFolderExample', { path: `loras/${sub ? `${sub}/` : ''}model.safetensors` });
    };
    const save = (folder) => saveDownloadSettings({ folder })
        .then(saved => { input.classList.remove('is-bad'); show(saved.folder); })
        .catch(() => input.classList.add('is-bad'));
    select.onchange = () => {
        if (select.value === custom.value) {
            input.dataset.typing = '1';
            input.hidden = false;
            input.focus();
        } else {
            delete input.dataset.typing;
            save(select.value);
        }
    };
    input.onchange = () => save(input.value);
    show(current);
    box.append(select, input, example);
    return box;
}

/** The proxy the plugin's own requests use (net_proxy.py; empty = the system's), and a test that Civitai answers. */
function networkGroup() {
    const input = el('input', 'anomalous-download-folder');
    input.type = 'text';
    input.spellcheck = false;
    input.placeholder = t('settingsProxyPlaceholder');
    const proxyRow = row('settingsProxy', 'settingsProxyHelp', input);
    fetch('/anomalous/config').then(res => res.json()).then(config => { input.value = config.proxy || ''; })
        .catch(error => console.warn('[AMB] Settings: proxy unavailable.', error));
    input.onchange = async () => {
        let code = '';
        const saved = await saveSettings({ proxy: input.value }).then(() => true, error => { code = error.code; return false; });
        input.classList.toggle('is-bad', !saved);
        // Opened from another device, the server refuses the save (local_guard.py): not the address's fault.
        const why = { socks: 'settingsProxySocks', local_only: 'settingsProxyLocalOnly' }[code] || 'settingsProxyBad';
        setHelp(proxyRow, t(saved ? 'settingsProxyHelp' : why));
        if (saved) input.value = (await fetch('/anomalous/config').then(res => res.json()).catch(() => ({}))).proxy ?? input.value;
    };

    const test = smallButton(t('settingsNetworkTest'), async () => {
        test.disabled = true;
        setHelp(testRow, t('settingsNetworkTesting'));
        try {
            const data = await (await fetch('/anomalous/civitai_check')).json();
            setHelp(testRow, data.code === 'local_only' ? t('settingsNetworkLocalOnly')
                : !data.reachable ? t('settingsNetworkFail', { why: failureWords(data.failure) })
                : data.key === 'refused' ? t('settingsNetworkKeyRefused')
                : t(data.host === 'civitai.red' ? 'settingsNetworkOkRed' : 'settingsNetworkOk', { ms: data.ms }));
        } catch (error) {
            setHelp(testRow, t('settingsNetworkFail', { why: String(error.message || error) }));
        } finally {
            test.disabled = false;
        }
    });
    const testRow = row('settingsNetworkTest', 'settingsNetworkTestHelp', test);
    return group('settingsNetwork', proxyRow, testRow);
}

/** Where the files only this plugin uses sit beside each model, and putting them there (sidecar_layout.js). */
function sidecarGroup() {
    const box = group('settingsSidecars');
    const status = el('small', 'anomalous-scan-setting-help');
    let current = 'beside';
    let busy = false;
    const run = async (layout) => {
        if (busy) return;
        busy = true;
        status.textContent = t('settingsSidecarsCounting');
        try {
            const plan = await planSidecars(layout);
            const words = { moves: plan.moves, duplicates: plan.duplicates };
            if ((plan.moves || plan.duplicates) && !await anomalousConfirm(t(layout === 'hidden' ? 'settingsSidecarsConfirmHidden' : 'settingsSidecarsConfirmBeside', words))) {
                status.textContent = '';
                return;
            }
            status.textContent = t('settingsSidecarsMoving');
            const done = await applySidecars(layout);
            current = done.layout;
            await tellKeptAside(done);
            status.textContent = done.failed.length
                ? t('settingsSidecarsPartly', { moved: done.moved, deduped: done.deduped, failed: done.failed.length + done.more })
                : t('settingsSidecarsDone', { moved: done.moved, deduped: done.deduped });
            if (done.failed.length) console.warn('[AMB] Settings: side files that did not move.', done.failed);
            draw();
        } catch (error) {
            console.warn('[AMB] Settings: side files.', error);
            status.textContent = t('settingsSidecarsFailed');
        } finally {
            busy = false;
        }
    };
    const draw = () => {
        const where = row('settingsSidecarsWhere', 'settingsSidecarsWhereHelp', segment(
            [['beside', 'settingsSidecarsBeside'], ['hidden', 'settingsSidecarsHidden']], current,
            layout => { if (layout !== current) run(layout); }));
        const tidy = row('settingsSidecarsTidy', 'settingsSidecarsTidyHelp',
            smallButton(t('settingsSidecarsTidyButton'), () => run(current)));
        box.replaceChildren(box.firstChild, where, tidy, status);
    };
    draw();
    fetch('/anomalous/config').then(res => res.json()).then(config => {
        current = config.sidecar_layout === 'hidden' ? 'hidden' : 'beside';
        draw();
    }).catch(error => console.warn('[AMB] Settings: side file place unavailable.', error));
    return box;
}

/** Where downloads and imported models go (model_download.js); filled once the settings are read. */
function downloadGroup(owner, redraw) {
    const box = group('settingsDownloads');
    fetchDownloadSettings().then(settings => {
        box.append(
            row('settingsDownloadPlace', 'settingsDownloadPlaceHelp', segment(
                [['workflow', 'settingsDownloadPlaceWorkflow'], ['folder', 'settingsDownloadPlaceFolder']], settings.place,
                value => saveDownloadSettings({ place: value }).then(redraw).catch(() => {}))),
            row('settingsDownloadFolder', 'settingsDownloadFolderHelp', folderChoice(settings.folder)),
            row('settingsHfMirror', 'settingsHfMirrorHelp', toggleSwitch(hfMirrorOn(settings),
                on => saveDownloadSettings({ hf_mirror: on }).catch(() => redraw()))),
            row('settingsDownloadKey', 'settingsDownloadKeyHelp', smallButton(t('settingsDownloadKeySet'), () => saveApiKey())),
        );
    }).catch(error => console.warn('[AMB] Settings: download settings unavailable.', error));
    return box;
}

/** One .zip of the user's data to keep anywhere, and putting one back (ui_backup.js). */
function backupGroup(owner) {
    return group('settingsBackup',
        row('settingsBackupExport', 'settingsBackupExportHelp', smallButton(t('settingsBackupExportButton'), () => exportBackup())),
        row('settingsBackupImport', 'settingsBackupImportHelp', smallButton(t('settingsBackupImportButton'), () => importBackup(owner))));
}

function openingGroup(owner, redraw) {
    const mode = comfySetting(ENTRY_MODE_SETTING_ID) || 'floating';
    return group('settingsOpening',
        row('mainEntryModeSetting', 'settingsEntryHelp', segment(
            [['floating', 'mainEntryModeFloating'], ['topbar', 'mainEntryModeTopbar'], ['menu', 'mainEntryModeMenu']], mode, async value => {
                await setComfySetting(ENTRY_MODE_SETTING_ID, value);
                redraw();
            })),
        row('settingsFollowNode', 'settingsFollowNodeHelp', toggleSwitch(followsSelection(), setFollowsSelection)),
        row('settingsLayout', 'settingsLayoutHelp', layoutResetButton(owner, redraw)),
    );
}

/** "Reset" for the window layout: asks in AMB's own dialog first (once, however fast the clicks). */
function layoutResetButton(owner, redraw) {
    const reset = smallButton(t('settingsReset'), async () => {
        reset.disabled = true;
        const yes = await anomalousConfirm(t('sidebarResetConfirm'), t('sidebarResetTitle'),
            { okLabel: t('settingsReset'), okClass: 'anomalous-btn-primary' });
        reset.disabled = false;
        if (!yes) return;
        owner.displayPrefs.resetLayout();
        redraw();
    });
    return reset;
}

function helpGroup(owner) {
    const copy = smallButton(t('feedbackCopy'), async () => {
        copy.textContent = t(await copyDiagnostics(owner) ? 'feedbackCopied' : 'feedbackCopyFailed');
        setTimeout(() => { copy.textContent = t('feedbackCopy'); }, 1600);
    });
    copy.title = t('feedbackCopyHint');
    const feedback = el('div', 'anomalous-settings-buttons');
    feedback.append(smallButton(t('feedbackReport'), () => openFeedbackDialog(owner, 'bug')),
        smallButton(t('feedbackSuggest'), () => openFeedbackDialog(owner, 'idea')), copy);
    return group('settingsHelp',
        row('firstStepsTitle', 'settingsFirstStepsHelp', smallButton(t('settingsOpen'), () => void showFirstSteps(owner))),
        row('updateGuideReplay', 'settingsNewsHelp', smallButton(t('settingsOpen'), () => showUpdateGuide(owner, { force: true }))),
        row('settingsGuide', 'settingsGuideHelp', smallButton(t('settingsOpenGuide'), () => {
            window.open(window.anomalous_browser_lang === 'zh' ? README_ZH_URL : README_URL, '_blank', 'noopener');
        })),
        row('settingsFeedback', 'settingsReportHelp', feedback),
        row('settingsStar', 'settingsStarHelp', smallButton(t('settingsStarOpen'), openRepoPage)),
    );
}

/** `card` as the one a link names `name` (data-settings-section): the page scrolls to it. */
function named(card, name) {
    card.dataset.settingsSection = name;
    return card;
}

// Tab -> its cards, in order: the ones changed most open, the rest behind a line each. For the search `put` gives every card whole.
const CARDS = {
    look: (owner, redraw, put) => [appearanceGroup(owner, redraw),
        put.fold(cardsGroup(owner, redraw), 'cards'), put.fold(galleryGroup(owner), 'gallery'), put.fold(openingGroup(owner, redraw), 'opening'),
        put.fold(group('canvasMenuGroup', row('canvasTab', 'canvasTabHelp', toggleSwitch(tabCompleteOn(), setTabComplete)),
            ...(canSwitch() ? [row('tabEnglish', 'tabEnglishHelp', toggleSwitch(tabInEnglish(), setTabEnglish))] : []), ...canvasMenuRows({ row, redraw })), 'canvas', t('canvasMenuFold'))],
    models: (owner, redraw, put) => [named(downloadGroup(owner, redraw), 'downloads'),
        put.fold(networkGroup(), 'network'), put.leap(() => foldersGroup(owner), 'settingsFolders', t('settingsFoldersHelp'), () => openFolders(owner)),
        put.fold(sidecarGroup(), 'sidecars'), put.fold(engineGroup({ group, row }), 'engine', t('settingsEngineFold'))],
    tools: (owner, redraw, put) => [named(workflowGroup(owner), 'workflows'),
        put.fold(translationGroup({ group, row }), 'prompts'), put.fold(renderPackUsage(owner, redraw), 'packs', t('settingsPacksFold'))],
    help: (owner, redraw, put) => [named(backupGroup(owner), 'backup'), put.fold(sandboxGroup({ group, row, button }), 'sandbox'),
        named(helpGroup(owner), 'help')],
};
const WHOLE = { fold: card => card, leap: card => card() };

/** What is set on another page: only the search shows it, with the way there. */
const elsewhereGroup = owner => group('settingsElse',
    row('settingsElseScan', 'settingsElseScanHelp', smallButton(t('settingsOpen'), () => owner.openScanPage())),
    row('settingsElseAi', 'settingsElseAiHelp', smallButton(t('settingsOpen'), () => owner.goTo('ai'))));

/** The tab's cards, the folded ones that follow each other as lines of one card. */
function drawTab(owner, tab, redraw) {
    const opened = owner.settingsOpened ??= new Set();
    if (owner.settingsSection) opened.add(owner.settingsSection);
    const lines = new Set();
    const line = node => { lines.add(node); return node; };
    const put = { fold: (card, name, hint) => line(fold(card, name, opened, hint)), leap: (_card, ...rest) => line(leap(...rest)) };
    const shown = [];
    let shelf = null;
    for (const card of CARDS[tab](owner, redraw, put)) {
        if (!lines.has(card)) { shown.push(card); shelf = null; continue; }
        if (!shelf) shown.push(shelf = el('div', 'anomalous-scan-card anomalous-settings-folds'));
        shelf.append(card);
    }
    return shown;
}

function tabBar(owner, current) {
    const bar = el('div', 'anomalous-settings-tabs');
    bar.setAttribute('role', 'tablist');
    for (const { id, labelKey } of SETTINGS_TABS) {
        const tab = button('anomalous-settings-tab', t(labelKey), () => {
            if (owner.settingsTab === id) return;
            owner.settingsTab = id;
            render(owner);
        });
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(id === current));
        bar.append(tab);
    }
    return bar;
}

/** Scrolls to the card `name` and stays with it while cards over it still fill in, until the user does something. */
function bringCard(panel, page, name, focus) {
    const card = page.querySelector(`[data-settings-section="${CSS.escape(name)}"]`);
    if (!card) return;
    const bring = () => {
        // The cards below may still be filling in too: room for this one to reach the top meanwhile.
        page.style.minHeight = `${card.getBoundingClientRect().top - page.getBoundingClientRect().top + panel.clientHeight}px`;
        // Below the tabs (its scroll-margin-top). A frame later: Chrome scrolls no further than the room there was before.
        requestAnimationFrame(() => card.scrollIntoView({ block: 'start' }));
    };
    const watch = new ResizeObserver(() => { if (page.isConnected) bring(); else watch.disconnect(); });
    watch.observe(card.closest('.anomalous-settings-body'));
    for (const doing of ['wheel', 'pointerdown', 'keydown']) page.addEventListener(doing, () => watch.disconnect(), { once: true, passive: true });
    if (focus) card.querySelector(`[data-settings-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

function render(owner) {
    const panel = owner.settingsPanel;
    panel._settingsResults?.stop();
    panel._settingsResults = null;
    const tab = resolveSettingsTarget(owner.settingsTab).tab;
    owner.settingsTab = tab;
    const view = `${owner.settingsView || ''}|${tab}`;
    const top = panel._settingsView === view ? panel.scrollTop : 0;
    panel._settingsView = view;
    const redraw = () => render(owner);
    const page = el('div', 'anomalous-scan-page');
    if (owner.settingsView === 'folders') {
        panel.replaceChildren(page);
        panel.scrollTop = 0;
        // Opened straight from the Models page's ⚙: Back goes there, not to the settings.
        if (owner.settingsViewDirect) {
            renderFolderPage(owner, page, () => {
                owner.settingsView = '';
                owner.settingsViewDirect = false;
                leaveSettingsPage(owner);
            }, t('settingsBack'));
            return;
        }
        renderFolderPage(owner, page, () => {
            owner.settingsView = '';
            render(owner);
        });
        return;
    }
    const body = el('div', 'anomalous-settings-body');
    const drawBody = () => {
        const words = owner.settingsQuery || '';
        page.classList.toggle('is-searching', Boolean(words.trim()));
        if (words.trim()) {
            panel._settingsResults ??= searchResults(body, [
                ...SETTINGS_TABS.map(({ id, labelKey }) => ({ label: t(labelKey), cards: CARDS[id](owner, redraw, WHOLE) })),
                { label: '', cards: [elsewhereGroup(owner)] },
            ]);
            panel._settingsResults.show(words);
            return;
        }
        panel._settingsResults?.stop();
        panel._settingsResults = null;
        body.replaceChildren(...drawTab(owner, tab, redraw));
    };
    // No title of its own: the header over the page already says Settings.
    const head = el('div', 'anomalous-settings-top');
    head.append(button('anomalous-scan-back', t('settingsBack'), () => leaveSettingsPage(owner)),
        searchBox(owner.settingsQuery || '', words => { owner.settingsQuery = words; drawBody(); }));
    page.append(head, tabBar(owner, tab), body);
    drawBody();
    panel.replaceChildren(page);
    panel.scrollTop = top;
    const target = owner.settingsSection;
    const focus = owner.settingsFocus;
    if (!target) return;
    owner.settingsSection = '';
    owner.settingsFocus = '';
    requestAnimationFrame(() => bringCard(panel, page, target, focus));
}

export function isSettingsPageOpen(owner) {
    return Boolean(owner.settingsPanel && owner.settingsPanel.style.display !== 'none');
}

/** Opens the page (at `tab`, an old tab's name too, scrolled to its card `section`, opened, there `focus` given
 * focus: the box marked data-settings-focus; else the tab seen last); `keepReturn`: drawn again in place
 * (language change), Back still goes where it went. `view: 'folders'`: straight to Model folders, whose
 * Back then leaves the settings. */
export function openSettingsPage(owner, { keepReturn = false, tab = '', section = '', focus = '', view = '' } = {}) {
    if (!keepReturn && !isSettingsPageOpen(owner)) {
        owner.settingsReturn = owner.currentShellPage?.() || 'home';
        owner.settingsView = '';
        owner.settingsViewDirect = false;
        owner.settingsQuery = '';
    }
    if (view === 'folders') {
        owner.settingsView = 'folders';
        owner.settingsViewDirect = true;
    }
    if (tab) {
        const target = resolveSettingsTarget(tab, section);
        owner.settingsTab = target.tab;
        owner.settingsSection = target.section;
        owner.settingsFocus = focus;
        owner.settingsView = '';
        owner.settingsQuery = '';
    }
    owner.enterToolPage?.('settings');
    owner.hideAllPanels();
    owner.settingsPanel.style.display = 'flex';
    document.getElementById('anomalous-global-settings-btn')?.classList.add('is-active');
    render(owner);
}

/** Back to the page the gear was pressed on. */
export function leaveSettingsPage(owner) {
    const back = owner.settingsReturn || 'home';
    owner.settingsReturn = null;
    if (back === 'scan') owner.openScanPage();
    else if (back === 'doctor') owner.openDoctorPage();
    else owner.goTo(['assistant', 'settings'].includes(back) ? 'home' : back);
}

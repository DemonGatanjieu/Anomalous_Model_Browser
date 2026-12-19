// Verifies browser.js lazy-loading: reduced static import fan-out, zero lazy loads
// on close()/hideAllPanels() when unopened, cleanup hooks when opened, race-safe
// cancellation of stale tab/page switches, and recipeReturnState preservation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const THIS_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(THIS_FILE), '..');
const BROWSER_PATH = path.join(ROOT, 'web', 'modules', 'browser.js');
const NAV_PATH = path.join(ROOT, 'web', 'modules', 'ui_browser_navigation.js');

const STATIC_IMPORT_RE = /(?:^|\n)\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(([^)]+)\)/g;

const EXPECTED_LAZY = [
    './ui_audio_studio.js',
    './ui_audio_gallery.js',
    './ui_script_page.js',
    './ui_script_director.js',
    './ui_audio_sidebar.js',
    './audio_engines.js',
    './ui_doctor.js',
    './ui_model_sources.js',
    './ui_scan_page.js',
    './scan_runner.js',
    './ui_prompt_composer.js',
    './ui_gallery_detail.js',
    './ui_gallery_viewer.js',
    './ui_model_editor.js',
    './ui_update_guide.js',
    './ui_notebooks.js',
    './ui_notebook_editor.js',
    './ui_recipe_catalog.js',
    './ui_saves_list.js',
    './ui_recipes.js',
];

function staticImports(file) {
    const src = fs.readFileSync(file, 'utf8');
    return [...src.matchAll(STATIC_IMPORT_RE)].map((m) => m[1]);
}

function lineCount(file) {
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n').length;
}

if (!process.argv.includes('--run-vm')) {
    const browserSrc = fs.readFileSync(BROWSER_PATH, 'utf8');
    const browserStatics = staticImports(BROWSER_PATH);
    const navStatics = staticImports(NAV_PATH);

    assert.ok(browserStatics.length <= 23, `Expected <= 23 static imports in browser.js, got ${browserStatics.length}`);
    assert.equal(navStatics.length, 1, `Expected 1 static import in ui_browser_navigation.js, got ${navStatics.length}`);
    assert.ok(lineCount(BROWSER_PATH) <= 600, 'browser.js must remain <= 600 lines');
    assert.ok(lineCount(NAV_PATH) <= 600, 'ui_browser_navigation.js must remain <= 600 lines');

    for (const spec of EXPECTED_LAZY) {
        assert.ok(!browserStatics.includes(spec), `${spec} should not be statically imported by browser.js`);
        assert.ok(!navStatics.includes(spec), `${spec} should not be statically imported by ui_browser_navigation.js`);
        assert.ok(browserSrc.includes(`import('${spec}')`), `${spec} must use a static literal dynamic import in browser.js`);
    }
    for (const file of [BROWSER_PATH, NAV_PATH]) {
        const src = fs.readFileSync(file, 'utf8');
        for (const [, arg] of src.matchAll(DYNAMIC_IMPORT_RE)) {
            assert.match(arg.trim(), /^'\.\/[^']+\.js'$/, `Non-literal dynamic import(${arg}) in ${path.basename(file)}`);
        }
    }

    execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', THIS_FILE, '--run-vm'], {
        stdio: 'inherit',
        cwd: ROOT,
    });
    console.log(`lazy_browser_load: passed (browser.js static imports: 43 -> ${browserStatics.length}, ui_browser_navigation.js: 5 -> ${navStatics.length}).`);
    process.exit(0);
}

// --- VM harness running the real browser.js and ui_browser_navigation.js ---
function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

function makeEl(tag = 'div') {
    const classes = new Set();
    const children = [];
    const el = {
        tagName: tag.toUpperCase(),
        style: { display: 'none' },
        hidden: false,
        dataset: {},
        children,
        classList: {
            add: (...xs) => xs.forEach((x) => classes.add(x)),
            remove: (...xs) => xs.forEach((x) => classes.delete(x)),
            toggle: (x, force) => (force === undefined ? (classes.has(x) ? (classes.delete(x), false) : (classes.add(x), true)) : (force ? classes.add(x) : classes.delete(x), force)),
            contains: (x) => classes.has(x),
        },
        querySelector: () => null,
        querySelectorAll: () => [],
        replaceChildren: (...xs) => { children.length = 0; children.push(...xs); },
        remove: () => {},
        focus: () => {},
        getClientRects: () => [],
        getAttribute: () => null,
    };
    return el;
}

const flush = () => new Promise((r) => setImmediate(r));

async function createHarness() {
    const calls = [];
    const dynamicLoads = [];
    const gates = new Map(); // spec -> deferred | Error
    const queryMap = new Map();

    const makeMockModule = (spec, exportsObj, ctx) => {
        const names = Object.keys(exportsObj);
        return new vm.SyntheticModule(names, function () {
            for (const name of names) this.setExport(name, exportsObj[name]);
        }, { identifier: spec, context: ctx });
    };

    const noop = () => {};
    const staticMocks = {
        '../../../scripts/app.js': { app: { canvas: { selected_nodes: {} } } },
        './ui_detail.js': { showDetail: noop },
        './ui_visibility.js': { lockReveals: () => calls.push('lockReveals') },
        './model_widget_path.js': { setWidgetValuePath: noop },
        './ui_grid.js': { loadModels: noop, applyModelToCanvas: noop, stopMediaInContainer: () => calls.push('stopMediaInContainer') },
        './ui_sidebar.js': {
            createDOM() {
                this.modal = makeEl('div');
                this.grid = makeEl('div');
                this.detailPanel = makeEl('div');
                this.galleryGrid = makeEl('div');
                this.audioStudioPanel = makeEl('div');
                this.audioGalleryPanel = makeEl('div');
                this.scriptPanel = makeEl('div');
                this.doctorPanel = makeEl('div');
                this.scanPanel = makeEl('div');
                this.promptPanel = makeEl('div');
                this.nbPanel = makeEl('div');
                this.nbEditor = makeEl('div');
            },
            renderSidebar: noop,
            loadFolders: noop,
        },
        './ui_gallery.js': { loadGalleryImages: noop, refreshGalleryImages: noop, showGallerySelectMode: noop },
        './ui_model_history.js': { showGeneratedGallery: noop, loadAssistantHistory: noop, loadWorksStrip: noop },
        './notebook_canvas.js': { sendNotebookToCanvas: () => calls.push('sendNotebookToCanvas') },
        './ui_rail_more.js': { closeRailMore: noop },
        './ui_ai_float.js': { setAiFloatBrowserOpen: noop },
        './ui_node_assistant.js': { initAssistantPanel: noop, renderAssistantModelCard: noop, diagnoseNode: noop, openCurrentNode: noop, openLoraInsertionPicker: noop },
        './ui_node_model_picker.js': { _openGalleryReplacer: noop, findModelComboWidget: () => null },
        './prompt_boxes.js': { promptBoxes: () => [] },
        './shell_open_rules.js': { followsSelection: () => false, pageForNode: () => null },
        './ui_domain_switcher.js': { getActiveDomain: () => 'visual' },
        './ui_shell_nav.js': { startPage: () => 'models' },
        './interface_settings.js': { followComfyLanguage: noop },
        './ui_ai_art.js': { warmArt: noop },
        './ui_ai_starter_sheet.js': { STARTERS: [] },
        './ui_home.js': { HOME_ART: [] },
        './ui_sheet_beside.js': { sheetEditing: () => false },
        './ui_key_guard.js': { comfyDialogOpen: () => false, guardComfyShortcuts: noop },
    };

    const dynamicFactories = {
        './ui_audio_studio.js': () => ({
            renderAudioStudio: () => calls.push('renderAudioStudio'),
            stopAudioStudioPlayback: () => calls.push('stopAudioStudioPlayback'),
        }),
        './ui_audio_gallery.js': () => ({
            renderAudioGallery: () => calls.push('renderAudioGallery'),
            stopGalleryAudio: () => calls.push('stopGalleryAudio'),
        }),
        './ui_script_page.js': () => ({
            renderScriptPage: () => calls.push('renderScriptPage'),
        }),
        './ui_script_director.js': () => ({
            castScriptCharacter: (v) => calls.push(`cast:${v}`),
        }),
        './ui_audio_sidebar.js': () => ({
            getActiveAudioFilter: () => ({ type: 'all', value: null }),
            setActiveAudioFilter: (f) => calls.push(`setFilter:${f?.type}:${f?.value}`),
            syncAudioSidebarSelection: () => calls.push('syncAudioSidebar'),
        }),
        './audio_engines.js': () => ({
            voiceGroupKey: (name) => `grp:${name}`,
        }),
        './ui_doctor.js': () => ({
            openDoctorPage: () => calls.push('openDoctorPage'),
        }),
        './ui_model_sources.js': () => ({
            showModelSources: (_owner, scope) => calls.push(`showModelSources:${scope}`),
        }),
        './ui_scan_page.js': () => ({
            openScanPage: () => calls.push('openScanPage'),
            renderScanPage: () => calls.push('renderScanPage'),
            leaveScanPage: () => calls.push('leaveScanPage'),
        }),
        './scan_runner.js': () => ({
            triggerDirectModelScan: () => calls.push('scanSingleModel'),
        }),
        './ui_prompt_composer.js': () => ({
            leavePromptPage: () => calls.push('leavePromptPage'),
            openPromptStudio: () => calls.push('openPromptStudio'),
        }),
        './ui_gallery_detail.js': () => ({
            showImageWorkbench: () => calls.push('showImageWorkbench'),
        }),
        './ui_gallery_viewer.js': () => ({
            showGalleryViewer: () => calls.push('showGalleryViewer'),
        }),
        './ui_model_editor.js': () => ({
            showEditModal: () => calls.push('showEditModal'),
        }),
        './ui_update_guide.js': () => ({
            closeUpdateGuide: () => calls.push('closeUpdateGuide'),
        }),
        './ui_notebooks.js': () => ({
            showNotebooks: () => calls.push('showNotebooks'),
            openCombo: () => calls.push('openCombo'),
            openComboByFilename: () => calls.push('openComboByFilename'),
            refreshNotebooks: () => calls.push('refreshNotebooks'),
            saveCurrentNotebook: async () => { calls.push('saveCurrentNotebook'); return true; },
            deleteCurrentNotebook: async () => { calls.push('deleteCurrentNotebook'); },
        }),
        './ui_notebook_editor.js': () => ({
            renderNotebookEditor: () => calls.push('renderNotebookEditor'),
        }),
        './ui_recipe_catalog.js': () => ({
            showRecipes() {
                calls.push('showRecipes');
                this.recipeReturnState = null;
            },
            refreshRecipes: async () => calls.push('refreshRecipes'),
        }),
        './ui_saves_list.js': () => ({
            refreshSaves: async () => calls.push('refreshSaves'),
            showSaves: () => calls.push('showSaves'),
        }),
        './ui_recipes.js': () => ({
            renderRecipeList: () => calls.push('renderRecipeList'),
            handleSaveRecipe: async () => calls.push('handleSaveRecipe'),
            async openRecipeByFilename(filename) {
                calls.push(`openRecipe:${filename}`);
                this.goTo?.('recipes');
                await Promise.resolve();
                calls.push(`returnState:${JSON.stringify(this.recipeReturnState)}`);
            },
        }),
    };

    const dynamicCache = new Map();
    const timers = [];
    const ctx = vm.createContext({
        console,
        Promise,
        Set,
        Map,
        Object,
        JSON,
        HTMLElement: class HTMLElement {},
        CustomEvent: class CustomEvent { constructor(t) { this.type = t; } },
        localStorage: { getItem: () => null, setItem: noop },
        window: { dispatchEvent: noop, addEventListener: noop },
        document: {
            getElementById: (id) => queryMap.get(id) || null,
            querySelector: (sel) => queryMap.get(sel) || null,
            querySelectorAll: () => [],
        },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        clearTimeout: noop,
    });

    const loadDynamic = async (spec) => {
        dynamicLoads.push(spec);
        const gate = gates.get(spec);
        if (gate instanceof Error) {
            gates.delete(spec);
            throw gate;
        }
        if (gate) await gate.promise;
        if (!dynamicCache.has(spec)) {
            const factory = dynamicFactories[spec];
            if (!factory) throw new Error(`Unexpected dynamic import: ${spec}`);
            const mod = makeMockModule(spec, factory(), ctx);
            await mod.link(() => { throw new Error('unexpected link'); });
            await mod.evaluate();
            dynamicCache.set(spec, mod);
        }
        return dynamicCache.get(spec);
    };

    const navMod = new vm.SourceTextModule(fs.readFileSync(NAV_PATH, 'utf8'), {
        identifier: 'ui_browser_navigation.js',
        context: ctx,
        importModuleDynamically: loadDynamic,
    });
    const browserMod = new vm.SourceTextModule(fs.readFileSync(BROWSER_PATH, 'utf8'), {
        identifier: 'browser.js',
        context: ctx,
        importModuleDynamically: loadDynamic,
    });

    const staticCache = new Map();
    const linker = async (spec) => {
        if (spec === './ui_browser_navigation.js') return navMod;
        if (!staticCache.has(spec)) {
            if (!staticMocks[spec]) throw new Error(`Unexpected static import: ${spec}`);
            staticCache.set(spec, makeMockModule(spec, staticMocks[spec], ctx));
        }
        return staticCache.get(spec);
    };
    await browserMod.link(linker);
    await browserMod.evaluate();

    const { AnomalousBrowser } = browserMod.namespace;
    const browser = new AnomalousBrowser();
    let page = 'models';
    browser.currentShellPage = () => page;
    browser.markShellPage = (p) => { page = p; };
    browser.goTo = (p) => {
        page = p;
        if (p === 'recipes') browser.showRecipes();
        if (p === 'voices') browser.switchAudioTab('presets');
    };
    browser.modal.classList.add('visible');

    return { browser, calls, dynamicLoads, gates, queryMap, setPage: (p) => { page = p; }, getPage: () => page };
}

// Test 1: close() and hideAllPanels() trigger ZERO lazy loads and do not throw when unopened.
{
    const h = await createHarness();
    h.browser.hideAllPanels();
    h.browser.close();
    await flush();
    assert.deepEqual(h.dynamicLoads, [], `Unopened close()/hideAllPanels() must not trigger dynamic imports, got: ${h.dynamicLoads}`);
    assert.equal(h.browser.modal.classList.contains('visible'), false);
    assert.equal(h.browser.modal.hidden, true);
}

// Test 2: Opening audioStudio loads only audio sidebar + studio, and close() stops it without loading gallery/scan.
{
    const h = await createHarness();
    await h.browser.switchAudioTab('presets');
    assert.deepEqual(h.dynamicLoads.sort(), ['./ui_audio_sidebar.js', './ui_audio_studio.js']);
    assert.ok(h.calls.includes('renderAudioStudio'));
    h.calls.length = 0;
    h.dynamicLoads.length = 0;
    h.browser.close();
    assert.ok(h.calls.includes('stopAudioStudioPlayback'), 'close() must stop loaded audio studio playback');
    assert.ok(!h.calls.includes('stopGalleryAudio'), 'close() must not touch unopened audio gallery');
    assert.deepEqual(h.dynamicLoads, [], 'close() must not trigger new lazy imports');
}

// Test 3: Rapid switchAudioTab('gallery') -> switchAudioTab('script') cancels stale gallery render.
{
    const h = await createHarness();
    const galleryGate = deferred();
    h.gates.set('./ui_audio_gallery.js', galleryGate);
    const pGallery = h.browser.switchAudioTab('gallery');
    const pScript = h.browser.switchAudioTab('script');
    await pScript;
    galleryGate.resolve();
    await pGallery;
    assert.ok(h.calls.includes('renderScriptPage'), 'active script tab must render');
    assert.ok(!h.calls.includes('renderAudioGallery'), 'stale gallery tab must NOT render after switch');
}

// Test 4: Closing mid-load cancels openDoctorPage().
{
    const h = await createHarness();
    const doctorGate = deferred();
    h.gates.set('./ui_doctor.js', doctorGate);
    const pDoctor = h.browser.openDoctorPage();
    h.browser.close();
    doctorGate.resolve();
    await pDoctor;
    assert.ok(!h.calls.includes('openDoctorPage'), 'openDoctorPage must not run after close()');
}

// Test 5: Navigating to doctor mid-load cancels openVoice().
{
    const h = await createHarness();
    const engGate = deferred();
    h.gates.set('./audio_engines.js', engGate);
    const pVoice = h.browser.openVoice('Alice');
    await h.browser.openDoctorPage();
    engGate.resolve();
    await pVoice;
    assert.ok(h.calls.includes('openDoctorPage'));
    assert.ok(!h.calls.some((c) => c.startsWith('setFilter:group:')), 'stale openVoice must not hijack audio filter after navigating away');
}

// Test 6: Switching recipes -> notebooks mid-load cancels stale showRecipes().
{
    const h = await createHarness();
    const catGate = deferred();
    h.gates.set('./ui_recipe_catalog.js', catGate);
    h.browser.nbPanel.style.display = 'flex';
    const pRecipes = h.browser.showRecipes();
    await h.browser.showNotebooks();
    catGate.resolve();
    await pRecipes;
    assert.ok(h.calls.includes('showNotebooks'));
    assert.ok(!h.calls.includes('showRecipes'), 'stale showRecipes must not render over showNotebooks');
}

// Test 7: openRecipeByFilename preserves caller-set recipeReturnState even before ui_recipes.js loads.
{
    const h = await createHarness();
    h.browser.nbPanel.style.display = 'flex';
    const opening = h.browser.openRecipeByFilename('r.json');
    h.browser.recipeReturnState = { activeTab: 'set', filename: 's.json' };
    await opening;
    assert.ok(h.calls.includes('showRecipes'));
    assert.ok(h.calls.includes('returnState:{"activeTab":"set","filename":"s.json"}'),
        `Expected preserved recipeReturnState, got calls: ${h.calls.join(', ')}`);
}

// Test 8: Externally mounted prompt page is cleaned up on hideAllPanels() only when hidden/closed.
{
    const h = await createHarness();
    h.browser.promptPanel.style.display = 'flex';
    h.browser.promptPanel.querySelector = (sel) => (sel === '.anomalous-prompt-page' ? {} : null);
    h.browser.hideAllPanels();
    await flush();
    assert.ok(h.calls.includes('leavePromptPage'), 'externally mounted prompt page must be cleaned up when hidden');
}

// Test 9: Externally opened update guide dialog is closed on close(), never imported when absent.
{
    const h = await createHarness();
    h.queryMap.set('dialog.anomalous-update-guide[open]', {});
    h.browser.close();
    await flush();
    assert.ok(h.calls.includes('closeUpdateGuide'), 'open update guide dialog must be closed on close()');
}

// Test 10: Rejected dynamic import clears cache so next call retries cleanly.
{
    const h = await createHarness();
    h.gates.set('./ui_doctor.js', new Error('network flake'));
    await assert.rejects(() => h.browser.openDoctorPage(), /network flake/);
    await h.browser.openDoctorPage();
    assert.ok(h.calls.includes('openDoctorPage'), 'next call after failed import must retry and succeed');
}

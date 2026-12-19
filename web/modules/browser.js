import { app } from "../../../scripts/app.js";
import { showDetail } from './ui_detail.js';
import { lockReveals } from './ui_visibility.js';
import { setWidgetValuePath } from './model_widget_path.js';
import { loadModels, applyModelToCanvas, stopMediaInContainer } from './ui_grid.js';
import { createDOM, renderSidebar, loadFolders } from './ui_sidebar.js';
import { closeWorkspace, hideAllPanels, registerPanelCleanup, runPanelCleanup } from './ui_browser_navigation.js';
import { loadGalleryImages, refreshGalleryImages, showGallerySelectMode } from './ui_gallery.js';
import { showGeneratedGallery, loadAssistantHistory, loadWorksStrip } from './ui_model_history.js';
import { sendNotebookToCanvas } from './notebook_canvas.js';
import { closeRailMore } from './ui_rail_more.js';
import { setAiFloatBrowserOpen } from './ui_ai_float.js';
import { initAssistantPanel, renderAssistantModelCard, diagnoseNode, openCurrentNode, openLoraInsertionPicker } from './ui_node_assistant.js';
import { _openGalleryReplacer, findModelComboWidget } from './ui_node_model_picker.js';
import { promptBoxes } from './prompt_boxes.js';
import { followsSelection, pageForNode } from './shell_open_rules.js';
import { getActiveDomain } from './ui_domain_switcher.js';
import { startPage } from './ui_shell_nav.js';
import { followComfyLanguage } from './interface_settings.js';
import { warmArt } from './ui_ai_art.js';
import { STARTERS } from './ui_ai_starter_sheet.js';
import { HOME_ART } from './ui_home.js';
import { sheetEditing } from './ui_sheet_beside.js';

// Cached dynamic loaders for heavy non-initial domains; static literal specifiers keep check_structure.mjs reachability exact.
const lazyRefs = {};
const lazyPromises = {};
function loadOnce(key, loader, onLoaded) {
    if (lazyRefs[key]) return Promise.resolve(lazyRefs[key]);
    if (!lazyPromises[key]) {
        lazyPromises[key] = loader().then((mod) => {
            lazyRefs[key] = mod;
            onLoaded?.(mod);
            return mod;
        }).catch((err) => {
            delete lazyPromises[key];
            throw err;
        });
    }
    return lazyPromises[key];
}

const loadAudioStudio = () => loadOnce('audioStudio', () => import('./ui_audio_studio.js'), m => registerPanelCleanup('audioStudio', m.stopAudioStudioPlayback));
const loadAudioGallery = () => loadOnce('audioGallery', () => import('./ui_audio_gallery.js'), m => registerPanelCleanup('audioGallery', m.stopGalleryAudio));
const loadScriptPage = () => loadOnce('scriptPage', () => import('./ui_script_page.js'));
const loadScriptDirector = () => loadOnce('scriptDirector', () => import('./ui_script_director.js'));
const loadAudioSidebar = () => loadOnce('audioSidebar', () => import('./ui_audio_sidebar.js'));
const loadAudioEngines = () => loadOnce('audioEngines', () => import('./audio_engines.js'));

const loadDoctor = () => loadOnce('doctor', () => import('./ui_doctor.js'));
const loadModelSources = () => loadOnce('modelSources', () => import('./ui_model_sources.js'));
const loadScanPage = () => loadOnce('scanPage', () => import('./ui_scan_page.js'), m => registerPanelCleanup('scanPage', m.leaveScanPage));
const loadScanRunner = () => loadOnce('scanRunner', () => import('./scan_runner.js'));
const loadPromptComposer = () => loadOnce('promptComposer', () => import('./ui_prompt_composer.js'), m => registerPanelCleanup('promptComposer', m.leavePromptPage));
const loadGalleryDetail = () => loadOnce('galleryDetail', () => import('./ui_gallery_detail.js'));
const loadGalleryViewer = () => loadOnce('galleryViewer', () => import('./ui_gallery_viewer.js'));
const loadModelEditor = () => loadOnce('modelEditor', () => import('./ui_model_editor.js'));
const loadUpdateGuide = () => loadOnce('updateGuide', () => import('./ui_update_guide.js'));

const loadNotebooks = () => loadOnce('notebooks', () => import('./ui_notebooks.js'));
const loadNotebookEditor = () => loadOnce('notebookEditor', () => import('./ui_notebook_editor.js'));
const loadRecipeCatalog = () => loadOnce('recipeCatalog', () => import('./ui_recipe_catalog.js'));
const loadSavesList = () => loadOnce('savesList', () => import('./ui_saves_list.js'));
const loadRecipes = () => loadOnce('recipes', () => import('./ui_recipes.js'));

const modalVisible = owner => Boolean(owner.modal?.classList?.contains('visible'));
const nextSeq = (owner, key) => { owner[key] = (owner[key] || 0) + 1; return owner[key]; };

function callLazyView(owner, refKey, loader, invoke) {
    if (lazyRefs[refKey]) return invoke(lazyRefs[refKey]);
    const req = nextSeq(owner, '_viewSeq');
    return loader().then((mod) => {
        if (req !== owner._viewSeq || !modalVisible(owner)) return;
        return invoke(mod);
    });
}

function callLazyOverlay(owner, refKey, loader, invoke) {
    if (lazyRefs[refKey]) return invoke(lazyRefs[refKey]);
    const req = nextSeq(owner, '_overlaySeq');
    return loader().then((mod) => {
        if (req !== owner._overlaySeq || !modalVisible(owner)) return;
        return invoke(mod);
    });
}

function renderAudioTabLoaded(owner, tabName, filter, pending, mods) {
    const { sidebar, gallery, script, studio } = mods;
    if (tabName === 'gallery') {
        sidebar.setActiveAudioFilter({ type: 'gallery', value: null });
        gallery.renderAudioGallery(owner.audioGalleryPanel, { owner });
    } else if (tabName === 'script') {
        script.renderScriptPage(owner.scriptPanel, owner, pending);
    } else {
        if (filter) sidebar.setActiveAudioFilter(filter);
        else if (sidebar.getActiveAudioFilter().type === 'gallery') sidebar.setActiveAudioFilter(null);
        studio.renderAudioStudio(owner.audioStudioPanel, { owner });
    }
    sidebar.syncAudioSidebarSelection(owner);
}

async function openRecipeByFilenameLazy(filename) {
    const before = this.recipeReturnState;
    const req = nextSeq(this, '_recipeOpenSeq');
    const [mod] = await Promise.all([loadRecipes(), loadRecipeCatalog()]);
    if (req !== this._recipeOpenSeq) return;
    const after = this.recipeReturnState;
    const pendingReturn = after && after !== before ? after : null;
    const opening = mod.openRecipeByFilename.call(this, filename);
    // Keep a return state set synchronously by the caller before showRecipes() wiped it.
    if (pendingReturn) this.recipeReturnState = pendingReturn;
    return opening;
}

// What a selected node holds, for the page opening the browser shows (shell_open_rules.js).
const NODE_KINDS = {
    takesPrompt: node => promptBoxes(node).length > 0,
    hasModel: node => Boolean(findModelComboWidget(node)),
};
const selectedCanvasNode = () => Object.values(app.canvas?.selected_nodes || {})[0] || null;

export class AnomalousBrowser {
    constructor() {
        this.modal = null;
        this.sidebar = null;
        this.grid = null;
        this.detailPanel = null;
        this.currentType = 'loras';
        this.currentPathIdx = 0;
        this.currentSubfolder = '/';
        this.foldersData = null;
        this.collapsedFolders = new Set(); // folders folded in the folder column (type + path), this session
        // Video covers play on hover unless you chose "always": fewer videos decoding at once.
        this.energySaving = localStorage.getItem('anomalous_energy_saving') !== 'false';
        this.cardThumbnailMode = localStorage.getItem('anomalous_card_thumbnail_mode') === 'original'
            ? 'original'
            : 'balanced';
        this.entryMode = 'floating';
        this._viewSeq = 0;
        this._voiceOpenSeq = 0;
        this._overlaySeq = 0;
        this._recipeOpenSeq = 0;
        this.createDOM();
    }

    /**
     * Opens the browser. `followSelection`: opened by the user (button, shortcut, menu), so a
     * node selected on the canvas picks the page: a text node opens the Prompts page on it, any
     * other node Current node (Settings -> Opening and window can turn this off). `node`: that
     * page for this node whatever the setting; `page`: this rail page (or 'assistant'). Neither
     * given while the job sheet's editor shows: Prompts, where its frames are edited (ui_sheet_beside.js).
     */
    show({ followSelection = false, node = null, page: wanted = null } = {}) {
        followComfyLanguage();
        warmArt([...HOME_ART, ...STARTERS.map(starter => `start_${starter.id}`)]); // the home page's cards and a new task's steps, before the page asks
        if (this._idleReleaseTimer) {
            clearTimeout(this._idleReleaseTimer);
            this._idleReleaseTimer = null;
        }
        const followed = followSelection && followsSelection() ? selectedCanvasNode() : null;
        const page = wanted || (!node && sheetEditing() ? 'prompts' : pageForNode(node || followed, NODE_KINDS));
        this.setTriggerVisible(false);
        window.dispatchEvent(new CustomEvent('anomalous-browser-open')); // the co-pilot, full screen or docked, makes way (ui_copilot.js)
        this.modal.hidden = false;
        this.modal.classList.add('visible');
        setAiFloatBrowserOpen(true); // the AI's card on the canvas steps back
        this.refreshCanvasNodeHint?.();
        if (page === 'assistant') {
            this.openCurrentNode();
            return;
        }
        if (page) {
            this.goTo(page);
            return;
        }
        if (!this.currentShellPage()) {
            this.goTo(startPage());
            return;
        }
        // Opened again: stay on the page, refresh what may have changed meanwhile.
        if (getActiveDomain() === 'audio') {
            const audioTabs = { 'audio-gallery': 'gallery', script: 'script' };
            this.switchAudioTab(audioTabs[this.currentShellPage()] || 'presets');
        } else if (!this.foldersData) {
            this.loadFolders();
        } else {
            this.loadModels();
        }
        if (this.currentShellPage() === 'gallery') void this.refreshGalleryImages();
        if (['prompts', 'poses'].includes(this.currentShellPage())) this.goTo(this.currentShellPage());
        if (this.currentShellPage() === 'scan') {
            const req = nextSeq(this, '_viewSeq');
            void loadScanPage().then((mod) => {
                if (req === this._viewSeq && modalVisible(this) && this.currentShellPage() === 'scan') {
                    return mod.renderScanPage(this, this.scanPanel);
                }
            });
        }
        if (this.savesListOn && this.nbPanel?.style.display === 'flex') {
            void loadSavesList().then((mod) => {
                if (modalVisible(this) && this.savesListOn && this.nbPanel?.style.display === 'flex') {
                    return mod.refreshSaves(this);
                }
            });
        }
    }

    /**
     * The canvas menu's "Open in AMB": selects `node` and opens its page; `section:
     * 'parameters'` opens Current node at the node's saved values.
     */
    showForNode(node, { section = '' } = {}) {
        app.canvas?.selectNode?.(node, false);
        const parameters = section === 'parameters';
        this.show({ node, page: parameters ? 'assistant' : null });
        if (parameters) this.assistantPanel?.querySelector('.anomalous-node-params')?.scrollIntoView({ block: 'start' });
    }

    /** The details of `model` (GET /anomalous/find_model's: with its type, path_idx and subfolder). */
    openModelDetail(model) {
        this.currentType = model.type || this.currentType;
        this.currentPathIdx = model.path_idx ?? 0;
        this.currentSubfolder = model.subfolder || '/';
        this.show({ page: 'models' });
        this.historyStack = [];
        this.showDetail(model);
        if (this.foldersData) this.renderSidebar();
    }

    /** The image / audio switch: the first page of that side. */
    handleDomainChange(domain) {
        this.goTo(domain === 'audio' ? 'voices' : 'models');
    }

    /** Single entry for audio-domain navigation: the rail, the audio list's entries and the domain switch. */
    switchAudioTab(tabName, filter = null) {
        const castInScript = tabName === 'presets' && filter?.type === 'group' && this.currentShellPage() === 'script';
        if (castInScript) {
            if (lazyRefs.scriptDirector) {
                lazyRefs.scriptDirector.castScriptCharacter(filter.value);
                return;
            }
            const req = nextSeq(this, '_viewSeq');
            return loadScriptDirector().then((director) => {
                if (req !== this._viewSeq || !modalVisible(this) || this.currentShellPage?.() !== 'script') return;
                director.castScriptCharacter(filter.value);
            });
        }
        this.hideAllPanels();
        const req = nextSeq(this, '_viewSeq');
        const targetPage = tabName === 'gallery' ? 'audio-gallery' : tabName === 'script' ? 'script' : 'voices';
        const targetPanel = tabName === 'gallery' ? this.audioGalleryPanel : tabName === 'script' ? this.scriptPanel : this.audioStudioPanel;
        const pending = tabName === 'script' ? (this.pendingScript || {}) : null;
        if (tabName === 'script') this.pendingScript = null;
        this.markShellPage?.(targetPage);
        if (targetPanel) targetPanel.style.display = tabName === 'script' ? 'flex' : 'block';

        const viewKey = tabName === 'gallery' ? 'audioGallery' : tabName === 'script' ? 'scriptPage' : 'audioStudio';
        const loadView = tabName === 'gallery' ? loadAudioGallery : tabName === 'script' ? loadScriptPage : loadAudioStudio;
        if (lazyRefs.audioSidebar && lazyRefs[viewKey]) {
            renderAudioTabLoaded(this, tabName, filter, pending, {
                sidebar: lazyRefs.audioSidebar, gallery: lazyRefs.audioGallery, script: lazyRefs.scriptPage, studio: lazyRefs.audioStudio,
            });
            return;
        }
        return Promise.all([loadAudioSidebar(), loadView()]).then(([sidebar, view]) => {
            if (req !== this._viewSeq || !modalVisible(this) || this.currentShellPage?.() !== targetPage || targetPanel?.style?.display === 'none') return;
            renderAudioTabLoaded(this, tabName, filter, pending, {
                sidebar,
                gallery: tabName === 'gallery' ? view : null,
                script: tabName === 'script' ? view : null,
                studio: tabName !== 'gallery' && tabName !== 'script' ? view : null,
            });
        });
    }

    /** One character's voice card: the Anomalous_TTS node's "import or edit characters". */
    openVoice(character) {
        const apply = ({ voiceGroupKey }, sidebar) => {
            const filter = character ? { type: 'group', value: voiceGroupKey(character), character } : null;
            if (this.currentShellPage() === 'voices') {
                this.switchAudioTab('presets', filter);
                return;
            }
            if (filter) sidebar.setActiveAudioFilter(filter);
            this.goTo('voices'); // keeps the filter just set
        };
        if (lazyRefs.audioEngines && lazyRefs.audioSidebar) {
            apply(lazyRefs.audioEngines, lazyRefs.audioSidebar);
            return;
        }
        const req = nextSeq(this, '_voiceOpenSeq');
        const viewReq = this._viewSeq;
        return Promise.all([loadAudioEngines(), loadAudioSidebar()]).then(([engines, sidebar]) => {
            if (req !== this._voiceOpenSeq || viewReq !== this._viewSeq || !modalVisible(this)) return;
            apply(engines, sidebar);
        });
    }

    /**
     * The Voices page's Voice-over view. `group`: a voice group key to choose (a card, the list);
     * `script`: `{ speech, subfolder }` of a generated file to voice again (the audio gallery).
     */
    openScript(group = null, script = null) {
        this.pendingScript = { character: group, script };
        if (this.currentShellPage() === 'script') this.switchAudioTab('script');
        else this.goTo('script');
    }

    close() {
        nextSeq(this, '_viewSeq');
        nextSeq(this, '_voiceOpenSeq');
        nextSeq(this, '_overlaySeq');
        nextSeq(this, '_recipeOpenSeq');
        nextSeq(this, '_nbEditSeq');
        nextSeq(this, '_recipeListSeq');
        lockReveals();
        this.stopGalleryQuery?.();
        this.dismissInspectedImage?.();
        this.assistantHistoryRequest?.abort();
        this.closeModelHistory?.();
        this.flushCanvasActivity?.();
        runPanelCleanup(this, 'promptComposer');
        this.closePosePage?.();
        if (lazyRefs.updateGuide) lazyRefs.updateGuide.closeUpdateGuide(this);
        else if (document.querySelector('dialog.anomalous-update-guide[open]')) {
            void loadUpdateGuide().then(m => m.closeUpdateGuide(this));
        }
        closeRailMore();
        runPanelCleanup(this, 'scanPage'); // a running scan's progress floats over the canvas
        this.modal.classList.remove('visible');
        this.modal.hidden = true;
        this.clearCanvasHintReturn?.();
        this.refreshCanvasNodeHint?.();
        this.setTriggerVisible(true);
        setAiFloatBrowserOpen(false); // and comes back for a task at work
        runPanelCleanup(this, 'audioStudio');
        runPanelCleanup(this, 'audioGallery');
        const canvas = document.getElementById('graph-canvas');
        if (canvas instanceof HTMLElement) canvas.focus({ preventScroll: true });
        if (this._modelLoadController) this._modelLoadController.abort();
        if (this._modelMediaObserver) this._modelMediaObserver.disconnect();
        this.modal.querySelectorAll('video, audio').forEach(media => media.pause());
        this.stopMediaInContainer(this.grid);
        if (this._idleReleaseTimer) clearTimeout(this._idleReleaseTimer);
        this._idleReleaseTimer = setTimeout(() => {
            if (this.modal.classList.contains('visible')) return;
            this.stopMediaInContainer(this.grid);
            this.grid.replaceChildren();
            this.models = [];
            // The output gallery reloads its first page when opened again.
            this.galleryGrid.querySelectorAll('.anomalous-gallery-card').forEach(card => card.remove());
            this.galleryImagesList = [];
        }, 90000);
    }

    setTriggerVisible(visible) {
        const trigger = this.triggerButton || document.getElementById('anomalous-trigger-btn');
        trigger?.classList.toggle('anomalous-trigger-hidden', !visible || this.entryMode !== 'floating');
    }
}

AnomalousBrowser.prototype.openDoctorPage = function () { return callLazyView(this, 'doctor', loadDoctor, m => m.openDoctorPage(this)); };
AnomalousBrowser.prototype.showModelSources = function (scope) { return callLazyOverlay(this, 'modelSources', loadModelSources, m => m.showModelSources(this, scope)); };
AnomalousBrowser.prototype.diagnoseNode = diagnoseNode;
AnomalousBrowser.prototype.openCurrentNode = function () { openCurrentNode(this); };
AnomalousBrowser.prototype.initAssistantPanel = initAssistantPanel;
AnomalousBrowser.prototype.renderAssistantModelCard = renderAssistantModelCard;
AnomalousBrowser.prototype._loadAssistantHistory = loadAssistantHistory;
AnomalousBrowser.prototype.loadWorksStrip = function (filename, container, model) { return loadWorksStrip(this, filename, container, model); };
AnomalousBrowser.prototype._openGalleryReplacer = _openGalleryReplacer;
AnomalousBrowser.prototype.openLoraInsertionPicker = openLoraInsertionPicker;

AnomalousBrowser.prototype.showNotebooks = function (...args) { return callLazyView(this, 'notebooks', loadNotebooks, m => m.showNotebooks.call(this, ...args)); };
AnomalousBrowser.prototype.openCombo = function (...args) { return callLazyView(this, 'notebooks', loadNotebooks, m => m.openCombo.call(this, ...args)); };
AnomalousBrowser.prototype.openComboByFilename = async function (...args) {
    const req = nextSeq(this, '_viewSeq');
    const mod = await loadNotebooks();
    if (req !== this._viewSeq) return;
    return mod.openComboByFilename.call(this, ...args);
};
AnomalousBrowser.prototype.closeWorkspace = closeWorkspace;
AnomalousBrowser.prototype.refreshNotebooks = function (...args) {
    if (!lazyRefs.notebooks) return Promise.resolve();
    return lazyRefs.notebooks.refreshNotebooks.call(this, ...args);
};
AnomalousBrowser.prototype.saveCurrentNotebook = async function (...args) {
    const mod = await loadNotebooks();
    return mod.saveCurrentNotebook.call(this, ...args);
};
AnomalousBrowser.prototype.deleteCurrentNotebook = async function (...args) {
    const mod = await loadNotebooks();
    return mod.deleteCurrentNotebook.call(this, ...args);
};
AnomalousBrowser.prototype.renderNotebookEditor = function (...args) {
    if (lazyRefs.notebookEditor) return lazyRefs.notebookEditor.renderNotebookEditor.call(this, ...args);
    const req = nextSeq(this, '_nbEditSeq');
    return loadNotebookEditor().then((mod) => {
        if (req !== this._nbEditSeq || !modalVisible(this) || this.nbPanel?.style?.display !== 'flex' || this.nbEditor?.hidden) return;
        return mod.renderNotebookEditor.call(this, ...args);
    });
};
AnomalousBrowser.prototype.sendNotebookToCanvas = sendNotebookToCanvas;

AnomalousBrowser.prototype.showRecipes = function (...args) {
    if (lazyRefs.recipeCatalog) return lazyRefs.recipeCatalog.showRecipes.call(this, ...args);
    const req = nextSeq(this, '_viewSeq');
    return loadRecipeCatalog().then((mod) => {
        if (req !== this._viewSeq || !modalVisible(this) || this.nbPanel?.style?.display !== 'flex') return;
        return mod.showRecipes.call(this, ...args);
    });
};
AnomalousBrowser.prototype.showSaves = function (...args) {
    if (lazyRefs.savesList) return lazyRefs.savesList.showSaves.call(this, ...args);
    const req = nextSeq(this, '_viewSeq');
    return loadSavesList().then((mod) => {
        if (req !== this._viewSeq) return;
        return mod.showSaves.call(this, ...args);
    });
};
AnomalousBrowser.prototype.openRecipeByFilename = openRecipeByFilenameLazy;
AnomalousBrowser.prototype.refreshRecipes = async function (...args) {
    const mod = await loadRecipeCatalog();
    return mod.refreshRecipes.call(this, ...args);
};
AnomalousBrowser.prototype.renderRecipeList = function (...args) {
    if (lazyRefs.recipes) return lazyRefs.recipes.renderRecipeList.call(this, ...args);
    const req = nextSeq(this, '_recipeListSeq');
    return loadRecipes().then((mod) => {
        if (req !== this._recipeListSeq || !modalVisible(this) || this.nbPanel?.style?.display !== 'flex') return;
        return mod.renderRecipeList.call(this, ...args);
    });
};
AnomalousBrowser.prototype.handleSaveRecipe = async function (...args) {
    const mod = await loadRecipes();
    return mod.handleSaveRecipe.call(this, ...args);
};
AnomalousBrowser.prototype.openPromptStudio = function (...args) { return callLazyView(this, 'promptComposer', loadPromptComposer, m => m.openPromptStudio.call(this, ...args)); };

AnomalousBrowser.prototype.loadGalleryImages = loadGalleryImages;
AnomalousBrowser.prototype.refreshGalleryImages = refreshGalleryImages;
AnomalousBrowser.prototype.showGeneratedGallery = showGeneratedGallery;
AnomalousBrowser.prototype.showGallerySelectMode = showGallerySelectMode;
AnomalousBrowser.prototype.showGalleryViewer = function (...args) { return callLazyOverlay(this, 'galleryViewer', loadGalleryViewer, m => m.showGalleryViewer.call(this, ...args)); };
AnomalousBrowser.prototype.showImageWorkbench = function (...args) { return callLazyOverlay(this, 'galleryDetail', loadGalleryDetail, m => m.showImageWorkbench.call(this, ...args)); };

AnomalousBrowser.prototype.createDOM = createDOM;
AnomalousBrowser.prototype.openScanPage = function (view) { return callLazyView(this, 'scanPage', loadScanPage, m => m.openScanPage(this, view)); };
AnomalousBrowser.prototype.scanSingleModel = function (...args) {
    if (lazyRefs.scanRunner) return lazyRefs.scanRunner.triggerDirectModelScan.call(this, ...args);
    return loadScanRunner().then(m => m.triggerDirectModelScan.call(this, ...args));
};
AnomalousBrowser.prototype.renderSidebar = renderSidebar;
AnomalousBrowser.prototype.loadFolders = loadFolders;
AnomalousBrowser.prototype.hideAllPanels = hideAllPanels;

AnomalousBrowser.prototype.loadModels = loadModels;
AnomalousBrowser.prototype.applyModelToCanvas = applyModelToCanvas;
AnomalousBrowser.prototype.stopMediaInContainer = stopMediaInContainer;

AnomalousBrowser.prototype.showDetail = showDetail;
AnomalousBrowser.prototype.showEditModal = function (...args) { return callLazyOverlay(this, 'modelEditor', loadModelEditor, m => m.showEditModal.call(this, ...args)); };
AnomalousBrowser.prototype.setWidgetValuePath = setWidgetValuePath;

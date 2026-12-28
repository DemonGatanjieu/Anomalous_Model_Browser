/**
 * Page navigation for the shell: `owner.goTo(page)` for the rail, the home cards and the
 * domain switch; which page shows its list column (and whether that list is open); the
 * page title in the header (in its place the tabs of Workflows, ui_workflow_tabs.js, and of Models, ui_model_tabs.js), and
 * before it the way back: to the page a rail-less one belongs to, or to Home when opened there;
 * the page reopened next time; the number keys 1-9 to the rail's pages while the browser is open
 * (shell_open_rules.js).
 *
 * Pages: home, activity, ai (the AI workbench), models, gallery, poses, prompts (Prompt Studio, which can also move beside the
 * canvas), voices, script, audio-gallery (base pages); recipes, cast, combos, saves (workspaces over the base
 * page, closed with `closeWorkspace()`); doctor, assistant, scan, settings (tool pages, entered
 * through `owner.enterToolPage`).
 */

import { translate as t } from './locales.js';
import { lockReveals } from './ui_visibility.js';
import { getActiveDomain, setActiveDomain } from './ui_domain_switcher.js';
import { renderHome } from './ui_home.js';
import { renderActivityPage } from './ui_activity.js';
import { renderAiWorkbench, watchAiTasks } from './ui_ai_workbench.js';
import { watchForUser } from './ui_ai_notify.js';
import { openPosePicker } from './ui_pose_picker.js';
import { leaveCoverChoosing } from './ui_gallery_card.js';
import { showPromptPage } from './ui_prompt_composer.js';
import { railPageForKey } from './shell_open_rules.js';
import { WORKFLOW_PAGES, createWorkflowTabs } from './ui_workflow_tabs.js';
import { createModelTabs } from './ui_model_tabs.js';
import { captureReturnState, restoreReturnState } from './ui_canvas_node_hint.js';

const LAST_PAGE_KEY = 'anomalous_last_page';
const REMEMBERED = new Set(['home', 'activity', 'ai', 'models', 'gallery', 'prompts', 'poses', 'voices', 'script', 'audio-gallery']);
const AUDIO_PAGES = new Set(['voices', 'script', 'audio-gallery']);
// The audio tab (browser.switchAudioTab) of each audio page.
const AUDIO_TABS = { voices: 'presets', script: 'script', 'audio-gallery': 'gallery' };
// Pages without a rail entry light the one they belong to, and lead back there by the header's button...
const PARENTS = { doctor: 'recipes', scan: 'models', activity: 'home' };
// ...or need no way back: Voice-over and Audio are views of Voices (same list column), Characters, Combos and Saves tabs of Workflows.
const RAIL_OF = { ...PARENTS, script: 'voices', 'audio-gallery': 'voices', cast: 'recipes', combos: 'recipes', saves: 'recipes' };
const railOf = page => RAIL_OF[page] || page;
// Pages with a list column, and where each remembers whether you closed it.
const LIST_KEYS = {
    models: 'anomalous_user_sidebar_closed',
    voices: 'anomalous_audio_list_closed',
    script: 'anomalous_audio_list_closed',
    'audio-gallery': 'anomalous_audio_list_closed',
};
const TITLE_KEYS = {
    home: 'shellHome', activity: 'activityTitle', ai: 'shellAi', models: 'shellTitleModels', gallery: 'gallery', prompts: 'shellPrompts', poses: 'posePickerTitle', recipes: 'recipeTitle',
    cast: 'shellCast', combos: 'shellCombos', voices: 'shellVoices', script: 'shellVoices', 'audio-gallery': 'shellVoices',
    doctor: 'sidebarDoctor', assistant: 'sidebarAssistant', scan: 'scanPageTitle', saves: 'snapshotTitle', settings: 'sidebarSettings',
};
// Below this width the list covers the page instead of sitting beside it, and starts closed.
const NARROW_PX = 760;

const read = (key) => {
    try { return localStorage.getItem(key); } catch (_) { return null; }
};
const write = (key, value) => {
    try { localStorage.setItem(key, value); } catch (_) { /* a per-viewer convenience only */ }
};

/** The page to open first: the last one used, else home. */
export function startPage() {
    const saved = read(LAST_PAGE_KEY);
    return REMEMBERED.has(saved) ? saved : 'home';
}

/**
 * Wires navigation onto `owner`. `rail`: from createShellRail; `back` and `listToggle`: the
 * header's back and list buttons; `title`: the header's page title element, the tabs go before it.
 */
export function installShellNavigation(owner, { container, rail, back, listToggle, title }) {
    let current = null;
    let lastVoiceView = 'voices'; // the rail's Voices entry reopens the view used last
    let poseReturnState = null; // page opened before entering Pose Library, for the docked back button
    let pressedHome = false; // the last press was on Home itself: what opens now was opened from there
    let fromHome = false;
    document.addEventListener('click', (e) => { pressedHome = owner.homePanel.contains(e.target); }, true);
    const narrow = () => container.clientWidth > 0 && container.clientWidth < NARROW_PX;

    const tabs = [createWorkflowTabs(owner), createModelTabs(owner)];
    title.before(...tabs.map(item => item.root));

    const setTitle = (page) => {
        tabs.forEach(item => item.show(page));
        title.hidden = page === 'models' || WORKFLOW_PAGES.includes(page);
        title.textContent = page ? t(TITLE_KEYS[page]) : '';
        container.dataset.page = page || ''; // what the header shows per page (the models search)
    };

    const poseEditing = () => Boolean(container.querySelector('.anomalous-pose-picker.is-editing'));
    const poseCompact = () => container.classList.contains('anomalous-docked') || container.classList.contains('anomalous-shell-narrow');
    const railFoldedForPage = (page = current) => page === 'poses' && (poseCompact() || poseEditing());

    const returnFromPoses = () => {
        const saved = poseReturnState;
        poseReturnState = null;
        if (saved?.page && saved.page !== 'poses') restoreReturnState(owner, saved);
        else owner.goTo('home');
    };

    // The way back, by the name of the page it goes to: Home, when one of Home's own buttons opened this page (settings
    // has its own), else the page this one belongs to; and the page before the poses where those fold the rail away.
    // An open pose has a Back of its own.
    let backTo = 'home';
    const syncBack = () => {
        const page = container.dataset.page;
        const folded = page === 'poses' && poseCompact();
        const target = backTo = folded && poseReturnState?.page || (!fromHome && PARENTS[page]) || 'home';
        back.hidden = page === 'home' || page === 'settings' || !(folded || fromHome || PARENTS[page]) || (page === 'poses' && poseEditing());
        back.lastElementChild.textContent = owner.pageDisplayName(target);
        const label = t('pageBackTo', { page: owner.pageDisplayName(target) });
        back.setAttribute('aria-label', label);
        back.dataset.ambTooltip = label;
    };
    back.onclick = () => (container.dataset.page === 'poses' ? returnFromPoses() : owner.goTo(backTo));

    const syncRailToggle = (page = container.dataset.page) => { // the page shown, also a workspace over `current`
        const key = LIST_KEYS[page];
        const railMode = page === 'poses' && poseEditing();
        if (!railMode && page === 'poses') container.classList.remove('is-rail-peek');
        const peeking = railMode && container.classList.contains('is-rail-peek');
        rail.root.toggleAttribute('data-anomalous-escape', peeking);
        syncBack();
        const label = t(railMode ? 'railToggle' : 'sidebarToggle');
        listToggle.disabled = !key && !railMode;
        listToggle.classList.toggle('is-rail-mode', railMode);
        listToggle.setAttribute('aria-label', label);
        listToggle.dataset.ambTooltip = label;
        if (railMode) {
            listToggle.setAttribute('aria-controls', 'anomalous-rail');
            listToggle.setAttribute('aria-expanded', String(peeking));
        } else {
            listToggle.removeAttribute('aria-controls');
            listToggle.removeAttribute('aria-expanded');
        }
    };

    const applyList = (page) => {
        const key = LIST_KEYS[page];
        container.classList.toggle('anomalous-sidebar-closed', !key || narrow() || read(key) === 'true');
        syncRailToggle(page);
    };

    // Narrow window: the open list is a drawer over the page. Picking an entry, pressing the
    // dimmed page or Esc closes it, without changing what the page remembers.
    const drawerOpen = () => narrow() && !container.classList.contains('anomalous-sidebar-closed');
    const closeDrawer = () => container.classList.add('anomalous-sidebar-closed');
    const scrim = document.createElement('div');
    scrim.className = 'anomalous-list-scrim';
    scrim.onclick = closeDrawer;
    container.insertBefore(scrim, owner.sidebarWrapper.nextSibling);
    owner.sidebarWrapper.addEventListener('click', (e) => {
        if (!drawerOpen() || e.target.closest('.anomalous-folder-toggle, .anomalous-folder-open')) return;
        if (e.target.closest('.anomalous-folder-item, .anomalous-audio-nav-item')) closeDrawer();
    });
    window.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !owner.modal?.classList.contains('visible')) return;
        if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
        if (drawerOpen()) {
            closeDrawer();
            return;
        }
        if (current === 'poses' && container.classList.contains('is-rail-peek') && railFoldedForPage('poses')
            && !dialogOpen() && !document.querySelector('.anomalous-popup-menu, .anomalous-action-menu, .anomalous-pose-module-menu, .anomalous-pose-size-panel')) {
            const insideRail = owner.rail?.root?.contains(document.activeElement);
            owner.peekRail(false);
            if (insideRail) listToggle.focus({ preventScroll: true });
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    });

    // 1-9: the rail's pages from the top, while the browser is open and no dialog is over it. ComfyUI binds no plain digits; a number typed into a box stays in the box.
    const dialogOpen = () => [...document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]')]
        .some(node => node.getClientRects().length > 0);
    window.addEventListener('keydown', (e) => {
        if (!owner.modal?.classList.contains('visible')) return;
        const page = railPageForKey(e, rail.visiblePages());
        if (!page || dialogOpen()) return;
        e.preventDefault();
        pressedHome = false;
        owner.goTo(page === 'voices' ? lastVoiceView : page);
    });

    const toggleList = () => {
        if (listToggle.disabled) return;
        if (!LIST_KEYS[current] && current === 'poses') {
            if (poseEditing()) owner.peekRail();
            return;
        }
        const closed = !container.classList.contains('anomalous-sidebar-closed');
        container.classList.toggle('anomalous-sidebar-closed', closed);
        if (!narrow() && LIST_KEYS[current]) write(LIST_KEYS[current], String(closed));
    };
    listToggle.onclick = toggleList;

    // Crossing the narrow width re-decides the list: closed when narrow, as remembered when wide.
    let wasNarrow = null;
    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(() => {
            const now = narrow();
            container.classList.toggle('anomalous-shell-narrow', now);
            if (now !== wasNarrow && current) applyList(current);
            wasNarrow = now;
        }).observe(container);
    }

    // The side the list column was last drawn for. The stored side survives a reload, so it
    // cannot tell whether the list was drawn yet (opening straight onto an audio page left it empty).
    let listDomain = null;

    /** Switches the domain the list column and the "!" guide follow; loads the model list once. */
    const useDomain = (domain) => {
        if (getActiveDomain() !== domain) setActiveDomain(domain);
        const changed = listDomain !== domain;
        listDomain = domain;
        if (domain === 'audio') {
            if (changed) owner.renderSidebar();
            return;
        }
        if (!owner.foldersData) owner.loadFolders();
        else if (changed) {
            owner.renderSidebar();
            owner.loadModels();
        }
    };

    const enter = (page) => {
        lockReveals();
        if (page !== 'gallery') owner.stopGalleryQuery?.();
        owner.clearCanvasHintReturn?.();
        current = page;
        owner.refreshShield?.(); // after `current`: its dot is the page in front's (ui_gone_view.js)
        container.classList.remove('is-rail-peek');
        if (railOf(page) === 'voices') lastVoiceView = page;
        if (REMEMBERED.has(page)) write(LAST_PAGE_KEY, page);
        rail.setActive(railOf(page));
        setTitle(page);
        owner.refreshCanvasNodeHint?.();
    };

    const showModels = () => {
        owner.grid.style.display = 'grid';
        // Emptied after the browser sat closed (browser.js close()); reopened onto another page, nothing redrew it.
        if (!owner.grid.childElementCount && owner.foldersData) owner.loadModels();
        if (owner.detailPanel.innerHTML !== '') {
            owner.stopMediaInContainer(owner.detailPanel);
            owner.detailPanel.innerHTML = '';
            owner.currentDetailModel = null;
            owner.historyStack = [];
        }
    };

    const showGallery = () => {
        leaveCoverChoosing(owner);
        owner.galleryPanel.style.display = 'flex';
        void owner.refreshGalleryImages();
    };

    /** The recipe (or saves) workspace over the current page; closing it comes back here. */
    const openRecipes = ({ saves = false } = {}) => {
        owner.recipeSelectedTags = new Set();
        if (owner.nbPanel?.style.display !== 'flex') {
            if (typeof owner.recipeModelReturn !== 'function') {
                owner.workspaceReturnState = Object.fromEntries([
                    ['grid', owner.grid], ['detail', owner.detailPanel], ['gallery', owner.galleryPanel],
                    ['doctor', owner.doctorPanel], ['assistant', owner.assistantPanel], ['home', owner.homePanel],
                    ['activity', owner.activityPanel], ['ai', owner.aiPanel], ['scan', owner.scanPanel], ['settings', owner.settingsPanel],
                    ['audioStudio', owner.audioStudioPanel], ['script', owner.scriptPanel], ['audioGallery', owner.audioGalleryPanel],
                ].filter(([, panel]) => panel).map(([key, panel]) => [key, panel.style.display || 'none']));
            } else if (!owner.workspaceReturnState) {
                owner.workspaceReturnState = { grid: 'grid' };
            }
        }
        owner.hideAllPanels();
        container.classList.add('anomalous-workspace-open');
        owner.nbPanel.style.display = 'flex';
        owner.showRecipes({ saves });
    };

    owner.goTo = (page, { fromRail = false } = {}) => {
        const inWorkspace = owner.nbPanel?.style.display === 'flex';
        // The rail entry of the page you are on opens or closes its list; from a model's
        // detail it goes back to the grid instead.
        const atRoot = page !== 'models' || owner.grid.style.display !== 'none';
        if (fromRail && railOf(page) === railOf(current) && !inWorkspace && atRoot && LIST_KEYS[page]) {
            toggleList();
            return;
        }
        if (page === 'poses' && current === page && owner.closePosePage && !inWorkspace) {
            if (container.classList.contains('is-rail-peek')) owner.peekRail(false);
            return;
        }
        if (page !== current) fromHome = pressedHome;
        if (fromRail && page === 'voices') page = lastVoiceView;
        if (WORKFLOW_PAGES.includes(page)) {
            lockReveals();
            owner.stopGalleryQuery?.();
            // Workspaces belong to the image side: from an audio page they open over the models.
            if (AUDIO_PAGES.has(current)) owner.goTo('models');
            owner.clearCanvasHintReturn?.();
            container.classList.remove('is-rail-peek');
            rail.setActive(railOf(page));
            setTitle(page);
            syncRailToggle(page);
            if (page === 'recipes' || page === 'saves') openRecipes({ saves: page === 'saves' });
            else void (page === 'cast' ? owner.showCast() : owner.showNotebooks());
            owner.refreshCanvasNodeHint?.();
            return;
        }
        if (page === 'poses' && current !== 'poses') {
            const captured = captureReturnState(owner);
            poseReturnState = captured && captured.page !== 'poses' ? captured : null;
        }
        if (inWorkspace) owner.closeWorkspace();
        enter(page);
        if (AUDIO_PAGES.has(page)) {
            useDomain('audio');
            applyList(page);
            owner.switchAudioTab(AUDIO_TABS[page]);
            return;
        }
        useDomain('visual');
        owner.hideAllPanels();
        applyList(page);
        if (page === 'home') {
            owner.homePanel.style.display = 'flex';
            renderHome(owner, owner.homePanel);
        } else if (page === 'activity') {
            owner.activityPanel.style.display = 'flex';
            renderActivityPage(owner, owner.activityPanel);
        } else if (page === 'ai') {
            owner.aiPanel.style.display = 'flex';
            renderAiWorkbench(owner, owner.aiPanel);
        } else if (page === 'poses') {
            owner.closePosePage = openPosePicker(owner, owner.posePanel);
        } else if (page === 'gallery') {
            showGallery();
        } else if (page === 'prompts') {
            showPromptPage(owner);
        } else {
            showModels();
        }
    };

    /** Scan, doctor, assistant and settings: image-side pages without a rail entry. */
    owner.enterToolPage = (page) => {
        owner.clearCanvasHintReturn?.();
        if (page !== current) fromHome = pressedHome;
        if (owner.nbPanel?.style.display === 'flex') owner.closeWorkspace();
        useDomain('visual');
        current = page;
        container.classList.remove('is-rail-peek');
        rail.setActive(railOf(page));
        setTitle(page);
        applyList(page);
        if (page === 'assistant') container.classList.add('anomalous-sidebar-closed');
        owner.refreshCanvasNodeHint?.();
    };

    // A workspace opened another way (a combo from elsewhere) marks the rail and title.
    owner.markWorkspace = (page) => {
        owner.clearCanvasHintReturn?.();
        rail.setActive(railOf(page));
        setTitle(page);
        syncBack();
        owner.refreshCanvasNodeHint?.();
    };

    // Other modules mark tabs through these; they map onto the rail now.
    owner.setActiveHeaderTab = (button) => rail.setActive(button?.dataset?.page ?? null);
    owner.updateHeaderTabs = () => {};

    // Closing a workspace goes back to the page under it.
    const closeWorkspace = owner.closeWorkspace;
    owner.closeWorkspace = function (...args) {
        const result = closeWorkspace.apply(this, args);
        rail.setActive(railOf(current));
        setTitle(current);
        syncRailToggle(current);
        if (['prompts', 'poses', 'ai'].includes(current) && !args[0]?.returnToModel) owner.goTo(current);
        return result;
    };

    owner.refreshShellLanguage = () => {
        rail.refreshLanguage();
        setTitle(container.dataset.page);
        syncRailToggle();
        owner.onActivityRecorded();
        owner.refreshCanvasNodeHint?.();
        if (current === 'ai' && owner.aiPanel?.style.display !== 'none') renderAiWorkbench(owner, owner.aiPanel);
    };

    // A new entry shows at once on the pages that list entries.
    owner.onActivityRecorded = () => {
        if (current === 'home' && owner.homePanel.style.display !== 'none') renderHome(owner, owner.homePanel);
        if (current === 'activity' && owner.activityPanel.style.display !== 'none') renderActivityPage(owner, owner.activityPanel);
    };

    owner.currentShellPage = () => current;
    owner.shownShellPage = () => container.dataset.page || null; // also a workspace over it
    owner.pageDisplayName = (page) => (page && TITLE_KEYS[page] ? t(TITLE_KEYS[page]) : '');
    // Beside the job sheet (54-job-sheet.css) or on narrow/editing poses (82-pose-zoom.css) the rail folds away; this shows it until closed or a page is picked.
    owner.peekRail = (on = !container.classList.contains('is-rail-peek')) => {
        container.classList.toggle('is-rail-peek', on);
        syncRailToggle();
    };
    owner.syncRailToggle = () => syncRailToggle();
    // A dot on a rail entry: something new there (the AI workbench while the AI works elsewhere).
    owner.railNews = (page, on) => rail.setNews(page, on);
    watchAiTasks(owner);
    watchForUser(owner);
    // Pages reached another way (the audio list's own entries) still mark the rail and title.
    owner.markShellPage = enter;
}

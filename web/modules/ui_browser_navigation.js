/** Main browser panel visibility and recoverable detail cleanup. */

import { comfyDialogOpen, guardComfyShortcuts } from './ui_key_guard.js';

const panelCleanups = {
    audioStudio: null,
    audioGallery: null,
    scanPage: null,
    promptComposer: null,
};

/** Registers a cleanup hook once a lazily loaded panel module has arrived. */
export function registerPanelCleanup(key, fn) {
    if (Object.prototype.hasOwnProperty.call(panelCleanups, key)) {
        panelCleanups[key] = typeof fn === 'function' ? fn : null;
    }
}

/** Runs a registered panel cleanup synchronously; never imports unopened modules. */
export function runPanelCleanup(owner, key) {
    const cleanup = panelCleanups[key];
    if (cleanup) {
        cleanup();
        return;
    }
    // Prompts can also be mounted directly via ui_shell_nav.js without browser.js's loader.
    if (key === 'promptComposer' && owner?.promptPanel?.querySelector?.('.anomalous-prompt-page')) {
        void import('./ui_prompt_composer.js').then((mod) => {
            panelCleanups.promptComposer = mod.leavePromptPage;
            if (!owner.modal?.classList?.contains('visible') || owner.promptPanel?.style?.display === 'none') {
                mod.leavePromptPage();
            }
        }).catch(() => {});
    }
}

function restoreWorkspaceReturnPanel(owner) {
    const state = owner.workspaceReturnState;
    owner.workspaceReturnState = null;
    const panels = [
        ['grid', owner.grid],
        ['detail', owner.detailPanel],
        ['gallery', owner.galleryPanel],
        ['doctor', owner.doctorPanel],
        ['assistant', owner.assistantPanel],
        ['audioStudio', owner.audioStudioPanel],
        ['script', owner.scriptPanel],
        ['audioGallery', owner.audioGalleryPanel],
        ['home', owner.homePanel],
        ['activity', owner.activityPanel],
        ['ai', owner.aiPanel],
        ['prompt', owner.promptPanel],
        ['poses', owner.posePanel],
        ['scan', owner.scanPanel],
        ['settings', owner.settingsPanel],
    ];
    if (state) {
        for (const [key, panel] of panels) {
            if (panel && Object.prototype.hasOwnProperty.call(state, key)) panel.style.display = state[key];
        }
    }
    const hasVisiblePanel = panels.some(([, panel]) => panel && panel.style.display !== 'none');
    if (!hasVisiblePanel && owner.grid) owner.grid.style.display = 'grid';
}

export function closeWorkspace({ returnToModel = false } = {}) {
    if (this.comboBack) this.comboBack.onclick = null;
    this.dismissInspectedImage?.();
    this.recipeDetailFinish?.('closed');
    const abandonedRecipeModel = !returnToModel && typeof this.recipeModelReturn === 'function';
    if (abandonedRecipeModel) {
        this.recipeModelReturn = null;
        this.recipeReturnState = null;
        delete this.recipeDetailPayload;
        if (this.recipeListContainer) this.recipeListContainer.style.display = '';
        const bar = this.recipeView?.querySelector('.anomalous-wf-bar');
        if (bar) bar.style.display = '';
        if (this.detailPanel) {
            this.stopMediaInContainer?.(this.detailPanel);
            this.detailPanel.replaceChildren();
            this.detailPanel.style.display = 'none';
        }
        this.currentDetailModel = null;
        this.historyStack = [];
    }
    if (this.paramPanel) this.paramPanel.style.display = 'none';
    if (this.recipeView) this.recipeView.style.display = 'none';
    if (this.notebookBody) this.notebookBody.style.display = 'none';
    if (this.recipeContainer) this.recipeContainer.style.display = 'none';
    if (this.nbPanel) this.nbPanel.style.display = 'none';
    if (returnToModel) this.detailPanel.style.display = 'flex';
    else restoreWorkspaceReturnPanel(this);
}

// The back buttons of the pages one level down: a model's details, one combo, one recipe.
const BACK_BUTTONS = '.anomalous-detail-back, .anomalous-nb-back, .anomalous-wfd-back, .anomalous-sd-tune-back, .anomalous-ai-scrim';

/**
 * Esc on the browser: a page one level down (a model's details, one combo or one recipe) goes
 * back as its own back button does, the AI page's task list over its task goes away; any other
 * page closes the browser. Not while one of this
 * plugin's dialogs, overlays or menus, or a ComfyUI dialog, sits above it (they close
 * themselves; a card inside the browser that does says so with `data-anomalous-escape`), and
 * not while a text field has the key (Esc there belongs to the field). It
 * listens first (capture), so a dialog that closes on this same Esc still counts as above.
 * ComfyUI's own keybindings mark Esc as handled, so `defaultPrevented` says nothing here.
 * ComfyUI's dialogs are found by role (comfyDialogOpen); `.p-dialog-mask` was the older ones'.
 * The same setup keeps Ctrl+Enter typed in our fields from ComfyUI (ui_key_guard.js).
 */
export function bindBrowserEscape(owner) {
    guardComfyShortcuts();
    window.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !owner.modal?.classList.contains('visible')) return;
        if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
        const layered = [...document.body.children, ...(owner.nbPanel?.children || [])]
            .some(el => el !== owner.modal && el.getClientRects().length
                && (el.getAttribute('role') === 'menu' || [...el.classList].some(c => c.startsWith('anomalous-') && c.endsWith('overlay'))));
        if (layered || document.querySelector('dialog[open], .p-dialog-mask') || comfyDialogOpen()) return;
        if ([...document.querySelectorAll('[data-anomalous-escape]')].some(el => el.getClientRects().length)) return;
        // Voice-over lets go of its picked lines with this Esc (ui_script_director.js).
        if (owner.modal.querySelector('.anomalous-sd-line-card.is-picked')) return;
        // A model's Outputs window lies over its details inside the browser: Esc closes it, as its ✖ does.
        if (owner.closeModelHistory && !owner.modal.querySelector('.amb-history-panel')?.hidden) {
            owner.closeModelHistory();
            return;
        }
        const back = [...owner.modal.querySelectorAll(BACK_BUTTONS)].find(button => button.getClientRects().length);
        if (back) {
            if (owner.dismissInspectedImage) e.stopImmediatePropagation();
            back.click();
        }
        else owner.close();
    }, true);
}

export function hideAllPanels() {
    if (this.comboBack) this.comboBack.onclick = null;
    this.dismissInspectedImage?.();
    this.assistantHistoryRequest?.abort();
    this.closeModelHistory?.();
    const abandonedRecipeModel = typeof this.recipeModelReturn === 'function';
    this.recipeModelReturn = null;
    if (abandonedRecipeModel) {
        this.recipeReturnState = null;
        delete this.recipeDetailPayload;
        if (this.recipeListContainer) this.recipeListContainer.style.display = '';
        const bar = this.recipeView?.querySelector('.anomalous-wf-bar');
        if (bar) bar.style.display = '';
        if (this.detailPanel) {
            this.stopMediaInContainer?.(this.detailPanel);
            this.detailPanel.replaceChildren();
        }
        this.currentDetailModel = null;
        this.historyStack = [];
    }
    this.grid.style.display = 'none';
    this.detailPanel.style.display = 'none';
    if (this.galleryPanel) this.galleryPanel.style.display = 'none';
    if (this.nbPanel) this.nbPanel.style.display = 'none';
    if (this.doctorPanel) this.doctorPanel.style.display = 'none';
    if (this.assistantPanel) this.assistantPanel.style.display = 'none';
    if (this.paramPanel) this.paramPanel.style.display = 'none';
    if (this.audioStudioPanel) this.audioStudioPanel.style.display = 'none';
    if (this.scriptPanel) this.scriptPanel.style.display = 'none';
    if (this.audioGalleryPanel) this.audioGalleryPanel.style.display = 'none';
    if (this.homePanel) this.homePanel.style.display = 'none';
    if (this.activityPanel) this.activityPanel.style.display = 'none';
    if (this.aiPanel) this.aiPanel.style.display = 'none';
    if (this.promptPanel) this.promptPanel.style.display = 'none';
    runPanelCleanup(this, 'promptComposer');
    this.closePosePage?.();
    if (this.scanPanel) this.scanPanel.style.display = 'none';
    if (this.settingsPanel) this.settingsPanel.style.display = 'none';
    document.getElementById('anomalous-global-settings-btn')?.classList.remove('is-active');
    runPanelCleanup(this, 'scanPage');
    runPanelCleanup(this, 'audioStudio');
    runPanelCleanup(this, 'audioGallery');
    if (this.currentDetailObserver) {
        this.currentDetailObserver.disconnect();
        this.currentDetailObserver = null;
    }
}

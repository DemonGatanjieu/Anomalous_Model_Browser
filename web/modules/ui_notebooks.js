/**
 * The Combos page (搭配) as a workspace over the current page, filling it like Workflows, and the frame it shares with the
 * Characters page (ui_cast.js): the
 * list of combos (ui_combos.js), or one combo in its editor (ui_notebook_editor.js) under the bar
 * a workflow's details have: Back to its source (the list, the invoking model card or the opened character; Esc presses
 * it), its name (ui_combo_head.js), then Put on canvas and ⋯ (hand to AI, delete, asked once) at the right;
 * saving and deleting a combo (the files under workflows/anomalous_notebooks, which the
 * code still calls notebooks: combos were Prompt Notes before).
 */

import { isCast } from './cast_cards.js';
import { translate as t } from './locales.js';
import { modelNameSwitch } from './ui_model_name_switch.js';
import { renderComboList } from './ui_combos.js';
import { getCombo } from './image_keep.js';
import { anomalousConfirm } from './ui_dialog.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { handComboToAi } from './ui_ai_handoff.js';

function buildComboWorkspace(owner) {
    const container = document.createElement('div');
    container.className = 'anomalous-nb-container anomalous-combo-container';
    owner.comboHeader = document.createElement('div');
    owner.comboHeader.className = 'anomalous-nb-header';
    owner.comboBack = document.createElement('button');
    owner.comboBack.type = 'button';
    owner.comboBack.className = 'anomalous-wfd-back anomalous-nb-back';
    owner.comboTitle = document.createElement('div');
    owner.comboTitle.className = 'amb-combo-title';
    const actions = document.createElement('div');
    actions.className = 'anomalous-combo-head-actions';
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'anomalous-wfd-primary';
    use.onclick = async () => {
        const note = owner.currentNotebook;
        await owner.comboPrompts?.settle(); // words typed and not entered yet go too
        if (owner.currentNotebook === note && use.getClientRects().length) owner.sendNotebookToCanvas(null, owner.nbEditor.placementValues?.());
    };
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'anomalous-wf-icon-btn';
    more.textContent = '⋯';
    more.setAttribute('aria-haspopup', 'menu');
    more.onclick = () => {
        const note = owner.currentNotebook;
        if (!note) return;
        openPopupMenu(more, [
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => void handComboToAi(note) },
            { label: t('deleteNotebook'), danger: true, run: async () => {
                if (owner.currentNotebook === note && await anomalousConfirm(t('comboDeleteConfirm', { name: note.name }))) await owner.deleteCurrentNotebook();
            } },
        ]);
    };
    // Its words follow the language each time the editor opens.
    owner.comboHeadWords = () => {
        use.textContent = t('comboUse');
        use.title = t('comboUseHint');
        more.title = t('notebookMore');
        more.setAttribute('aria-label', more.title);
    };
    actions.append(modelNameSwitch('amb-combo-name-switch'), use, more);
    owner.comboHeader.append(owner.comboBack, owner.comboTitle, actions);

    const body = document.createElement('div');
    body.className = 'anomalous-nb-body';
    owner.comboList = document.createElement('div');
    owner.comboList.className = 'anomalous-combo-page';
    owner.nbEditor = document.createElement('div');
    owner.nbEditor.className = 'anomalous-nb-editor';
    owner.castPage = document.createElement('div');
    owner.castPage.className = 'anomalous-combo-page';
    owner.castSheet = document.createElement('div');
    owner.castSheet.className = 'amb-cast-opened';
    body.append(owner.comboList, owner.nbEditor, owner.castPage, owner.castSheet);
    container.append(owner.comboHeader, body);
    owner.nbPanel.appendChild(container);
    owner.notebookContainer = container;
    owner.notebookBody = body;
}

/** Brings the workspace up as `page` ('combos' or 'cast') with none of its views shown yet. */
export function openWorkspace(owner, page) {
    owner.recipeDetailFinish?.('closed');
    owner.modal?.classList.add('visible');
    if (owner.nbPanel && owner.nbPanel.style.display !== 'flex' && !owner.workspaceReturnState) {
        owner.workspaceReturnState = Object.fromEntries([
            ['grid', owner.grid], ['detail', owner.detailPanel], ['gallery', owner.galleryPanel],
            ['doctor', owner.doctorPanel], ['assistant', owner.assistantPanel], ['home', owner.homePanel], ['activity', owner.activityPanel], ['ai', owner.aiPanel],
            ['scan', owner.scanPanel],
        ].filter(([, panel]) => panel).map(([key, panel]) => [key, panel.style.display]));
    }
    for (const panel of [owner.grid, owner.detailPanel, owner.galleryPanel, owner.doctorPanel, owner.assistantPanel, owner.homePanel, owner.activityPanel, owner.aiPanel, owner.scanPanel, owner.paramPanel]) {
        if (panel) panel.style.display = 'none';
    }
    if (owner.recipeContainer) owner.recipeContainer.style.display = 'none';
    if (!owner.notebookContainer) buildComboWorkspace(owner);
    owner.nbPanel.style.display = 'flex';
    owner.notebookContainer.style.display = 'flex';
    owner.notebookBody.style.display = 'flex';
    for (const view of [owner.comboHeader, owner.comboList, owner.nbEditor, owner.castPage, owner.castSheet]) view.hidden = true;
    owner.markWorkspace?.(page);
}

/**
 * Opens the Combos workspace on its list, or with `editor` on `this.currentNotebook` in the
 * editor. With `returnToModel` Back goes to the model `modelName` it came from, with `cast` to the
 * card opened on the Characters page.
 */
export async function showNotebooks({ editor = false, returnToModel, modelName = '', cast = false } = {}) {
    const outerWorkspace = this.workspaceReturnState;
    openWorkspace(this, cast ? 'cast' : 'combos');

    const editing = editor && Boolean(this.currentNotebook);
    this.comboBack.disabled = false;
    const { filename, name } = this.currentNotebook || {};
    this.comboBack.textContent = cast ? `← ${name}` : returnToModel ? t('modelComboBack', { name: modelName }) : t('comboBack');
    this.comboBack.onclick = async () => {
        const note = this.currentNotebook;
        const back = this.comboBack.onclick;
        this.comboBack.disabled = true;
        try {
            if (!await finishComboSave(this, note)) return;
            if (this.comboBack.onclick !== back || !this.comboBack.getClientRects().length || !this.modal.classList.contains('visible')) return;
            if (cast) return await this.showCast({ file: filename });
            if (!returnToModel) return await this.showNotebooks();
            this.currentNotebook = null;
            this.closeWorkspace({ returnToModel: true });
            this.workspaceReturnState = outerWorkspace;
            await returnToModel(writes.has(note));
        } finally {
            if (this.comboBack.onclick === back) {
                this.comboBack.disabled = false;
                if (document.activeElement === document.body) this.comboBack.focus({ preventScroll: true });
            }
        }
    };
    this.comboHeader.hidden = !editing;
    this.comboHeadWords?.();
    this.comboList.hidden = editing;
    this.nbEditor.hidden = !editing;
    if (editing) {
        this.nbEditor.scrollTop = 0;
        this.renderNotebookEditor();
        if (returnToModel) this.comboBack.focus({ preventScroll: true });
        return;
    }
    this.currentNotebook = null;
    this.comboScope?.dispose();
    this.comboPrompts = null;
    await renderComboList(this, this.comboList);
}

/** Opens `note` in the editor. `back`: where Back goes instead of the list, { returnToModel, modelName } or { cast: true }. */
export function openCombo(note, back = {}) {
    this.currentNotebook = note;
    return this.showNotebooks({ editor: true, ...back });
}

/** Opens the combo saved as `filename` (from a toast after keeping an image as a combo). */
export async function openComboByFilename(filename) {
    this.show?.();
    const note = await getCombo(filename);
    if (isCast(note?.data)) await this.showCast({ file: filename });
    else if (note) await this.openCombo(note);
    else await this.showNotebooks();
}

/** Draws the list again when it is the view on screen (after a save). */
export async function refreshNotebooks() {
    if (this.nbPanel?.style.display !== 'flex') return;
    if (!this.comboList.hidden) await renderComboList(this, this.comboList);
    if (!this.castPage.hidden) await this.showCast();
}

const timers = new WeakMap();
const writes = new WeakMap();

export function scheduleComboSave(owner, note) {
    clearTimeout(timers.get(note));
    timers.set(note, setTimeout(() => owner.saveCurrentNotebook(note), 500));
}

/** Whether what was still to be saved of `note` is on disk. */
export async function finishComboSave(owner, note) {
    if (owner.currentNotebook === note) await owner.comboPrompts?.settle();
    let write = writes.get(note);
    if (timers.has(note) || write?.failed) owner.saveCurrentNotebook(note);
    do {
        write = writes.get(note);
        if (write && !await write.done) return false;
        if (timers.has(note)) owner.saveCurrentNotebook(note);
    } while (writes.get(note) !== write);
    return true;
}

export async function saveCurrentNotebook(note = this.currentNotebook) {
    if (!note) return false;
    clearTimeout(timers.get(note));
    timers.delete(note);
    const body = JSON.stringify(note);
    const write = { failed: false };
    this.notebookSaveQueue = (this.notebookSaveQueue || Promise.resolve()).then(async () => {
        try {
            const response = await fetch('/anomalous/save_notebook', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
            });
            const result = await response.json();
            if (!response.ok || result.status !== 'success') throw new Error('notebook save failed');
            if (this.currentNotebook === note) {
                this.nbSaveStatus?.remove();
                this.nbSaveStatus = null;
            }
            await this.refreshNotebooks();
            return true;
        } catch (error) {
            write.failed = true;
            console.warn('[AMB] Could not save combo:', note.filename, error);
            if (this.currentNotebook !== note) return false;
            const host = [this.nbEditor, this.castSheet].find(view => view && !view.hidden);
            if (host && !this.nbSaveStatus?.isConnected) {
                this.nbSaveStatus = document.createElement('p');
                this.nbSaveStatus.setAttribute('role', 'alert');
                host.prepend(this.nbSaveStatus);
            }
            if (this.nbSaveStatus) this.nbSaveStatus.textContent = t('notebookSaveError');
            return false;
        }
    });
    write.done = this.notebookSaveQueue;
    writes.set(note, write);
    return write.done;
}

/** Deletes the open combo (its file goes to the Recycle Bin) and goes back to the list. */
export async function deleteCurrentNotebook() {
    if (!this.currentNotebook) return;
    const note = this.currentNotebook;
    try {
        if (!await finishComboSave(this, note) || this.currentNotebook !== note) return;
        const response = await fetch('/anomalous/delete_notebook', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: note.filename }),
        });
        if (!response.ok || (await response.json()).status !== 'success') throw new Error('notebook delete failed');
        clearTimeout(timers.get(note));
        timers.delete(note);
        if (this.currentNotebook === note) await this.showNotebooks();
    } catch (e) {
        console.error('[AMB] Error deleting combo:', e);
    }
}

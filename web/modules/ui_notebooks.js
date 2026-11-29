/**
 * The Combos page (搭配) as a workspace over the current page, filling it like Workflows: the
 * list of combos (ui_combos.js), or one combo in its editor (ui_notebook_editor.js) under a bar
 * with Back to its source (the list or the invoking model card; Esc presses it);
 * saving and deleting a combo (the files under workflows/anomalous_notebooks, which the
 * code still calls notebooks: combos were Prompt Notes before).
 */

import { translate } from './locales.js';
import { renderComboList } from './ui_combos.js';
import { getCombo } from './image_keep.js';

const t = (key, params) => translate(key, params);

function buildComboWorkspace(owner) {
    const container = document.createElement('div');
    container.className = 'anomalous-nb-container anomalous-combo-container';
    owner.comboHeader = document.createElement('div');
    owner.comboHeader.className = 'anomalous-nb-header';
    owner.comboBack = document.createElement('button');
    owner.comboBack.type = 'button';
    owner.comboBack.className = 'anomalous-btn-ghost anomalous-nb-back';
    owner.comboHeader.append(owner.comboBack);

    const body = document.createElement('div');
    body.className = 'anomalous-nb-body';
    owner.comboList = document.createElement('div');
    owner.comboList.className = 'anomalous-combo-page';
    owner.nbEditor = document.createElement('div');
    owner.nbEditor.className = 'anomalous-nb-editor';
    body.append(owner.comboList, owner.nbEditor);
    container.append(owner.comboHeader, body);
    owner.nbPanel.appendChild(container);
    owner.notebookContainer = container;
    owner.notebookBody = body;
}

/**
 * Opens the Combos workspace on its list, or with `editor` on `this.currentNotebook` in the
 * editor. With `returnToModel` Back goes to the model `modelName` it came from.
 */
export async function showNotebooks({ editor = false, returnToModel, modelName = '' } = {}) {
    const outerWorkspace = this.workspaceReturnState;
    this.recipeDetailFinish?.('closed');
    this.modal?.classList.add('visible');
    if (this.nbPanel && this.nbPanel.style.display !== 'flex' && !this.workspaceReturnState) {
        this.workspaceReturnState = Object.fromEntries([
            ['grid', this.grid], ['detail', this.detailPanel], ['gallery', this.galleryPanel],
            ['doctor', this.doctorPanel], ['assistant', this.assistantPanel], ['home', this.homePanel], ['activity', this.activityPanel], ['ai', this.aiPanel],
            ['scan', this.scanPanel],
        ].filter(([, panel]) => panel).map(([key, panel]) => [key, panel.style.display]));
    }
    for (const panel of [this.grid, this.detailPanel, this.galleryPanel, this.doctorPanel, this.assistantPanel, this.homePanel, this.activityPanel, this.aiPanel, this.scanPanel, this.paramPanel]) {
        if (panel) panel.style.display = 'none';
    }
    if (this.recipeContainer) this.recipeContainer.style.display = 'none';
    if (!this.notebookContainer) buildComboWorkspace(this);
    this.nbPanel.style.display = 'flex';
    this.notebookContainer.style.display = 'flex';
    this.notebookBody.style.display = 'flex';
    this.markWorkspace?.('combos');

    const editing = editor && Boolean(this.currentNotebook);
    this.comboBack.disabled = false;
    this.comboBack.textContent = returnToModel ? t('modelComboBack', { name: modelName }) : t('comboBack');
    this.comboBack.onclick = async () => {
        const note = this.currentNotebook;
        const back = this.comboBack.onclick;
        this.comboBack.disabled = true;
        try {
            if (!await finishComboSave(this, note)) return;
            if (this.comboBack.onclick !== back || !this.comboBack.getClientRects().length || !this.modal.classList.contains('visible')) return;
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
    this.comboList.hidden = editing;
    this.nbEditor.hidden = !editing;
    if (editing) {
        this.renderNotebookEditor();
        if (returnToModel) this.comboBack.focus({ preventScroll: true });
        return;
    }
    this.currentNotebook = null;
    await renderComboList(this, this.comboList);
}

/** Opens `note` in the editor; from a model's Related combos, Back says that model's name. */
export function openCombo(note, returnToModel, modelName) {
    this.currentNotebook = note;
    return this.showNotebooks({ editor: true, returnToModel, modelName });
}

/** Opens the combo saved as `filename` (from a toast after keeping an image as a combo). */
export async function openComboByFilename(filename) {
    this.show?.();
    const note = await getCombo(filename);
    if (note) await this.openCombo(note);
    else await this.showNotebooks();
}

/** Draws the list again when it is the view on screen (after a save). */
export async function refreshNotebooks() {
    if (this.comboList && !this.comboList.hidden && this.nbPanel?.style.display === 'flex') {
        await renderComboList(this, this.comboList);
    }
}

const timers = new WeakMap();
const writes = new WeakMap();

export function scheduleComboSave(owner, note) {
    clearTimeout(timers.get(note));
    timers.set(note, setTimeout(() => owner.saveCurrentNotebook(note), 500));
}

async function finishComboSave(owner, note) {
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
            if (this.nbEditor && !this.nbEditor.hidden && !this.nbSaveStatus?.isConnected) {
                this.nbSaveStatus = document.createElement('p');
                this.nbSaveStatus.setAttribute('role', 'alert');
                this.nbEditor.prepend(this.nbSaveStatus);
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

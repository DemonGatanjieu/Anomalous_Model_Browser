/**
 * AMB's window while the job sheet's editor shows (ui_job_sheet.js). A frame's words are edited in Prompt Studio, so:
 * the editor opening brings AMB on Prompts by itself, with room beside the sheet, whether AMB was closed or open on
 * another page that holds nothing being edited (not Settings, a workspace or a dialog), temporarily docking the window
 * on the left so the canvas stays visible between Prompt Studio and the sheet; AMB opened again while the editor
 * shows, with no page asked for, opens on Prompts (browser.js show()); and while Prompt Studio is not open a bar at
 * the editor's top says where the words are edited, with a button back there. Wide view closes AMB's window, which
 * would cover the sheet; back at the side the editor brings it again. The rail folding away beside the sheet
 * is CSS (54-job-sheet.css), shown again with owner.peekRail (ui_shell_nav.js).
 */

import { onFrameLink, studioOpen } from './job_sheet_link.js';
import { translate as t } from './locales.js';

let editing = false; // the editor shows: set by ui_job_sheet.js as it makes and drops one
let tempDock = null; // temporary docked state while beside the job sheet

/** Whether the job sheet's editor shows now. */
export const sheetEditing = () => editing;

export function setSheetEditing(on) {
    editing = Boolean(on);
}

const roomBeside = () => document.body.classList.contains('anomalous-sheet-room');

function clearTempDock(restore) {
    if (!tempDock) return;
    const { container, wasMaximized, clear } = tempDock;
    tempDock = null;
    clear();
    if (!restore) return;
    container.classList.remove('anomalous-docked');
    if (wasMaximized) container.classList.add('anomalous-maximized');
}

function applySheetDock(owner) {
    const container = owner?.container || owner?.modal?.querySelector?.('#anomalous-container')
        || document.getElementById('anomalous-container');
    if (!container || tempDock || !roomBeside() || container.classList.contains('anomalous-docked')) return;
    const wasMaximized = container.classList.contains('anomalous-maximized');
    if (wasMaximized) container.classList.remove('anomalous-maximized');
    container.classList.add('anomalous-docked');
    const onClick = (event) => {
        if (event.target.closest?.('#anomalous-dock-btn, #anomalous-max-btn')) clearTempDock(false);
    };
    const onDblClick = (event) => {
        if (event.target.closest?.('#anomalous-header')
            && !event.target.closest?.('button, input, select, textarea, #anomalous-close')) {
            clearTempDock(false);
        }
    };
    container.addEventListener('click', onClick, true);
    container.addEventListener('dblclick', onDblClick, true);
    tempDock = {
        container,
        wasMaximized,
        clear: () => {
            container.removeEventListener('click', onClick, true);
            container.removeEventListener('dblclick', onDblClick, true);
        },
    };
}

/** Restores AMB's window frame if it was temporarily docked beside the job sheet. */
export function restoreSheetDock() {
    clearTempDock(true);
}

/** AMB open on something being edited, that Prompts must not replace by itself. */
function busy(owner) {
    if (owner.currentShellPage?.() === 'settings' || owner.nbPanel?.style.display === 'flex') return true;
    return [...document.querySelectorAll('[aria-modal="true"], .anomalous-dialog-overlay')].some(node => node.getClientRects().length > 0);
}

/** Prompts beside the sheet: asked for (`force`), or by itself with room for it, never over a page being edited. */
export function openStudioBeside(owner, force) {
    if (!owner?.openPromptStudio) return;
    if (!force && (!roomBeside() || (owner.modal?.classList.contains('visible') && busy(owner)))) return;
    if (!document.body.classList.contains('anomalous-prompt-studio-open')) applySheetDock(owner);
    if (!studioOpen()) owner.openPromptStudio();
}

/** AMB's window closed for the sheet spread over the canvas (Wide view), which it would cover; not while something is edited in it. */
export function closeForWide(owner) {
    if (owner?.modal?.classList.contains('visible') && !busy(owner)) owner.close();
}

/** The bar at the editor's top, shown while Prompt Studio is not open: { node, dispose() }. */
export function studioBar(openStudio) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-js-studio-bar';
    bar.setAttribute('role', 'note');
    const words = document.createElement('span');
    words.className = 'anomalous-js-studio-bar-words';
    words.textContent = t('jobSheetStudioAway');
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'anomalous-job-sheet-start anomalous-js-studio-bar-go';
    go.textContent = t('jobSheetOpenStudio');
    go.title = t('jobSheetOpenStudioHint');
    go.onclick = () => openStudio(true);
    bar.append(words, go);
    const draw = () => { bar.hidden = studioOpen(); };
    const stop = onFrameLink(draw);
    draw();
    return { node: bar, dispose: stop };
}

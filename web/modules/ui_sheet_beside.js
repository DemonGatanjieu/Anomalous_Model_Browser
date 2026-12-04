/**
 * AMB's window while the job sheet's editor shows (ui_job_sheet.js). A frame's words are edited in Prompt Studio, so:
 * the editor opening brings AMB on Prompts by itself, with room beside the sheet, whether AMB was closed or open on
 * another page that holds nothing being edited (not Settings, a workspace or a dialog); AMB opened again while the
 * editor shows, with no page asked for, opens on Prompts (browser.js show()); and while Prompt Studio is not open a
 * bar at the editor's top says where the words are edited, with a button back there. The rail folding away beside
 * the sheet is CSS (54-job-sheet.css), shown again with owner.peekRail (ui_shell_nav.js).
 */

import { onFrameLink, studioOpen } from './job_sheet_link.js';
import { translate as t } from './locales.js';

let editing = false; // the editor shows: set by ui_job_sheet.js as it makes and drops one

/** Whether the job sheet's editor shows now. */
export const sheetEditing = () => editing;

export function setSheetEditing(on) {
    editing = Boolean(on);
}

const roomBeside = () => document.body.classList.contains('anomalous-sheet-room');

/** AMB open on something being edited, that Prompts must not replace by itself. */
function busy(owner) {
    if (owner.currentShellPage?.() === 'settings' || owner.nbPanel?.style.display === 'flex') return true;
    return [...document.querySelectorAll('[aria-modal="true"], .anomalous-dialog-overlay')].some(node => node.getClientRects().length > 0);
}

/** Prompts beside the sheet: asked for (`force`), or by itself with room for it, never over a page being edited. */
export function openStudioBeside(owner, force) {
    if (!owner?.openPromptStudio) return;
    if (!force && (!roomBeside() || studioOpen() || (owner.modal?.classList.contains('visible') && busy(owner)))) return;
    owner.openPromptStudio();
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

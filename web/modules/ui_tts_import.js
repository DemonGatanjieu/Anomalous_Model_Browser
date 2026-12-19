import { t } from './interface_settings.js';
import { createViewScope } from './ui_lifecycle.js';
import { anomalousAlert } from './ui_dialog.js';
import { loadGptSovitsStatus, loadVoices } from './audio_engines.js';
import { groupKey } from './tts_import_groups.js';
import { renderDraftCard, renderTrayCard, updateRow } from './ui_tts_import_draft.js';
import { bindWindowDrop } from './ui_tts_file_drop.js';
import { createFileSources } from './ui_tts_import_sources.js';
import { createImportPlayer } from './ui_tts_import_player.js';
import { createUploadQueue } from './ui_tts_import_uploads.js';
import { createImportFlow } from './ui_tts_import_flow.js';
import { closeSpotlightTour, isSpotlightTourActive, startSpotlightTour } from './ui_spotlight_tour.js';
import {
    TOURS, markTourSeen, renderBatchHero, renderChooseScreen, renderImportFrame, renderImportToolbar, seenTours,
} from './ui_tts_import_screens.js';

/**
 * The GPT-SoVITS import window, through the Anomalous_TTS node. It first asks what
 * the user has: one character (`single`: one card, its checklist leads step by
 * step), many characters or a package (`batch`: a drop area, then files sorted
 * into one card per character, plus a card for files that match no character),
 * or files for an existing character (`add`, also opened straight from a
 * character's "Add files"). A spotlight tour explains each screen the first time.
 *
 * Files come from a drop (folders too) or the browser's file or folder dialog, and
 * are uploaded in chunks, a few files at a time, once they are in a character (see
 * ui_tts_import_sources.js). Draft/row lifecycle, grouping, inspection and commit
 * live in ui_tts_import_flow.js.
 */

let activeScope = null;
function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/**
 * Open the import window. `files`: `{ file, dir }` items (or plain Files); `target`:
 * add them to this character. `onDone(character)` runs once after imports finished.
 */
export async function openTtsImport({ files = [], target = null, onDone } = {}) {
    let status;
    let existing = [];
    try {
        [status, existing] = await Promise.all([
            loadGptSovitsStatus(),
            loadVoices().then(result => result.groups.map(group => group.character)),
        ]);
    } catch (e) {
        await anomalousAlert(t('ttsSetupFailed', { error: e.message || String(e) }));
        return;
    }
    if (!status) return;
    if (status.local === false) {
        await anomalousAlert(t('ttsSetupRemote'));
        return;
    }
    // New characters go to the storage place. The status is kept a minute (a fresh install's folder may be there by now): ask again before refusing.
    if (!target && !status.libraries.find(lib => lib.storage)?.writable) status = await loadGptSovitsStatus({ force: true }).catch(() => status) || status;
    const home = status.libraries.find(lib => lib.storage);
    if (!target && !home?.writable) return anomalousAlert(t('ttsImportNoLibrary', { path: status.storage }));

    activeScope?.dispose();
    const scope = createViewScope();
    activeScope = scope;
    // Dropped files skip the question: several files are sorted like a package.
    let mode = target ? 'add' : files.length ? 'batch' : null;
    const player = createImportPlayer();
    let refreshTimer = 0;

    /** Many uploads finish close together: repaint once for them. */
    function refreshSoon() {
        if (!refreshTimer) refreshTimer = setTimeout(() => { refreshTimer = 0; if (!scope.signal.aborted) refresh(); }, 100);
    }

    const overlay = el('div', 'anomalous-voice-modal-overlay');
    const modal = el('div', 'anomalous-voice-modal anomalous-tts-import');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    const noteLine = el('div', 'anomalous-tts-note');
    const cardsBox = el('div', 'anomalous-tts-cards');
    const content = el('div', 'anomalous-tts-content');

    const uploads = createUploadQueue({
        onProgress: updateRow,
        onDone: (row) => { updateRow(row); flow.touch(flow.ownerOf(row)); refreshSoon(); },
    });
    let sources;
    const flow = createImportFlow({
        status, existing, scope, player, uploads, onDone,
        getSources: () => sources,
        getModal: () => modal,
        getMode: () => mode,
        getNote: () => noteLine.textContent,
        setNote: (text) => { noteLine.textContent = text; },
        refresh,
        refreshSoon,
        draw,
    });
    sources = createFileSources({
        signal: scope.signal,
        add: (items, into) => flow.addItems(items, into),
        note: (text) => { noteLine.textContent = `${noteLine.textContent} ${text}`.trim(); },
    });

    const close = () => { if (!flow.isImporting()) scope.dispose(); };
    scope.onDispose(() => {
        closeSpotlightTour();
        clearTimeout(refreshTimer);
        uploads.clear();
        player.stop();
        flow.dispose();
        overlay.remove();
        if (activeScope === scope) activeScope = null;
    });

    // ---- layout: header, steps, content, footer (ui_tts_import_screens.js) ----
    const frame = renderImportFrame(target ? t('ttsImportAddTitle', { name: target }) : t('ttsImportTitle'), {
        help: () => runTour(currentTour(), true), close, submit: () => flow.importReady(),
    });
    const { summary, saveTo, submit, closeBtn } = frame;

    const choose = renderChooseScreen(existing, {
        single: () => { mode = 'single'; flow.expand(flow.newDraft({ key: '#solo', name: '' })); draw(); },
        batch: () => { mode = 'batch'; draw(); },
        character: (name) => { mode = 'add'; flow.expand(flow.newDraft({ key: groupKey(name), name, target: name })); draw(); },
    });

    const { toolbar, menuWrap, menu, found, dropHint, backBtn, nextBtn, newBtn } = renderImportToolbar({
        files: () => sources.chooseFiles(),
        folder: sources.chooseFolder,
        next: () => flow.nextBatch(),
        add: () => {
            flow.addBlankDraft();
            draw();
            cardsBox.querySelector('.anomalous-tts-card.is-open .anomalous-tts-card-name-input')?.focus();
        },
        back: () => { flow.clearDrafts(); mode = null; draw(); },
    });
    // No close on a backdrop click: a stray click would throw away the files and uploads.
    scope.listen(window, 'keydown', (e) => {
        if (e.key !== 'Escape' || isSpotlightTourActive() || document.querySelector('.anomalous-dialog-overlay')) return;
        e.stopPropagation();
        if (menu.classList.contains('is-open')) { menu.classList.remove('is-open'); return; }
        close();
    }, true);
    scope.listen(document, 'mousedown', (e) => { if (!menuWrap.contains(e.target)) menu.classList.remove('is-open'); });

    // Batch mode before any file: the drop area says what to bring.
    const hero = renderBatchHero({
        folder: sources.chooseFolder, files: () => sources.chooseFiles(), back: () => { mode = null; draw(); },
    });

    // ---- tours ----
    const currentTour = () => (mode === null ? 'choose' : cardsBox.querySelector('.anomalous-tts-card.is-open .anomalous-tts-check') && content.contains(cardsBox) ? 'card' : null);
    function runTour(id, force = false) {
        if (!id || scope.signal.aborted || isSpotlightTourActive() || (!force && seenTours().has(id))) return;
        if (startSpotlightTour(null, { steps: TOURS[id] })) markTourSeen(id);
    }

    // ---- drawing ----
    /** Status only: the cards' pills, checklists and problems, the steps and the footer. */
    function refresh() {
        let ready = 0;
        let waiting = 0;
        for (const draft of flow.drafts) {
            const view = flow.viewOf(draft);
            flow.cards.get(draft)?.refresh(view);
            if (view.tone === 'ready') ready++;
            else if (view.tone !== 'done') waiting++;
        }
        const importing = flow.isImporting();
        frame.setStep(importing || (ready && !waiting && !flow.tray.rows.length) ? 2 : mode === null ? 0 : 1);
        const open = flow.openDrafts().length;
        found.textContent = mode === 'add' && open === 1 ? t('ttsToolbarAdding', { name: flow.drafts[0].target })
            : mode === 'single' ? t('ttsToolbarSingle') : t('ttsToolbarFound', { count: open });
        const parts = [];
        if (waiting && !flow.solo()) parts.push(t('ttsFooterWaiting', { count: waiting }));
        if (flow.tray.rows.length) parts.push(t('ttsFooterTray', { count: flow.tray.rows.length }));
        if (flow.pending.length) parts.push(t('ttsFooterPending', { count: flow.pending.length }));
        summary.textContent = parts.join(' · ');
        summary.hidden = !parts.length;
        saveTo.textContent = t('ttsFooterSaveTo', { path: status.storage });
        saveTo.title = status.storage;
        submit.textContent = mode === 'add' && flow.drafts.length === 1 ? t('ttsImportAddSubmit') : ready > 1 ? t('ttsBatchSubmit', { count: ready }) : t('ttsFooterImportOne');
        submit.disabled = importing || !ready;
        closeBtn.disabled = importing;
    }

    /** Structure changed: rebuild the screen (rows keep their elements), keep the scroll. */
    function draw() {
        const open = flow.openDrafts();
        if (open.length === 1) open[0].expanded = true;
        const rowCount = flow.allRows().length;
        const batchEmpty = mode === 'batch' && !rowCount && !flow.drafts.length;
        modal.classList.toggle('is-empty', mode === null || batchEmpty);
        if (mode === null) {
            content.replaceChildren(choose);
        } else if (batchEmpty) {
            content.replaceChildren(hero);
        } else {
            const top = content.scrollTop;
            flow.cards.clear();
            cardsBox.replaceChildren();
            if (flow.tray.rows.length) cardsBox.append(renderTrayCard(flow.tray, flow.cardCtx));
            for (const draft of flow.drafts) {
                const card = renderDraftCard(draft, flow.viewOf(draft), flow.cardCtx, { solo: flow.solo() });
                flow.cards.set(draft, card);
                cardsBox.append(card.root);
            }
            const batch = mode === 'batch';
            menuWrap.hidden = !batch;
            newBtn.hidden = !batch;
            dropHint.hidden = batch;
            nextBtn.hidden = !flow.pending.length;
            nextBtn.textContent = t('ttsBatchNext', { count: flow.pending.length });
            backBtn.hidden = Boolean(target) || rowCount > 0;
            if (content.firstChild !== toolbar) content.replaceChildren(toolbar, noteLine, cardsBox);
            content.scrollTop = top;
        }
        refresh();
        setTimeout(() => runTour(currentTour()), 60); // after layout, so the spotlight finds its targets
    }

    // Files can be dropped anywhere on the window: on the question screen they are
    // sorted like a package, otherwise they go where the current mode puts them.
    const dropCover = el('div', 'anomalous-tts-drop-cover', t('ttsDropCover'));
    bindWindowDrop(modal, {
        signal: scope.signal,
        onFiles: (dropped) => {
            if (mode === null) mode = 'batch';
            sources.takeFiles(dropped);
        },
    });

    modal.append(frame.header, frame.steps, content, frame.footer, dropCover, ...sources.inputs);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    if (target) flow.newDraft({ key: groupKey(target), name: target, target });
    draw();
    if (files.length) sources.takeFiles(files.map(item => (item instanceof File ? { file: item, dir: '' } : item)));
}

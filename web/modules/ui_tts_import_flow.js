import { t } from './interface_settings.js';
import { anomalousConfirm } from './ui_dialog.js';
import {
    buildImportBody, commitImport, discardUploads, importKind, inspectImport, nameConflict, pickWeights,
} from './tts_setup_api.js';
import { clashFreeNames, draftChecklist, draftState, groupKey, leftOut, planGroups, splitBatch } from './tts_import_groups.js';
import { TRAY, showSource, syncReference, updateRow } from './ui_tts_import_draft.js';
import { readDroppedFiles } from './ui_tts_file_drop.js';

/**
 * Draft/row state, placement, grouping, batching, inspection and commit flow
 * for the GPT-SoVITS import window (ui_tts_import.js). Every file is one row
 * object owned by exactly one draft's `rows` (or the unassigned `tray`).
 */

export function createImportFlow({
    status, existing, scope, player, uploads, onDone,
    getSources, getModal, getMode, getNote, setNote, refresh, refreshSoon, draw,
}) {
    const drafts = [];
    const tray = { id: TRAY, rows: [] };
    const cards = new Map(); // draft -> { refresh } of its drawn card
    const pending = []; // groups of characters waiting for the next batch (tts_import_groups.js planGroups)
    let nextDraft = 0;
    let nextRow = 0;
    let importing = false;

    const allRows = () => [...drafts.flatMap(draft => draft.rows), ...tray.rows];
    const placeOf = id => (id === TRAY ? tray : drafts.find(draft => draft.id === id));
    const ownerOf = row => [...drafts, tray].find(place => place.rows.includes(row));
    const openDrafts = () => drafts.filter(draft => !draft.done);
    const solo = () => getMode() !== 'batch' && drafts.length === 1;
    const isImporting = () => importing;

    function newDraft({ key, name, target: into = null }) {
        const draft = {
            id: `d${nextDraft++}`, key, name, target: into, nameEdited: false, rows: [], referenceKey: null,
            referenceChosen: Boolean(into), // adding files never replaces the main voice unless asked
            language: '', detectedLanguage: null, problems: [], inspectTimer: null, inspectToken: 0,
            expanded: false, importing: false, done: false, failed: '',
        };
        drafts.push(draft);
        return draft;
    }

    function addBlankDraft() {
        const draft = newDraft({ key: `#new${nextDraft}`, name: '' });
        expand(draft);
        return draft;
    }

    function clearDrafts() {
        drafts.length = 0;
    }

    const rowView = row => ({
        kind: row.kind, name: row.name, emotion: row.emotion, error: row.error, uploaded: Boolean(row.spec), queued: row.queued,
        progress: row.progress, existing: row.info?.existing ?? null, supported: row.info?.supported, version: row.info?.version,
        seconds: row.info?.seconds,
    });

    /** Keys of the draft's rows the import leaves out (clips outside 3–10 s and their line files). */
    const skippedKeys = (rows) => {
        const out = leftOut(rows.map(rowView));
        return new Set(rows.filter((_, i) => out.has(i)).map(row => row.key));
    };

    function viewOf(draft) {
        const name = draft.name.trim();
        const conflict = draft.target ? null : nameConflict(name, existing);
        const duplicate = !draft.target && Boolean(name) && openDrafts().some(other => other !== draft && !other.target
            && other.name.trim().toLowerCase() === name.toLowerCase());
        const rows = draft.rows.map(rowView);
        const main = draft.rows.find(row => row.key === draft.referenceKey)?.name || null;
        const state = draftState({
            target: draft.target, name, rows, main, conflict, duplicate,
            done: draft.done, failed: draft.failed, importing: draft.importing,
        });
        const checklist = draftChecklist({ target: draft.target, name, rows, main, conflict, duplicate });
        return { ...state, conflict, problems: draft.problems, checklist, skipped: skippedKeys(draft.rows) };
    }

    /** One card open at a time; a lone character is always open. */
    function expand(draft) {
        for (const other of drafts) other.expanded = other === draft;
    }

    /** Something about a draft changed: forget an earlier failure and look at its files again. */
    function touch(draft) {
        if (!draft || draft === tray) return;
        draft.failed = '';
        clearTimeout(draft.inspectTimer);
        draft.inspectTimer = setTimeout(() => inspect(draft), 250);
    }

    function forgetRow(row) {
        player.forget(row);
        row.controller.abort();
        if (row.uploadId) discardUploads([row.uploadId]);
        if (row.url) URL.revokeObjectURL(row.url);
        row.els?.root.remove();
    }

    function removeRow(row, { redraw = true } = {}) {
        const place = ownerOf(row);
        forgetRow(row);
        place.rows.splice(place.rows.indexOf(row), 1);
        if (place.referenceKey === row.key) place.referenceKey = null;
        touch(place);
        if (redraw) draw();
    }

    /** What the node gets for a row: its upload or path, and its name when it was renamed. */
    const specOf = row => (row.name !== row.original ? { ...row.spec, name: row.name } : row.spec);

    /**
     * GPT and SoVITS hold one file per draft: a newer one replaces the old. The same file
     * twice is skipped; another file of the same name is renamed (tts_import_groups.js
     * clashFreeNames). In the tray a file keeps its own name and is not uploaded yet.
     */
    function placeRow(place, row) {
        if (place !== tray && (row.kind === 'gpt' || row.kind === 'sovits')) {
            const old = place.rows.find(other => other.kind === row.kind && other !== row);
            if (old) removeRow(old, { redraw: false });
        } else if (place.rows.some(other => other !== row && other.kind === row.kind && other.dir === row.dir
            && other.original.toLowerCase() === row.original.toLowerCase())) {
            return false;
        }
        row.name = place === tray ? row.original
            : clashFreeNames([{ name: row.original, dir: row.dir, kind: row.kind }], place.rows.filter(other => other !== row))[0];
        place.rows.push(row);
        updateRow(row);
        if (place !== tray && row.file && !row.queued) {
            row.queued = true;
            uploads.add(row);
        }
        return true;
    }

    function moveRow(row, id) {
        const from = ownerOf(row);
        const to = placeOf(id);
        if (!to || to === from) return;
        from.rows.splice(from.rows.indexOf(row), 1);
        if (from.referenceKey === row.key) from.referenceKey = null;
        if (!placeRow(to, row)) forgetRow(row);
        touch(from);
        touch(to);
        if (to !== tray && !to.expanded && from === tray && !tray.rows.length) expand(to);
        draw();
    }

    /** A whole folder of unassigned files at once. */
    function moveRows(rows, id) {
        const to = placeOf(id);
        if (!to || to === tray) return;
        for (const row of rows) {
            tray.rows.splice(tray.rows.indexOf(row), 1);
            if (!placeRow(to, row)) forgetRow(row);
        }
        touch(to);
        if (!openDrafts().some(draft => draft.expanded)) expand(to);
        draw();
    }

    /** Put `groups` (planGroups) into their characters: rows, uploads, and what to tell the user. */
    function fill(groups, bad = []) {
        const keptBest = [];
        const touched = new Set();
        let renamed = 0;
        for (const group of groups) {
            const owner = group.owner || (group.tray ? tray
                : openDrafts().find(draft => draft.key === group.key) || newDraft({ key: group.key, name: group.name }));
            const { skip, kept } = pickWeights(group.items);
            keptBest.push(...kept);
            group.items.forEach((item, i) => {
                if (skip.has(i)) return;
                const row = {
                    key: nextRow++, kind: item.kind, name: item.name, original: item.name, dir: item.dir || '',
                    file: item.file, size: item.file.size, spec: null,
                    queued: false, uploadId: null, progress: 0, error: '', info: null, emotion: '', text: '', textEdited: false,
                    committed: false, controller: new AbortController(),
                };
                if (!placeRow(owner, row)) { bad.push(item.name); return; }
                if (row.name !== row.original) renamed++;
                touched.add(owner);
            });
        }
        const notes = keptBest.length > 2
            ? [t('ttsImportKeptBestMany', { count: keptBest.reduce((sum, k) => sum + k.others, 0) })]
            : keptBest.map(k => t('ttsImportKeptBest', { kind: t(`ttsKind_${k.kind}`), file: k.name, count: k.others }));
        if (renamed) notes.push(t('ttsImportRenamed', { count: renamed }));
        if (bad.length) notes.push(t('ttsImportSkipped', { files: bad.join(', ') }));
        if (pending.length) notes.push(t('ttsBatchLater', { count: pending.length }));
        setNote(notes.join(' '));
        touched.forEach(touch);
        const first = [...touched].find(owner => owner !== tray);
        if (first && !openDrafts().some(draft => draft.expanded)) expand(first);
        draw();
    }

    /**
     * Add files: `items` are `{ name, dir, file }` or `{ name, dir, path, size }`. Into
     * `into` when given (or the only card outside batch mode), else sorted into drafts,
     * a batch at a time.
     */
    function addItems(items, into = null) {
        const known = items.map(item => ({ ...item, kind: importKind(item.name) }));
        const bad = known.filter(item => !item.kind).map(item => item.name);
        const usable = known.filter(item => item.kind);
        const place = into || (solo() ? drafts[0] : null);
        if (place) { fill([{ owner: place, items: usable }], bad); return; }
        const { now, later } = splitBatch(planGroups(usable, openDrafts().map(draft => ({ key: draft.key, target: draft.target }))));
        pending.push(...later);
        fill(now, bad);
    }

    /** Open the next batch of waiting characters. */
    function nextBatch() {
        const { now, later } = splitBatch(pending.splice(0));
        pending.push(...later);
        fill(now);
    }

    async function inspect(draft) {
        if (draft.done || scope.signal.aborted) return;
        const ready = draft.rows.filter(row => row.spec && !row.error);
        if (draft.rows.some(row => !row.spec && !row.error)) return; // the last upload runs this again
        const mine = ++draft.inspectToken;
        if (!ready.length) {
            draft.problems = [];
            refresh();
            return;
        }
        try {
            const result = await inspectImport(ready.map(specOf), scope.signal, draft.target);
            if (mine !== draft.inspectToken || scope.signal.aborted) return;
            const skippedBefore = skippedKeys(draft.rows).size;
            ready.forEach((row, i) => {
                row.info = result.files[i];
                if (row.info.size) row.size = row.info.size;
                updateRow(row);
                if (row.textEdited) return;
                row.text = row.info.text || '';
                if (row.els?.text) {
                    row.els.text.value = row.text;
                    showSource(row, row.info.text_source || 'none');
                }
            });
            const { suggested } = result;
            const renamed = !draft.target && !draft.nameEdited && !draft.name && Boolean(suggested.name);
            if (renamed) draft.name = suggested.name;
            if (!draft.referenceChosen) draft.referenceKey = suggested.reference !== null ? ready[suggested.reference]?.key ?? null : null;
            const languageChanged = draft.detectedLanguage !== suggested.language;
            draft.detectedLanguage = suggested.language;
            draft.problems = result.problems;
            syncReference(draft);
            const regrouped = skippedKeys(draft.rows).size !== skippedBefore && (draft.expanded || solo());
            if (renamed || regrouped || (languageChanged && (draft.expanded || solo()))) { draw(); return; }
        } catch (e) {
            if (mine !== draft.inspectToken || scope.signal.aborted) return;
            draft.problems = [e.message || String(e)];
        }
        refresh();
    }

    /** Importing ready characters one after another. */
    async function importReady() {
        const queue = drafts.filter(draft => viewOf(draft).tone === 'ready');
        if (!queue.length) return;
        importing = true;
        let last = null;
        for (const draft of queue) {
            draft.importing = true;
            refresh();
            const skipped = skippedKeys(draft.rows);
            const ready = draft.rows.filter(row => row.spec && !row.error && !skipped.has(row.key));
            const index = ready.findIndex(row => row.key === draft.referenceKey);
            const body = buildImportBody({
                target: draft.target, library: status.storage, character: draft.name.trim(), language: draft.language,
                referenceIndex: index >= 0 ? index : null,
                rows: ready.map(row => ({ spec: specOf(row), kind: row.kind, emotion: row.emotion, text: row.text })),
            });
            try {
                last = await commitImport(body);
                draft.done = true;
                draft.expanded = false;
                draft.name = last.name;
                for (const row of draft.rows) row.committed = true;
                existing.push(last.name);
            } catch (e) {
                draft.failed = e.message || String(e);
            }
            draft.importing = false;
        }
        importing = false;
        if (scope.signal.aborted) return;
        if (last) onDone?.(last);
        if (!openDrafts().length && pending.length) {
            // This batch is in: its cards make way and the next batch opens by itself.
            const imported = drafts.splice(0);
            for (const draft of imported) {
                cards.delete(draft);
                for (const row of draft.rows) { // committed: the node already moved the uploads
                    player.forget(row);
                    if (row.url) URL.revokeObjectURL(row.url);
                }
            }
            nextBatch();
            setNote(`${t('ttsBatchImported', { count: imported.length })} ${getNote()}`);
            return;
        }
        if (!openDrafts().length && !tray.rows.length) {
            scope.dispose();
            return;
        }
        const failed = drafts.find(draft => draft.failed);
        if (failed) expand(failed);
        draw();
    }

    function dispose() {
        for (const draft of drafts) clearTimeout(draft.inspectTimer);
        pending.length = 0;
        const rows = allRows();
        for (const row of rows) {
            row.controller.abort();
            if (row.url) URL.revokeObjectURL(row.url);
        }
        discardUploads(rows.filter(row => !row.committed).map(row => row.uploadId).filter(Boolean));
    }

    const cardCtx = {
        status,
        signal: scope.signal,
        // Where a row can be moved: the open cards, and the tray when it holds files.
        places: () => [
            ...openDrafts().map(draft => ({ id: draft.id, label: draft.target || draft.name.trim() || t('ttsBatchUnnamed') })),
            ...(tray.rows.length ? [{ id: TRAY, label: t('ttsBatchTray') }] : []),
        ],
        play: row => player.toggle(row),
        pick: (draft, kinds) => getSources().chooseFiles(kinds, draft),
        onToggle: (draft) => {
            if (draft.done) return;
            if (draft.expanded && openDrafts().length > 1) draft.expanded = false;
            else expand(draft);
            draw();
        },
        onName: (draft, value) => {
            draft.name = value;
            draft.nameEdited = true;
            draft.key = groupKey(value) || draft.key;
            draft.failed = '';
            refreshSoon();
        },
        onSwitchToAdd: (draft) => {
            const conflict = nameConflict(draft.name, existing);
            if (conflict?.kind !== 'exact') return;
            draft.target = conflict.name;
            draft.name = conflict.name;
            draft.key = groupKey(conflict.name);
            draft.referenceKey = null; // do not replace its main voice unless the user picks one again
            draft.referenceChosen = true;
            touch(draft);
            draw();
        },
        onReference: (row) => {
            const draft = ownerOf(row);
            draft.referenceKey = draft.referenceKey === row.key ? null : row.key;
            draft.referenceChosen = true;
            syncReference(draft);
            refresh();
        },
        onEdited: (row) => {
            const draft = ownerOf(row);
            if (draft === tray) return;
            draft.failed = '';
            refresh();
        },
        onLanguage: (draft, value) => { draft.language = value; draw(); },
        onMoveRow: moveRow,
        onMoveRows: moveRows,
        onShowAll: (draft) => { draft.showAll = true; draw(); },
        onRemoveRow: (row) => removeRow(row),
        onRemoveDraft: async (draft) => {
            if (draft.rows.length && !await anomalousConfirm(t('ttsCardRemoveConfirm', { name: draft.target || draft.name.trim() || t('ttsBatchUnnamed'), count: draft.rows.length }))) return;
            if (scope.signal.aborted) return;
            clearTimeout(draft.inspectTimer);
            draft.rows.forEach(forgetRow);
            drafts.splice(drafts.indexOf(draft), 1);
            cards.delete(draft);
            draw();
        },
        onDropFiles: (draft, dataTransfer) => {
            getModal().classList.remove('is-dragover');
            readDroppedFiles(dataTransfer).then(dropped => { if (!scope.signal.aborted) getSources().takeFiles(dropped, draft); });
        },
    };

    return {
        drafts, tray, cards, pending, cardCtx,
        allRows, openDrafts, ownerOf, solo, isImporting,
        newDraft, addBlankDraft, clearDrafts, viewOf, expand, touch,
        addItems, nextBatch, importReady, dispose,
    };
}

/**
 * The job sheet's editor, in its sidebar (ui_job_sheet.js), kept short. One line says how the frames' words go
 * (after the canvas box's words, instead of them, or the canvas as it is: job_sheet_frames.js) and into which
 * box (job_sheet_targets.js); the canvas's words are one folded line, open to say what the way does, the whole
 * words and the first frame as it will be written. Then the frames (ui_job_sheet_frame_cards.js: one at a time
 * under a strip of tabs at the top, first then, or a list; linked to Prompt Studio one at a time); the run settings folded to one line that says them (runs of each frame, the rest
 * between pictures, the same seeds, a negative every frame shares); at the foot how many pictures and Start.
 * The canvas is read again whenever the sidebar comes back under the pointer or the keys. Saved prompts come in
 * through the AI prompt box's window (ui_ai_prompt_fetch.js), less the tags the canvas's joined words have
 * (takeWords). Start checks the language (prompt_language.js) and hands the rows to job_sheet_run.js. What is
 * typed is kept in localStorage for this viewer; a draft from before (one text box) becomes frames that replace
 * the canvas's words, as they did.
 */

import { app } from '../../../scripts/app.js';
import { MAX_COUNT, MAX_PAUSE, MAX_ROWS, MAX_TOTAL, bounded, promptsOf, totalOf } from './job_sheet_plan.js';
import { MODES, hasSlot, previewOf, sheetRowsOf, takeWords } from './job_sheet_frames.js';
import { sheetTargets } from './job_sheet_targets.js';
import { startSheet } from './job_sheet_run.js';
import { firstTime, languageProblem } from './prompt_language.js';
import { FRAME_VIEWS, createFrameCards } from './ui_job_sheet_frame_cards.js';
import { translate as t } from './locales.js';

const DRAFT_KEY = 'anomalous_job_sheet_draft';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, run, title = '') {
    const node = el('button', className, label);
    node.type = 'button';
    if (title) node.title = title;
    node.onclick = run;
    return node;
}

/** The draft: {frames: [{text, count?, negative?}], view ('tabs': one at a time, 'list'), at (the frame shown), mode, target, shared, count, pause, same, paste, blocks}. */
function readDraft() {
    let kept = {};
    try {
        kept = JSON.parse(globalThis.localStorage?.getItem(DRAFT_KEY) || '{}') || {};
    } catch { /* a fresh draft */ }
    const base = { frames: [{ text: '' }], view: 'tabs', at: 0, mode: 'append', target: '', shared: '', count: 1, pause: 0, same: false, paste: '', blocks: false };
    if (Array.isArray(kept.frames)) {
        return { ...base, ...kept, mode: MODES.includes(kept.mode) ? kept.mode : 'append', view: FRAME_VIEWS.includes(kept.view) ? kept.view : 'tabs' };
    }
    const old = promptsOf(kept.text || '', kept.blocks); // one text box, before frames: they replaced the canvas's words
    return { ...base, count: kept.count || 1, pause: kept.pause || 0, same: Boolean(kept.same), blocks: Boolean(kept.blocks),
        mode: old.length ? 'replace' : 'append', frames: old.length ? old.map(text => ({ text })) : base.frames };
}

function keepDraft(draft) {
    try {
        globalThis.localStorage?.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch { /* kept for this page only */ }
}

/** Frames of an ended sheet back in the editor, to change and run again (its rows' own words). */
export function draftFromSheet(sheet) {
    const draft = readDraft();
    const frames = sheet.rows.filter(row => row.label || row.prompt).map(row => ({ text: row.label || row.prompt, count: row.count }));
    keepDraft({ ...draft, frames: frames.length ? frames : draft.frames, pause: sheet.pause, same: sheet.same_seeds,
        mode: frames.length ? draft.mode : 'asis' });
}

const roleWord = role => t(`jobSheetRole_${role || 'text'}`);

/** A select under its small label. */
function labelled(words, control) {
    const label = el('label', 'anomalous-js-pick');
    label.append(el('span', 'anomalous-js-label', words), control);
    return label;
}

/** The editor: {node, dispose()}. `onStarted()` once the sheet runs; `openStudio()` opens AMB's Prompts page. */
export function createEditor({ onStarted, openStudio }) {
    const draft = readDraft();
    const root = el('div', 'anomalous-js-editor');
    const scroll = el('div', 'anomalous-js-editor-scroll');
    let canvas = sheetTargets(app.rootGraph || app.graph);
    let checking = false;
    let problems = [];
    const save = () => keepDraft(draft);
    const target = () => canvas.boxes.find(box => box.key === draft.target) || null;
    const plan = () => ({ mode: draft.mode, count: bounded(draft.count, 1, MAX_COUNT, 1), target: target(),
        positives: canvas.positives, negatives: canvas.negatives, shared: draft.shared });

    // --- how the words go: one line; the canvas's words folded ------------------------------------------
    const modeSelect = el('select', 'anomalous-js-select');
    modeSelect.append(...MODES.map(mode => new Option(t(`jobSheetMode_${mode}`), mode)));
    modeSelect.onchange = () => {
        draft.mode = modeSelect.value;
        save();
        drawAll();
    };
    const targetSelect = el('select', 'anomalous-js-select anomalous-js-target');
    targetSelect.onchange = () => {
        draft.target = targetSelect.value;
        save();
        drawWhere();
    };
    const targetPick = labelled(t('jobSheetWriteInto'), targetSelect);
    const whereRow = el('div', 'anomalous-js-where-row');
    whereRow.append(labelled(t('jobSheetHow'), modeSelect), targetPick);
    const base = el('details', 'anomalous-js-base');
    const baseLine = el('summary', 'anomalous-js-base-line');
    const baseBody = el('div', 'anomalous-js-base-body');
    base.append(baseLine, baseBody);
    const plain = el('p', 'anomalous-js-hint');
    const where = el('section', 'anomalous-js-where');
    where.append(whereRow, base, plain);

    function drawWhere() {
        modeSelect.value = draft.mode;
        modeSelect.title = t(`jobSheetModeHint_${draft.mode}`);
        targetSelect.replaceChildren(new Option(canvas.positives.length > 1
            ? t('jobSheetTargetAuto', { count: canvas.positives.length }) : t('jobSheetTargetAutoOne'), ''),
        ...canvas.boxes.map(box => new Option(t('jobSheetTargetBox', { id: box.node, title: box.title, name: box.name, role: roleWord(box.role) }), box.key)));
        if (!target()) draft.target = '';
        targetSelect.value = draft.target;
        const asIs = draft.mode === 'asis' || !canvas.boxes.length;
        targetPick.hidden = asIs;
        base.hidden = asIs;
        plain.hidden = !asIs;
        plain.textContent = canvas.boxes.length ? t('jobSheetModeHint_asis') : t('jobSheetNoBox');
        if (asIs) return;
        const box = target() || canvas.positives[0];
        const words = String(box?.text || '').trim();
        baseLine.replaceChildren(el('span', 'anomalous-js-label', t('jobSheetCanvasNow')),
            el('span', 'anomalous-js-base-text', words || t('jobSheetCanvasEmpty')));
        const parts = [el('p', 'anomalous-js-hint', t(`jobSheetModeHint_${draft.mode}`))];
        if (words) parts.push(el('p', 'anomalous-js-base-whole', words));
        if (draft.mode === 'append' && hasSlot(words)) parts.push(el('p', 'anomalous-js-slot', t('jobSheetSlotFound')));
        const shown = previewOf(draft.frames, plan());
        if (shown) {
            parts.push(el('p', 'anomalous-js-label', t('jobSheetPreview')), el('p', 'anomalous-js-preview-text', shown.positive));
            if (shown.negative) parts.push(el('p', 'anomalous-js-preview-text is-negative', `${t('jobSheetPreviewNegative')}${shown.negative}`));
        }
        baseBody.replaceChildren(...parts);
    }

    const signature = () => canvas.boxes.map(box => `${box.key}\u0001${box.text}`).join('\u0002');
    /** The canvas read again (it may have changed while the sidebar was left), drawn again when its words did. */
    function reread() {
        const was = signature();
        canvas = sheetTargets(app.rootGraph || app.graph);
        if (signature() === was) return;
        drawWhere();
        drawSum();
    }
    root.addEventListener('pointerenter', reread);
    root.addEventListener('focusin', reread);

    // --- the frames ---------------------------------------------------------------------------------------
    /** A saved prompt into `frame`, less the tags the canvas's words it joins (or the frame) have: how many were left out. */
    function takeInto(frame, entry) {
        const box = draft.mode === 'append' ? target() || canvas.positives[0] : null;
        const positive = takeWords(frame.text, entry.positive, box ? [box.text] : []);
        const negative = takeWords(frame.negative, entry.negative, [draft.mode === 'append' ? canvas.negatives[0]?.text : '', draft.shared]);
        frame.text = positive.text;
        frame.negative = negative.text || undefined;
        return positive.skipped + negative.skipped;
    }
    async function pickFor(from, use, useLabel) {
        const { pickSavedPrompt } = await import('./ui_ai_prompt_fetch.js');
        reread();
        pickSavedPrompt(use, from, { useLabel });
    }
    const frames = createFrameCards({ draft, save, takeInto, pickFor, openStudio, changed: () => { drawWhere(); drawSum(); } });

    // --- the run settings, folded to one line --------------------------------------------------------------
    const settings = el('details', 'anomalous-js-settings');
    const settingsLine = el('summary', 'anomalous-js-settings-line');
    const field = (key, words, low, high) => {
        const label = el('label', 'anomalous-js-field');
        const input = el('input');
        Object.assign(input, { type: 'number', min: low, max: high, step: 1, value: String(draft[key]) });
        input.oninput = () => {
            draft[key] = bounded(input.value, low, high, low);
            save();
            if (key === 'count') frames.draw();
            drawSettings();
            drawSum();
        };
        label.append(el('span', '', words), input);
        return label;
    };
    const same = el('label', 'anomalous-js-check');
    const sameBox = el('input');
    sameBox.type = 'checkbox';
    sameBox.checked = draft.same;
    sameBox.onchange = () => { draft.same = sameBox.checked; save(); drawSettings(); };
    same.append(sameBox, el('span', '', t('jobSheetSameSeeds')));
    const shared = el('input', 'anomalous-js-shared');
    shared.type = 'text';
    shared.placeholder = t('jobSheetSharedNegative');
    shared.value = draft.shared;
    shared.oninput = () => { draft.shared = shared.value; save(); drawSettings(); drawWhere(); };
    const settingsBody = el('div', 'anomalous-js-settings-body');
    settingsBody.append(field('count', t('jobSheetCountLabel'), 1, MAX_COUNT), field('pause', t('jobSheetPauseLabel'), 0, MAX_PAUSE),
        same, shared, el('p', 'anomalous-js-hint', t('jobSheetFoot')));
    settings.append(settingsLine, settingsBody);
    function drawSettings() {
        const pause = bounded(draft.pause, 0, MAX_PAUSE, 0);
        const parts = [t('jobSheetSetCount', { count: bounded(draft.count, 1, MAX_COUNT, 1) }),
            pause ? t('jobSheetSetPause', { seconds: pause }) : t('jobSheetSetNoPause')];
        if (draft.same) parts.push(t('jobSheetSetSame'));
        if (draft.shared.trim()) parts.push(t('jobSheetSetShared'));
        settingsLine.replaceChildren(el('span', 'anomalous-js-label', t('jobSheetSettings')), el('span', 'anomalous-js-settings-sum', parts.join(' · ')));
    }

    // --- the sum and Start ---------------------------------------------------------------------------------
    const foot = el('div', 'anomalous-js-foot');
    const sum = el('div', 'anomalous-job-sheet-sum');
    const said = el('div', 'anomalous-job-sheet-problems');
    const start = button('anomalous-job-sheet-start', t('jobSheetStart'), () => void begin());
    foot.append(sum, start);
    function drawSum() {
        let over = '';
        let rows = [];
        try {
            rows = sheetRowsOf(draft.frames, plan()).rows;
        } catch {
            over = t('jobSheetNoBox');
        }
        const total = totalOf(rows);
        const framed = rows.some(row => row.label);
        sum.textContent = framed ? t('jobSheetSumFrames', { rows: rows.length, total })
            : draft.mode === 'asis' || !canvas.boxes.length ? t('jobSheetSumPlain', { count: total }) : t('jobSheetSumEmpty', { count: total });
        over ||= rows.length > MAX_ROWS ? t('jobSheetTooManyRows', { most: MAX_ROWS }) : total > MAX_TOTAL ? t('jobSheetTooMany', { most: MAX_TOTAL, total }) : '';
        sum.classList.toggle('is-bad', Boolean(over));
        if (over) sum.textContent += ` · ${over}`;
        start.disabled = checking || Boolean(over);
        start.textContent = checking ? t('jobSheetChecking') : t('jobSheetStart');
        said.textContent = problems.map(line => (line === 'no seed' ? t('jobSheetNoSeed') : line.replace(/^(\d+): /, (_, row) => t('jobSheetProblem', { row })))).join('\n');
        said.hidden = !problems.length;
    }
    async function begin() {
        checking = true;
        problems = [];
        drawSum();
        try {
            const graph = app.rootGraph || app.graph;
            canvas = sheetTargets(graph);
            const { rows, texts } = sheetRowsOf(draft.frames, plan());
            const odd = texts.length ? firstTime(await languageProblem(graph, texts), texts, 'user') : null; // said once: Start again runs it
            if (odd) {
                problems = [t('jobSheetLanguage', { model: odd.model, family: odd.family })];
                return;
            }
            await startSheet({ rows, pause: bounded(draft.pause, 0, MAX_PAUSE, 0), same_seeds: draft.same,
                title: app.extensionManager?.workflow?.activeWorkflow?.filename || '' }, graph.serialize());
            onStarted();
        } catch (error) {
            problems = (error.problems || [t('jobSheetFailedStart', { why: String(error.message || error).slice(0, 300) })]).slice(0, 6);
        } finally {
            checking = false;
            if (root.isConnected) drawSum();
        }
    }

    function drawAll() {
        drawWhere();
        frames.draw();
        drawSettings();
        drawSum();
    }
    scroll.append(where, frames.node, settings);
    root.append(frames.strip, scroll, said, foot);
    drawAll();
    return { node: root, dispose: () => frames.dispose() };
}

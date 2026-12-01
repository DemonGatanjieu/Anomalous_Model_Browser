/**
 * The job sheet's editor, in its wide panel (ui_job_sheet.js): where the frames' words go and how
 * (job_sheet_frames.js: after the canvas's words, instead of them, or the canvas as it is; into the positive
 * boxes or one box picked from the canvas, job_sheet_targets.js), what that box holds now and the first frame as
 * it will be written (read again whenever the panel comes back under the pointer or the keys); the frames as cards
 * (#1, #2…: words, its own runs, its own negative, up / down / remove), pasted all at once (a line or a block
 * each) or taken from saved prompts (the AI prompt box's window, ui_ai_prompt_fetch.js: into one frame, or a new
 * frame for each pick; tags the canvas's joined words or the frame have already are left out, takeWords); the runs
 * of each, the rest between pictures, the same seeds and a negative every frame shares. Start checks the language
 * (prompt_language.js) and hands the rows to job_sheet_run.js. What is typed is kept in localStorage for this
 * viewer; a draft from before (one text box) becomes frames that replace the canvas's words, as they did.
 */

import { app } from '../../../scripts/app.js';
import { MAX_COUNT, MAX_PAUSE, MAX_ROWS, MAX_TOTAL, bounded, promptsOf, totalOf } from './job_sheet_plan.js';
import { MODES, hasSlot, previewOf, sheetRowsOf, takeWords } from './job_sheet_frames.js';
import { sheetTargets } from './job_sheet_targets.js';
import { startSheet } from './job_sheet_run.js';
import { firstTime, languageProblem } from './prompt_language.js';
import { translate as t } from './locales.js';

const DRAFT_KEY = 'anomalous_job_sheet_draft';
const SHOWN_BASE = 220;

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

/** The draft: {frames: [{text, count?, negative?}], mode, target, shared, count, pause, same, paste, blocks}. */
function readDraft() {
    let kept = {};
    try {
        kept = JSON.parse(globalThis.localStorage?.getItem(DRAFT_KEY) || '{}') || {};
    } catch { /* a fresh draft */ }
    const base = { frames: [{ text: '' }], mode: 'append', target: '', shared: '', count: 1, pause: 0, same: false, paste: '', blocks: false };
    if (Array.isArray(kept.frames)) return { ...base, ...kept, mode: MODES.includes(kept.mode) ? kept.mode : 'append' };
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
const short = text => (text.length > SHOWN_BASE ? `${text.slice(0, SHOWN_BASE)}…` : text);

/** The editor: {node, close()}. `onStarted()` once the sheet runs; `onClose()` for its ×. */
export function createEditor({ onStarted }) {
    const draft = readDraft();
    const root = el('div', 'anomalous-js-editor');
    let canvas = sheetTargets(app.rootGraph || app.graph);
    let checking = false;
    let problems = [];
    const save = () => keepDraft(draft);
    const target = () => canvas.boxes.find(box => box.key === draft.target) || null;
    const plan = () => ({ mode: draft.mode, count: bounded(draft.count, 1, MAX_COUNT, 1), target: target(),
        positives: canvas.positives, negatives: canvas.negatives, shared: draft.shared });

    // --- where the words go --------------------------------------------------------------------
    const where = el('section', 'anomalous-js-section');
    const select = el('select', 'anomalous-js-target');
    const modes = el('div', 'anomalous-js-modes');
    modes.setAttribute('role', 'radiogroup');
    const hint = el('p', 'anomalous-js-hint');
    const base = el('p', 'anomalous-js-base');
    const preview = el('details', 'anomalous-js-preview');
    function drawWhere() {
        select.replaceChildren();
        const auto = el('option', '', canvas.positives.length > 1 ? t('jobSheetTargetAuto', { count: canvas.positives.length }) : t('jobSheetTargetAutoOne'));
        auto.value = '';
        select.append(auto);
        for (const box of canvas.boxes) {
            const option = el('option', '', t('jobSheetTargetBox', { id: box.node, title: box.title, name: box.name, role: roleWord(box.role) }));
            option.value = box.key;
            select.append(option);
        }
        if (!target()) draft.target = '';
        select.value = draft.target;
        select.disabled = draft.mode === 'asis';
        modes.replaceChildren(...MODES.map((mode) => {
            const node = button(`anomalous-js-mode${draft.mode === mode ? ' is-on' : ''}`, t(`jobSheetMode_${mode}`), () => {
                draft.mode = mode;
                save();
                drawAll();
            });
            node.setAttribute('role', 'radio');
            node.setAttribute('aria-checked', String(draft.mode === mode));
            return node;
        }));
        hint.textContent = t(`jobSheetModeHint_${draft.mode}`);
        const box = target() || canvas.positives[0];
        base.replaceChildren();
        if (!canvas.boxes.length) base.textContent = t('jobSheetNoBox');
        else if (draft.mode !== 'asis' && box) {
            base.append(el('span', 'anomalous-js-base-label', t('jobSheetCanvasNow')), el('span', 'anomalous-js-base-text', short(box.text.trim()) || t('jobSheetCanvasEmpty')));
            if (draft.mode === 'append' && hasSlot(box.text)) base.append(el('span', 'anomalous-js-slot', t('jobSheetSlotFound')));
        }
        drawPreview();
    }
    function drawPreview() {
        const shown = draft.mode === 'asis' ? null : previewOf(draft.frames, plan());
        preview.hidden = !shown;
        if (!shown) return;
        const open = preview.open;
        preview.replaceChildren(el('summary', '', `${t('jobSheetPreview')}${t('wordColon')}${short(shown.positive)}`));
        preview.append(el('div', 'anomalous-js-preview-text', shown.positive));
        if (shown.negative) preview.append(el('div', 'anomalous-js-preview-text is-negative', `${t('jobSheetPreviewNegative')}${shown.negative}`));
        preview.open = open;
    }
    select.onchange = () => {
        draft.target = select.value;
        save();
        drawWhere();
    };
    const pick = el('label', 'anomalous-js-row');
    pick.append(el('span', 'anomalous-js-label', t('jobSheetWriteInto')), select);
    const signature = () => canvas.boxes.map(box => `${box.key}\u0001${box.text}`).join('\u0002');
    /** The canvas read again (it may have changed while the panel was left), drawn again when its words did. */
    function reread() {
        const was = signature();
        canvas = sheetTargets(app.rootGraph || app.graph);
        if (signature() === was) return;
        drawWhere();
        drawSum();
    }
    root.addEventListener('pointerenter', reread);
    root.addEventListener('focusin', reread);
    where.append(el('h3', 'anomalous-js-heading', t('jobSheetWhereTitle')), modes, hint, pick, base, preview);

    // --- the frames ------------------------------------------------------------------------------
    const framesBox = el('section', 'anomalous-js-section');
    const framesHead = el('div', 'anomalous-js-frames-head');
    const list = el('ol', 'anomalous-js-frames');
    const paste = el('div', 'anomalous-js-paste');
    paste.hidden = !draft.paste;
    const pasteText = el('textarea', 'anomalous-js-paste-text');
    pasteText.placeholder = t('jobSheetPlaceholder');
    pasteText.rows = 5;
    pasteText.value = draft.paste;
    pasteText.oninput = () => { draft.paste = pasteText.value; save(); };
    const blocks = el('label', 'anomalous-js-check');
    const blocksBox = el('input');
    blocksBox.type = 'checkbox';
    blocksBox.checked = draft.blocks;
    blocksBox.onchange = () => { draft.blocks = blocksBox.checked; save(); };
    blocks.append(blocksBox, el('span', '', t('jobSheetBlocks')));
    const pasteIn = (replace) => {
        const texts = promptsOf(pasteText.value, draft.blocks);
        if (!texts.length) return;
        const made = texts.map(text => ({ text }));
        const kept = draft.frames.filter(frame => String(frame.text || '').trim());
        draft.frames = (replace ? made : [...kept, ...made]).slice(0, MAX_ROWS);
        draft.paste = '';
        pasteText.value = '';
        paste.hidden = true;
        save();
        drawAll();
    };
    const pasteActions = el('div', 'anomalous-js-row');
    pasteActions.append(button('anomalous-js-button', t('jobSheetPasteReplace'), () => pasteIn(true)),
        button('anomalous-js-button', t('jobSheetPasteAppend'), () => pasteIn(false)));
    paste.append(pasteText, blocks, pasteActions);
    const addFrame = () => {
        if (draft.frames.length >= MAX_ROWS) return;
        draft.frames.push({ text: '' });
        save();
        drawAll();
        list.querySelector('.anomalous-js-frame:last-child textarea')?.focus();
    };

    // --- saved prompts into frames ------------------------------------------------------------------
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
    const takeFrames = button('anomalous-js-button', t('jobSheetTakeFrames'), () => void pickFor(takeFrames, (entry) => {
        const last = draft.frames.at(-1);
        const frame = last && !String(last.text || '').trim() ? last : { text: '' };
        if (frame !== last && draft.frames.length >= MAX_ROWS) return t('jobSheetTooManyRows', { most: MAX_ROWS });
        const skipped = takeInto(frame, entry);
        if (frame !== last) draft.frames.push(frame);
        save();
        drawAll();
        const number = draft.frames.indexOf(frame) + 1;
        return skipped ? t('jobSheetTookFrameSkipped', { number, count: skipped }) : t('jobSheetTookFrame', { number });
    }, t('jobSheetTakeAsFrame')));

    function frameCard(frame, at) {
        const item = el('li', 'anomalous-js-frame');
        const text = el('textarea', 'anomalous-js-frame-text');
        text.rows = 2;
        text.placeholder = t('jobSheetFramePlaceholder');
        text.value = frame.text || '';
        text.oninput = () => {
            frame.text = text.value;
            save();
            drawPreview();
            drawSum();
        };
        const runs = el('input', 'anomalous-js-frame-runs');
        Object.assign(runs, { type: 'number', min: 1, max: MAX_COUNT, step: 1, placeholder: String(bounded(draft.count, 1, MAX_COUNT, 1)) });
        runs.value = frame.count ? String(frame.count) : '';
        runs.title = t('jobSheetFrameRuns');
        runs.setAttribute('aria-label', runs.title);
        runs.oninput = () => {
            frame.count = runs.value ? bounded(runs.value, 1, MAX_COUNT, 1) : undefined;
            save();
            drawSum();
        };
        const negative = el('input', 'anomalous-js-frame-negative');
        negative.type = 'text';
        negative.placeholder = t('jobSheetFrameNegativePlaceholder');
        negative.value = frame.negative || '';
        negative.hidden = !frame.negative;
        negative.oninput = () => { frame.negative = negative.value; save(); drawPreview(); };
        const note = el('p', 'anomalous-js-frame-note');
        note.hidden = true;
        const take = button('anomalous-js-chip', t('jobSheetTakeSaved'), () => void pickFor(take, (entry) => {
            const skipped = takeInto(frame, entry);
            text.value = frame.text;
            negative.value = frame.negative || '';
            negative.hidden = !frame.negative;
            note.textContent = t('jobSheetSkipped', { count: skipped });
            note.hidden = !skipped;
            save();
            drawPreview();
            drawSum();
        }, t('jobSheetTakeInto', { number: at + 1 })));
        const move = (step) => {
            const to = at + step;
            if (to < 0 || to >= draft.frames.length) return;
            [draft.frames[at], draft.frames[to]] = [draft.frames[to], draft.frames[at]];
            save();
            drawAll();
        };
        const tools = el('div', 'anomalous-js-frame-tools');
        const runsLabel = el('label', 'anomalous-js-frame-runs-label');
        runsLabel.append(el('span', '', t('jobSheetFrameRuns')), runs);
        tools.append(runsLabel, take,
            button('anomalous-js-chip', t('jobSheetFrameNegative'), () => { negative.hidden = false; negative.focus(); }),
            button('anomalous-js-icon', '↑', () => move(-1), t('jobSheetFrameUp')),
            button('anomalous-js-icon', '↓', () => move(1), t('jobSheetFrameDown')),
            button('anomalous-js-icon is-danger', '×', () => {
                draft.frames.splice(at, 1);
                if (!draft.frames.length) draft.frames.push({ text: '' });
                save();
                drawAll();
            }, t('jobSheetFrameRemove')));
        const body = el('div', 'anomalous-js-frame-body');
        body.append(text, note, negative, tools);
        item.append(el('span', 'anomalous-js-frame-number', `#${at + 1}`), body);
        return item;
    }
    const framesTitle = el('h3', 'anomalous-js-heading');
    framesHead.append(framesTitle, button('anomalous-js-button', t('jobSheetAddFrame'), addFrame), takeFrames,
        button('anomalous-js-button', t('jobSheetPasteToggle'), () => { paste.hidden = !paste.hidden; if (!paste.hidden) pasteText.focus(); }));
    function drawFrames() {
        framesBox.hidden = draft.mode === 'asis';
        const filled = draft.frames.filter(frame => String(frame.text || '').trim()).length;
        framesTitle.textContent = t('jobSheetFramesTitle', { count: filled });
        list.replaceChildren(...draft.frames.map(frameCard));
    }
    framesBox.append(framesHead, paste, list);

    // --- knobs, sum, start -------------------------------------------------------------------------
    const knobs = el('section', 'anomalous-js-section anomalous-js-knobs');
    const field = (key, words, low, high) => {
        const label = el('label', 'anomalous-js-field');
        const input = el('input');
        Object.assign(input, { type: 'number', min: low, max: high, step: 1, value: String(draft[key]) });
        input.oninput = () => {
            draft[key] = bounded(input.value, low, high, low);
            save();
            if (key === 'count') drawFrames();
            drawSum();
        };
        label.append(el('span', '', words), input);
        return label;
    };
    const same = el('label', 'anomalous-js-check');
    const sameBox = el('input');
    sameBox.type = 'checkbox';
    sameBox.checked = draft.same;
    sameBox.onchange = () => { draft.same = sameBox.checked; save(); };
    same.append(sameBox, el('span', '', t('jobSheetSameSeeds')));
    const shared = el('input', 'anomalous-js-shared');
    shared.type = 'text';
    shared.placeholder = t('jobSheetSharedNegative');
    shared.value = draft.shared;
    shared.oninput = () => { draft.shared = shared.value; save(); drawPreview(); };
    knobs.append(field('count', t('jobSheetCountLabel'), 1, MAX_COUNT), field('pause', t('jobSheetPauseLabel'), 0, MAX_PAUSE), same, shared);

    const foot = el('div', 'anomalous-js-foot');
    const sum = el('div', 'anomalous-job-sheet-sum');
    const said = el('div', 'anomalous-job-sheet-problems');
    const start = button('anomalous-job-sheet-start', t('jobSheetStart'), () => void begin());
    foot.append(sum, start);
    function rowsNow() {
        canvas = sheetTargets(app.rootGraph || app.graph);
        return sheetRowsOf(draft.frames, plan());
    }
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
        sum.textContent = framed ? t('jobSheetSumFrames', { rows: rows.length, total }) : t('jobSheetSumPlain', { count: total });
        over ||= rows.length > MAX_ROWS ? t('jobSheetTooManyRows', { most: MAX_ROWS }) : total > MAX_TOTAL ? t('jobSheetTooMany', { most: MAX_TOTAL, total }) : '';
        sum.classList.toggle('is-bad', Boolean(over));
        if (over) sum.textContent += ` · ${over}`;
        start.disabled = checking || Boolean(over);
        start.textContent = checking ? t('jobSheetChecking') : t('jobSheetStart');
        said.textContent = problems.map(line => (line === 'no seed' ? t('jobSheetNoSeed') : line.replace(/^(\d+): /, (_, row) => t('jobSheetProblem', { row })))).join('\n');
    }
    async function begin() {
        checking = true;
        problems = [];
        drawSum();
        try {
            const graph = app.rootGraph || app.graph;
            const { rows, texts } = rowsNow();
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
        drawFrames();
        drawSum();
    }
    root.append(el('p', 'anomalous-job-sheet-lead', t('jobSheetLead')), where, framesBox, knobs, foot, said,
        el('div', 'anomalous-job-sheet-foot', t('jobSheetFoot')));
    drawAll();
    return { node: root };
}

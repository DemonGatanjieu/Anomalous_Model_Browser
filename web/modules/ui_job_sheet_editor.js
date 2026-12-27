/**
 * The job sheet's editor, in its sidebar (ui_job_sheet.js): what you see is what runs. The boxes the sheet changes
 * are among every box on the canvas that takes a prompt (job_sheet_targets.js: any node's multiline text, its role
 * from its name or its wires): by default the first positive and the first negative; the frames
 * (ui_job_sheet_frame_cards.js) show a field for each, the frame worked on the others to take in and a × to let one
 * go, the rest keeping the canvas's words. A box taken in fills every frame with the canvas's words for it; one gone
 * from the canvas is said, and skipped. A new sheet's first frame is the canvas's own words, + copies the last
 * (job_sheet_frames.js). The draft lives on the canvas (job_sheet_draft.js): another canvas tab has its own, and
 * `current()` says whether the canvas shown is still this one; `closing()` says what closing it asks (a new sheet
 * left as it came is dropped without asking, one changed is asked about). Below the frames, the run settings folded
 * to one line that says them (runs of each frame, the rest between pictures, the same seeds); at the foot how many
 * pictures and Start. The canvas is read again whenever the sidebar comes back under the pointer or the keys. Start
 * checks the language (prompt_language.js) and hands the rows to job_sheet_run.js.
 */

import { app } from '../../../scripts/app.js';
import { MAX_COUNT, MAX_PAUSE, MAX_ROWS, MAX_TOTAL, bounded, totalOf } from './job_sheet_plan.js';
import { sheetRowsOf } from './job_sheet_frames.js';
import { DRAFT_KEY, draftOf, draftWords, dropDraft, keepDraft, withoutDraft } from './job_sheet_draft.js';
import { sheetTargets } from './job_sheet_targets.js';
import { startSheet } from './job_sheet_run.js';
import { firstTime, languageProblem } from './prompt_language.js';
import { createFrameCards } from './ui_job_sheet_frame_cards.js';
import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';

const unasked = new WeakSet(); // drafts changed in an editor left for the last sheet's pictures
const canvasGraph = () => app.rootGraph || app.graph;
const history = () => app.extensionManager?.workflow?.activeWorkflow?.changeTracker;
const sheetName = () => String(app.extensionManager?.workflow?.activeWorkflow?.filename || '').trim();

/** What a box is called: its role and its node's number, and its name when it is not plain "text". */
export function boxName(box) {
    return `${t(`jobSheetRole_${box.role || 'text'}`)} #${box.node}${box.name && box.name !== 'text' ? ` · ${box.name}` : ''}`;
}

/** The editor of the canvas shown: {node, tools (for the sidebar's head), current(), closing(), drop(), linkCurrent(),
 * left(), offerLast(on), dispose()}. `onStarted()` once the sheet runs; `openStudio(force)` AMB's Prompts page; `showLast()` what
 * the last sheet made, by a button beside Start while offerLast says there is one. */
export function createEditor({ onStarted, openStudio, showLast }) {
    const graph = canvasGraph();
    let canvas = sheetTargets(graph);
    const fresh = !graph?.extra?.[DRAFT_KEY];
    const draft = draftOf(graph, canvas, history());
    const opened = draftWords(draft);
    const root = el('div', 'anomalous-js-editor');
    const scroll = el('div', 'anomalous-js-editor-scroll');
    let checking = false;
    let problems = [];
    const save = () => keepDraft(graph, draft, history());
    /** The boxes the sheet changes that the canvas has, in the canvas's order. */
    const chosen = () => canvas.boxes.filter(box => draft.boxes.includes(box.key));
    const missing = () => draft.boxes.filter(key => !canvas.boxes.some(box => box.key === key));
    const plan = () => ({ count: bounded(draft.count, 1, MAX_COUNT, 1), boxes: chosen() });

    // --- the boxes the sheet changes ----------------------------------------------------------------------
    const boxesChanged = () => {
        save();
        frames.draw();
        drawSum();
    };
    const choice = {
        others: () => canvas.boxes.filter(box => !draft.boxes.includes(box.key)),
        missing,
        /** A box taken in: every frame gets the canvas's words for it. */
        take(box) {
            if (draft.boxes.includes(box.key)) return;
            draft.boxes = [...draft.boxes, box.key];
            for (const frame of draft.frames) {
                frame.values ||= {};
                frame.values[box.key] ??= box.text;
            }
            boxesChanged();
        },
        /** A box let go (the frames keep their words for it, unused), or one gone from the canvas forgotten. */
        drop(key) {
            draft.boxes = draft.boxes.filter(item => item !== key);
            boxesChanged();
        },
        forget: key => choice.drop(key),
    };
    const frames = createFrameCards({ draft, save, openStudio, boxes: chosen, boxName, choice, sheetName, changed: () => drawSum() });

    const signature = () => canvas.boxes.map(box => `${box.key}\u0001${box.role}\u0001${box.title}`).join('\u0002');
    /** The canvas's boxes read again (they may have changed while the sidebar was left), drawn again when they did. */
    function reread() {
        const was = signature();
        canvas = sheetTargets(graph);
        if (signature() === was) return;
        frames.draw();
        drawSum();
    }
    root.addEventListener('pointerenter', reread);
    root.addEventListener('focusin', reread);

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
    const settingsBody = el('div', 'anomalous-js-settings-body');
    settingsBody.append(field('count', t('jobSheetCountLabel'), 1, MAX_COUNT), field('pause', t('jobSheetPauseLabel'), 0, MAX_PAUSE),
        same, el('p', 'anomalous-js-hint', t('jobSheetFoot')));
    settings.append(settingsLine, settingsBody);
    function drawSettings() {
        const pause = bounded(draft.pause, 0, MAX_PAUSE, 0);
        const parts = [t('jobSheetSetCount', { count: bounded(draft.count, 1, MAX_COUNT, 1) }),
            pause ? t('jobSheetSetPause', { seconds: pause }) : t('jobSheetSetNoPause')];
        if (draft.same) parts.push(t('jobSheetSetSame'));
        settingsLine.replaceChildren(el('span', 'anomalous-js-label', t('jobSheetSettings')), el('span', 'anomalous-js-settings-sum', parts.join(' · ')));
    }

    // --- the sum and Start ---------------------------------------------------------------------------------
    const foot = el('div', 'anomalous-js-foot');
    const sum = el('div', 'anomalous-job-sheet-sum');
    const said = el('div', 'anomalous-job-sheet-problems');
    const start = button('anomalous-job-sheet-start', t('jobSheetStart'), () => void begin());
    const last = button('anomalous-job-sheet-button', t('jobSheetSeeLast'), showLast, t('jobSheetSeeLastHint'));
    last.hidden = true;
    foot.append(sum, last, start);
    function drawSum() {
        const { rows } = sheetRowsOf(draft.frames, plan());
        const total = totalOf(rows);
        sum.textContent = rows.some(row => row.label) ? t('jobSheetSumFrames', { rows: rows.length, total }) : t('jobSheetSumEmpty', { count: total });
        const gone = missing();
        if (gone.length) sum.textContent += ` · ${t('jobSheetBoxesMissing', { boxes: gone.map(key => `#${key.split(':')[0]}`).join(t('listSeparator')) })}`;
        const over = rows.length > MAX_ROWS ? t('jobSheetTooManyRows', { most: MAX_ROWS }) : total > MAX_TOTAL ? t('jobSheetTooMany', { most: MAX_TOTAL, total }) : '';
        sum.classList.toggle('is-bad', Boolean(over || gone.length));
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
            canvas = sheetTargets(graph);
            const { rows, texts } = sheetRowsOf(draft.frames, plan());
            const odd = texts.length ? firstTime(await languageProblem(graph, texts), texts, 'user') : null; // said once: Start again runs it
            if (odd) {
                problems = [t('jobSheetLanguage', { model: odd.model, family: odd.family })];
                return;
            }
            await startSheet({ rows, pause: bounded(draft.pause, 0, MAX_PAUSE, 0), same_seeds: draft.same,
                title: sheetName() }, withoutDraft(graph.serialize()));
            onStarted();
        } catch (error) {
            problems = (error.problems || [t('jobSheetFailedStart', { why: String(error.message || error).slice(0, 300) })]).slice(0, 6);
        } finally {
            checking = false;
            if (root.isConnected) drawSum();
        }
    }

    scroll.append(frames.node, settings);
    root.append(frames.strip, scroll, said, foot);
    frames.draw();
    drawSettings();
    drawSum();
    return {
        node: root,
        tools: [frames.pasteButton],
        /** Whether the canvas shown is still this draft's (another tab, or a workflow loaded, is not). */
        current: () => canvasGraph() === graph && graph.extra?.[DRAFT_KEY] === draft,
        /** What closing it asks: 'drop' (a new sheet as it came: nothing to keep), 'keep' (as it was opened), 'ask'. */
        closing: () => (draftWords(draft) !== opened || unasked.has(draft) ? 'ask' : fresh ? 'drop' : 'keep'),
        /** Gone (disposed of) to the last sheet's pictures: a new sheet as it came is dropped, a changed one asked about when closed later. */
        left() {
            if (draftWords(draft) !== opened) unasked.add(draft);
            else if (fresh) dropDraft(graph, history());
        },
        /** The sheet not wanted: gone from its canvas. */
        drop: () => dropDraft(graph, history()),
        linkCurrent: () => frames.linkCurrent(),
        offerLast: (on) => { last.hidden = !on; },
        dispose() {
            unasked.delete(draft);
            frames.dispose();
        },
    };
}

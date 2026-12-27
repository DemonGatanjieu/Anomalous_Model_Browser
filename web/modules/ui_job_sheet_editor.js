/**
 * The job sheet's editor, in its sidebar (ui_job_sheet.js): what you see is what runs. The boxes the sheet changes
 * are among every box on the canvas that takes a prompt (job_sheet_targets.js: any node's multiline text, its role
 * from its name or its wires): by default the first positive and the first negative, the rest keeping the canvas's
 * words. A box taken in fills every frame with the canvas's words for it; one gone from the canvas is said, and
 * skipped. The frames are a line each (ui_job_sheet_frame_list.js). A new sheet's first frame is the canvas's own
 * words, + copies the last (job_sheet_frames.js). The draft lives on the canvas (job_sheet_draft.js): another canvas tab has its own, and
 * `current()` says whether the canvas shown is still this one; `closing()` says what closing it asks (a new sheet
 * left as it came is dropped without asking, one changed is asked about). The foot is one line: the settings of the
 * whole sheet in short (runs of each frame, the rest between pictures, the same seeds), pressed to open them over it
 * with the boxes every frame changes; how many pictures; Start. The canvas is read again whenever the sidebar comes
 * back under the pointer or the keys. Start checks the language (prompt_language.js) and hands the rows to
 * job_sheet_run.js.
 */

import { app } from '../../../scripts/app.js';
import { MAX_COUNT, MAX_PAUSE, MAX_ROWS, MAX_TOTAL, bounded, totalOf } from './job_sheet_plan.js';
import { sheetRowsOf } from './job_sheet_frames.js';
import { DRAFT_KEY, draftOf, draftWords, dropDraft, keepDraft, withoutDraft } from './job_sheet_draft.js';
import { sheetTargets } from './job_sheet_targets.js';
import { startSheet } from './job_sheet_run.js';
import { firstTime, languageProblem } from './prompt_language.js';
import { createFrameList } from './ui_job_sheet_frame_list.js';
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

/** The editor of the canvas shown: {node, count and tools (for the sidebar's head), current(), closing(), drop(),
 * linkCurrent(), redraw() (the room beside the sheet changed), left(), offerLast(on), dispose()}. `onStarted()` once
 * the sheet runs; `openStudio(force)` AMB's Prompts page; `showLast()` what the last sheet made, by a button beside
 * Start while offerLast says there is one. */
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

    const frames = createFrameList({ draft, save, openStudio, boxes: chosen, boxName, sheetName, changed: () => drawSum(),
        noBoxes: () => t(canvas.boxes.length ? 'jobSheetNoBoxesChosen' : 'jobSheetNoBox') });

    const signature = () => canvas.boxes.map(box => `${box.key}\u0001${box.role}\u0001${box.title}\u0001${box.text}`).join('\u0002');
    /** The canvas's boxes read again (they may have changed while the sidebar was left), drawn again when they did. */
    function reread() {
        const was = signature();
        canvas = sheetTargets(graph);
        if (signature() !== was) drawAll();
    }
    function drawAll() {
        frames.draw();
        drawBoxes();
        drawSum();
    }
    root.addEventListener('pointerenter', reread);
    root.addEventListener('focusin', reread);

    // --- the settings of the whole sheet, opened over the foot -----------------------------------------------
    const settings = el('div', 'anomalous-js-settings');
    settings.id = 'anomalous-js-settings';
    settings.hidden = true;
    const field = (key, words, low, high) => {
        const label = el('label', 'anomalous-js-field');
        const input = el('input');
        Object.assign(input, { type: 'number', min: low, max: high, step: 1, value: String(draft[key]) });
        input.oninput = () => {
            draft[key] = bounded(input.value, low, high, low);
            save();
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
    const boxRow = el('div', 'anomalous-js-boxes');
    settings.append(field('count', t('jobSheetCountLabel'), 1, MAX_COUNT), field('pause', t('jobSheetPauseLabel'), 0, MAX_PAUSE),
        same, boxRow, el('p', 'anomalous-js-hint', t('jobSheetFoot')));
    const settingsLine = button('anomalous-js-settings-line', '', () => {
        settings.hidden = !settings.hidden;
        drawSettings();
    }, t('jobSheetSettings'));
    settingsLine.setAttribute('aria-controls', settings.id);
    function drawSettings() {
        const pause = bounded(draft.pause, 0, MAX_PAUSE, 0);
        const parts = [t('jobSheetSetCount', { count: bounded(draft.count, 1, MAX_COUNT, 1) }),
            pause ? t('jobSheetSetPause', { seconds: pause }) : t('jobSheetSetNoPause')];
        if (draft.same) parts.push(t('jobSheetSetSame'));
        settingsLine.replaceChildren(el('span', 'anomalous-js-settings-sum', parts.join(' · ')), el('span', 'anomalous-js-settings-mark', settings.hidden ? '▾' : '▴'));
        settingsLine.setAttribute('aria-expanded', String(!settings.hidden));
    }

    /** A box taken in (every frame gets the canvas's words for it) or let go (the frames keep theirs, unused). */
    function toggleBox(box) {
        const on = draft.boxes.includes(box.key);
        draft.boxes = on ? draft.boxes.filter(key => key !== box.key) : [...draft.boxes, box.key];
        if (!on) for (const frame of draft.frames) (frame.values ||= {})[box.key] ??= box.text;
        boxesChanged();
    }
    /** The boxes every frame changes, among the canvas's; the ones gone from it, pressed to forget them. */
    function drawBoxes() {
        boxRow.replaceChildren(el('span', 'anomalous-js-label', t('jobSheetBoxes')), ...canvas.boxes.map((box) => {
            const on = draft.boxes.includes(box.key);
            const chip = button(`anomalous-js-box-pick${on ? ' is-on' : ''}`, `${on ? '✓ ' : ''}${boxName(box)}`, () => toggleBox(box),
                on ? t('jobSheetBoxDropHint', { box: boxName(box) })
                    : t('jobSheetBoxAddHint', { box: `#${box.node} ${box.title}`, words: box.text.trim().slice(0, 80) || t('jobSheetFrameEmpty') }));
            chip.setAttribute('aria-pressed', String(on));
            return chip;
        }), ...missing().map(key => button('anomalous-js-box-pick is-missing', t('jobSheetBoxMissing', { box: `#${key.split(':')[0]}` }), () => {
            draft.boxes = draft.boxes.filter(item => item !== key);
            boxesChanged();
        }, t('jobSheetBoxMissingHint'))));
        boxRow.hidden = boxRow.children.length < 2;
    }
    function boxesChanged() {
        save();
        drawAll();
    }

    // --- the sum and Start ---------------------------------------------------------------------------------
    const foot = el('div', 'anomalous-js-foot');
    const sum = el('div', 'anomalous-job-sheet-sum');
    const said = el('div', 'anomalous-job-sheet-problems');
    const start = button('anomalous-job-sheet-start', t('jobSheetStart'), () => void begin());
    const last = button('anomalous-job-sheet-button', t('jobSheetSeeLast'), showLast, t('jobSheetSeeLastHint'));
    last.hidden = true;
    const run = el('div', 'anomalous-js-foot-run');
    run.append(sum, last, start);
    foot.append(settingsLine, run);
    const count = el('span', 'anomalous-job-sheet-who');
    function drawSum() {
        const { rows } = sheetRowsOf(draft.frames, plan());
        const total = totalOf(rows);
        sum.textContent = t('jobSheetSum', { total });
        count.textContent = t('jobSheetFrameCount', { count: draft.frames.length });
        const gone = missing();
        const over = rows.length > MAX_ROWS ? t('jobSheetTooManyRows', { most: MAX_ROWS }) : total > MAX_TOTAL ? t('jobSheetTooMany', { most: MAX_TOTAL, total }) : '';
        sum.classList.toggle('is-bad', Boolean(over));
        start.disabled = checking || Boolean(over);
        start.textContent = checking ? t('jobSheetChecking') : t('jobSheetStart');
        const words = [over, gone.length ? t('jobSheetBoxesMissing', { boxes: gone.map(key => `#${key.split(':')[0]}`).join(t('listSeparator')) }) : '',
            ...problems.map(line => (line === 'no seed' ? t('jobSheetNoSeed') : line.replace(/^(\d+): /, (_, row) => t('jobSheetProblem', { row }))))].filter(Boolean);
        said.textContent = words.join('\n');
        said.hidden = !words.length;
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

    scroll.append(frames.node);
    root.append(scroll, said, settings, foot);
    drawSettings();
    drawAll();
    return {
        node: root,
        count,
        tools: [frames.pasteButton],
        redraw: () => frames.draw(),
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

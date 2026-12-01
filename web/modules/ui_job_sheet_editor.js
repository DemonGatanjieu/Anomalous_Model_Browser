/**
 * The job sheet's editor, in its sidebar (ui_job_sheet.js): what you see is what runs. Under the numbered tabs, every
 * box on the canvas that takes a prompt (job_sheet_targets.js: any node's multiline text, its role from its name or
 * its wires) as a chip; the ones pressed are the boxes the sheet changes (by default the first positive and the first
 * negative), the others keep the canvas's words. A box taken in fills every frame with the canvas's words for it; one
 * gone from the canvas is said, and skipped. The frames (ui_job_sheet_frame_cards.js) hold their words for each box;
 * a new sheet's first frame is the canvas's own words, + copies the last (job_sheet_frames.js). The draft lives on
 * the canvas (job_sheet_draft.js): another canvas tab has its own, and `current()` says whether the canvas shown is
 * still this one. Below the frames, the run settings folded to one line that says them (runs of each frame, the rest
 * between pictures, the same seeds); at the foot how many pictures and Start. The canvas is read again whenever the
 * sidebar comes back under the pointer or the keys. Start checks the language (prompt_language.js) and hands the
 * rows to job_sheet_run.js.
 */

import { app } from '../../../scripts/app.js';
import { MAX_COUNT, MAX_PAUSE, MAX_ROWS, MAX_TOTAL, bounded, totalOf } from './job_sheet_plan.js';
import { sheetRowsOf } from './job_sheet_frames.js';
import { DRAFT_KEY, draftOf, keepDraft, withoutDraft } from './job_sheet_draft.js';
import { sheetTargets } from './job_sheet_targets.js';
import { startSheet } from './job_sheet_run.js';
import { firstTime, languageProblem } from './prompt_language.js';
import { createFrameCards } from './ui_job_sheet_frame_cards.js';
import { translate as t } from './locales.js';

const SHOWN_WORDS = 80;
const canvasGraph = () => app.rootGraph || app.graph;
const history = () => app.extensionManager?.workflow?.activeWorkflow?.changeTracker;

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

/** What a box is called: its role and its node's number, and its name when it is not plain "text". */
export function boxName(box) {
    return `${t(`jobSheetRole_${box.role || 'text'}`)} #${box.node}${box.name && box.name !== 'text' ? ` · ${box.name}` : ''}`;
}

/** The editor of the canvas shown: {node, current(), linkCurrent(), dispose()}. `onStarted()` once the sheet runs; `openStudio(force)` AMB's Prompts page. */
export function createEditor({ onStarted, openStudio }) {
    const graph = canvasGraph();
    let canvas = sheetTargets(graph);
    const draft = draftOf(graph, canvas, history());
    const root = el('div', 'anomalous-js-editor');
    const scroll = el('div', 'anomalous-js-editor-scroll');
    let checking = false;
    let problems = [];
    const save = () => keepDraft(graph, draft, history());
    /** The boxes the sheet changes that the canvas has, in the canvas's order. */
    const chosen = () => canvas.boxes.filter(box => draft.boxes.includes(box.key));
    const missing = () => draft.boxes.filter(key => !canvas.boxes.some(box => box.key === key));
    const plan = () => ({ count: bounded(draft.count, 1, MAX_COUNT, 1), boxes: chosen() });
    const frames = createFrameCards({ draft, save, openStudio, boxes: chosen, boxName, changed: () => drawSum() });

    // --- the boxes the sheet changes ----------------------------------------------------------------------
    const pick = el('div', 'anomalous-js-boxes');
    pick.setAttribute('role', 'group');
    pick.setAttribute('aria-label', t('jobSheetBoxes'));
    /** A box taken in (every frame gets the canvas's words for it), or let go (the frames keep theirs, unused). */
    function toggle(box) {
        if (draft.boxes.includes(box.key)) draft.boxes = draft.boxes.filter(key => key !== box.key);
        else {
            draft.boxes = [...draft.boxes, box.key];
            for (const frame of draft.frames) {
                frame.values ||= {};
                frame.values[box.key] ??= box.text;
            }
        }
        save();
        drawBoxes();
        frames.draw();
        drawSum();
    }
    function drawBoxes() {
        const chips = canvas.boxes.map((box) => {
            const on = draft.boxes.includes(box.key);
            const words = box.text.trim();
            const chip = button(`anomalous-js-box is-${box.role || 'text'}${on ? ' is-on' : ''}`, boxName(box), () => toggle(box),
                `${t('jobSheetBoxTitle', { id: box.node, title: box.title, name: box.name })}\n${words.length > SHOWN_WORDS ? `${words.slice(0, SHOWN_WORDS)}…` : words}`);
            chip.setAttribute('aria-pressed', String(on));
            return chip;
        });
        const gone = missing().map((key) => {
            const chip = button('anomalous-js-box is-missing', t('jobSheetBoxMissing', { box: `#${key.split(':')[0]}` }), () => {
                draft.boxes = draft.boxes.filter(item => item !== key);
                save();
                drawBoxes();
                drawSum();
            }, t('jobSheetBoxMissingHint'));
            return chip;
        });
        pick.replaceChildren(el('span', 'anomalous-js-label', t('jobSheetBoxes')),
            ...(chips.length ? chips : [el('span', 'anomalous-js-hint', t('jobSheetNoBox'))]), ...gone);
        pick.title = t('jobSheetBoxesHint');
    }

    const signature = () => canvas.boxes.map(box => `${box.key}\u0001${box.role}\u0001${box.title}`).join('\u0002');
    /** The canvas's boxes read again (they may have changed while the sidebar was left), drawn again when they did. */
    function reread() {
        const was = signature();
        canvas = sheetTargets(graph);
        if (signature() === was) return;
        drawBoxes();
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
    foot.append(sum, start);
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
                title: app.extensionManager?.workflow?.activeWorkflow?.filename || '' }, withoutDraft(graph.serialize()));
            onStarted();
        } catch (error) {
            problems = (error.problems || [t('jobSheetFailedStart', { why: String(error.message || error).slice(0, 300) })]).slice(0, 6);
        } finally {
            checking = false;
            if (root.isConnected) drawSum();
        }
    }

    scroll.append(frames.node, settings);
    root.append(frames.strip, pick, scroll, said, foot);
    drawBoxes();
    frames.draw();
    drawSettings();
    drawSum();
    return {
        node: root,
        /** Whether the canvas shown is still this draft's (another tab, or a workflow loaded, is not). */
        current: () => canvasGraph() === graph && graph.extra?.[DRAFT_KEY] === draft,
        linkCurrent: () => frames.linkCurrent(),
        dispose: () => frames.dispose(),
    };
}

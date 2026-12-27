/**
 * The job sheet on the canvas (任务单): many runs of this canvas one after another, a frame (分镜) each. Opened
 * from the canvas's right-click menu (canvas_menu.js) as a sidebar at the canvas's right, as the AI co-pilot
 * stands: the editor before it runs (ui_job_sheet_editor.js), then where the sheet stands with pause / go on /
 * stop and what it made, frame by frame (ui_job_sheet_results.js). Wide view (remembered) spreads it over most
 * of the canvas to look through many pictures. AMB's floating button stays above it, and while it stands at the
 * side AMB's window keeps to its left (--amb-sheet-room on the page, the body's anomalous-sheet-room), so
 * Prompt Studio and the sheet stand side by side: while the editor shows, its frame worked on is what the studio
 * edits (job_sheet_link.js), and AMB keeps to Prompts beside it (ui_sheet_beside.js: a new editor, or a frame
 * pressed, opens it there; away from it, a bar at the editor's top leads back). The editor is the canvas's own (its
 * draft lives on the canvas): while it shows, another canvas tab or a workflow loaded brings that canvas's editor;
 * closed (× or Esc), a changed sheet is asked about: saved with the workflow, or not wanted. Folded, it is a small
 * card in the canvas's corner with the progress, the newest pictures and the same buttons, and a press opens the
 * sidebar again; a sheet the AI gives (run_workflow(sheet=…)) shows
 * there. A sheet whose page is gone can go on from here. Ended, how it went is one line in the head, its pictures fill
 * the sidebar and at its foot it can be changed and run again, or a new one begun; opened later the sidebar is the
 * editor again, with a button by Start back to the last sheet's pictures. The server's words are api/job_sheets.py;
 * the run is job_sheet_run.js.
 */

import { api } from '../../../scripts/api.js';
import { app } from '../../../scripts/app.js';
import { jobOf } from './job_sheet_plan.js';
import { draftFromSheet, hasOtherFrames } from './job_sheet_draft.js';
import { rowName, short } from './job_sheet_names.js';
import { sheetTargets } from './job_sheet_targets.js';
import { askSheet, jobSheet, onJobSheet, watchJobSheet } from './job_sheet_run.js';
import { createEditor } from './ui_job_sheet_editor.js';
import { drawResults, endedLine } from './ui_job_sheet_results.js';
import { translate as t } from './locales.js';
import { PAGE } from './mcp_bridge.js';
import { anomalousConfirm } from './ui_dialog.js';
import { inSandbox } from './sandbox_mode.js';
import { button, el, settle } from './ui_dom.js';
import { closeForWide, openStudioBeside, restoreSheetDock, setSheetEditing, studioBar } from './ui_sheet_beside.js';

const SHOWN_PICTURES = 4;
const WHAT_CHARS = 60;
const WIDE_KEY = 'anomalous_job_sheet_wide';
const MIN_BESIDE = 560; // AMB's window beside the sidebar needs at least this much
const CANVAS_CHECK_MS = 800; // how soon another canvas tab brings its own editor

let card = null;
let panel = null;
let view = null; // 'panel' | 'card' | null
let editor = null; // the editor while the panel shows it
let bar = null; // the editor's "edited in Prompt Studio" bar (ui_sheet_beside.js)
let shownId = ''; // the sheet last shown going: a new one shows as the card; an older one that ended is not shown
let ticker = null;
let canvasWatch = null; // while an editor shows: is its canvas still the one shown
let browser = () => null;
let wide = (() => {
    try { return globalThis.localStorage?.getItem(WIDE_KEY) === '1'; } catch { return false; }
})();

/** Wide view is for pictures: the editor stays at the side, beside the Prompts page. */
const spread = () => wide && !editor;
const going = sheet => sheet && !['done', 'stopped'].includes(sheet.state);
const home = () => document.querySelector('.graph-canvas-panel') || document.body;

/** A key typed in the panel is the panel's, never the canvas's; saving and the F keys still go through. */
function keepKeys(node) {
    node.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !event.target.closest('input, textarea, select')) return void (editor ? close() : fold());
        const saving = (event.ctrlKey || event.metaKey) && ['s', 'S'].includes(event.key);
        if (!saving && !/^F\d{1,2}$/.test(event.key)) event.stopPropagation();
    });
}

function mountCard() {
    if (!card) {
        card = el('div', 'anomalous-job-sheet');
        card.id = 'anomalous-job-sheet';
        card.setAttribute('role', 'region');
    }
    card.setAttribute('aria-label', t('jobSheetTitle'));
    if (card.parentElement !== home()) home().append(card);
    return card;
}

function mountPanel() {
    if (!panel) {
        panel = el('section', 'anomalous-job-sheet-panel');
        panel.id = 'anomalous-job-sheet-panel'; // an anomalous- id: Ctrl+Enter typed here is not ComfyUI's run (ui_key_guard.js)
        panel.setAttribute('role', 'complementary');
        keepKeys(panel);
    }
    panel.classList.toggle('is-wide', spread());
    panel.setAttribute('aria-label', t('jobSheetTitle'));
    if (panel.parentElement !== home()) home().append(panel);
    return panel;
}

/** Where a going sheet stands, in one line. */
function nowLine(sheet, mine, resting) {
    if (sheet.stale && !mine) return t('jobSheetStale', { done: sheet.done, total: sheet.total });
    if (sheet.state === 'paused') {
        const why = sheet.note === 'interrupted' ? t('jobSheetInterrupted') : sheet.note;
        return why ? t('jobSheetPausedWhy', { why }) : t('jobSheetPaused');
    }
    if (resting > 0) return t('jobSheetResting', { seconds: Math.ceil(resting / 1000) });
    const job = jobOf(sheet, sheet.now ?? sheet.at);
    if (!job) return '';
    const row = sheet.rows[job.row];
    if (sheet.rows.length === 1 && !row.prompt && !row.values) return t('jobSheetNowPlain', { round: job.round + 1, count: row.count });
    return t('jobSheetNow', { row: job.row + 1, rows: sheet.rows.length, round: job.round + 1, count: row.count, what: short(rowName(row), WHAT_CHARS) });
}

function newest(sheet) {
    const strip = el('div', 'anomalous-job-sheet-pictures');
    for (const item of (sheet.last || []).slice(-SHOWN_PICTURES)) {
        const picture = el('img', 'anomalous-job-sheet-picture');
        const query = new URLSearchParams({ filename: item.filename, subfolder: item.subfolder || '', type: item.folder || 'output' });
        picture.src = api.apiURL(`/view?${query}`);
        picture.alt = item.filename;
        picture.loading = 'lazy';
        picture.onerror = () => picture.remove(); // moved or deleted since
        strip.append(picture);
    }
    return strip;
}

/** How far a going sheet is: the bar, the counts, what runs now (the panel's and the card's). */
function progress(sheet, mine, resting) {
    const track = el('div', 'anomalous-job-sheet-progress');
    const fill = el('span');
    fill.style.width = `${Math.round((sheet.done / Math.max(1, sheet.total)) * 100)}%`;
    track.append(fill);
    const counts = [t('jobSheetDone', { done: sheet.done, total: sheet.total }), t('jobSheetPictures', { count: sheet.pictures })];
    if (sheet.failed) counts.push(t('jobSheetFailed', { count: sheet.failed }));
    const line = el('div', 'anomalous-job-sheet-now', nowLine(sheet, mine, resting));
    line.classList.toggle('is-bad', sheet.state === 'paused' && Boolean(sheet.note));
    return [track, el('div', 'anomalous-job-sheet-counts', counts.join(' · ')), line];
}

function goingActions(sheet, mine) {
    const stop = button('anomalous-job-sheet-button', t('jobSheetStop'), () => void askSheet('stop'), t('jobSheetStopHint'));
    if (sheet.stale && !mine) return [button('anomalous-job-sheet-start', t('jobSheetTakeOver'), () => void askSheet('go')), stop];
    if (sheet.state === 'paused') return [button('anomalous-job-sheet-start', t('jobSheetGo'), () => void askSheet('go')), stop];
    return [button('anomalous-job-sheet-button', t('jobSheetPause'), () => void askSheet('pause'), t('jobSheetPauseHint')), stop];
}

const endedActions = sheet => [button('anomalous-job-sheet-start', t('jobSheetAgain'), () => void again(sheet)),
    button('anomalous-job-sheet-button', t('jobSheetNew'), begin)];

/** A going sheet at the panel's top: how far it is, pause / go on / stop. */
function standing(sheet, mine, resting) {
    const actions = el('div', 'anomalous-job-sheet-actions');
    actions.append(...goingActions(sheet, mine));
    return [...progress(sheet, mine, resting), actions];
}

function panelHead(sheet) {
    const row = el('div', 'anomalous-job-sheet-head');
    const who = sheet ? [sheet.by === 'ai' ? t('jobSheetByAi') : '', sheet.title].filter(Boolean).join(' · ') : '';
    const said = el('span', 'anomalous-job-sheet-who', sheet && !going(sheet) ? endedLine(sheet) : who);
    said.title = who;
    row.append(el('span', 'anomalous-job-sheet-title', t('jobSheetTitle')), ...(sheet ? [said,
        button('anomalous-job-sheet-button is-wide-toggle', t(wide ? 'jobSheetNarrow' : 'jobSheetWide'), () => {
            wide = !wide;
            try { globalThis.localStorage?.setItem(WIDE_KEY, wide ? '1' : '0'); } catch { /* this page only */ }
            panel?.replaceChildren();
            draw();
            if (wide) closeForWide(browser());
        }, t(wide ? 'jobSheetNarrowHint' : 'jobSheetWideHint'))] : [editor.count, ...editor.tools]));
    if (sheet && going(sheet)) row.append(button('anomalous-job-sheet-button', t('jobSheetFoldToCard'), () => fold(), t('jobSheetFold')));
    row.append(button('anomalous-job-sheet-icon', '×', () => void close(), t('jobSheetClose')));
    return row;
}

/** The ended sheet's frames back on the canvas shown, to change and run again; other frames written there are asked about. */
async function again(sheet) {
    const graph = app.rootGraph || app.graph;
    if (hasOtherFrames(graph, sheetTargets(graph), sheet)
        && !await anomalousConfirm(t('jobSheetAgainAsk'), t('jobSheetAgain'), { okLabel: t('jobSheetAgainReplace') })) return;
    if ((app.rootGraph || app.graph) !== graph) return; // another canvas came while asked
    draftFromSheet(graph, sheetTargets(graph), sheet, app.extensionManager?.workflow?.activeWorkflow?.changeTracker);
    begin();
}

/** AMB's Prompts page beside the sidebar: asked for (`force`), or by itself (ui_sheet_beside.js). */
const openStudio = force => openStudioBeside(browser(), force);

/** The editor goes (its frame leaves Prompt Studio). */
function dropEditor() {
    clearInterval(canvasWatch);
    canvasWatch = null;
    editor?.dispose();
    editor = null;
    bar?.dispose();
    bar = null;
    setSheetEditing(false);
}

/** The editor of the canvas shown; another canvas shown later brings its own (the studio, open, follows). */
function newEditor() {
    dropEditor();
    editor = createEditor({ onStarted, openStudio, showLast });
    bar = studioBar(openStudio);
    setSheetEditing(true);
    canvasWatch = setInterval(() => {
        if (!editor || editor.current() || view !== 'panel') return;
        newEditor();
        panel?.replaceChildren();
        draw();
        editor.linkCurrent();
    }, CANVAS_CHECK_MS);
}

/** The editor for a new sheet; the last one's pictures stay in reach from it until this one starts. */
function begin() {
    newEditor();
    view = 'panel';
    draw();
    editor.linkCurrent();
    openStudio(false);
}

/** From the editor to what the last sheet made; frames written stay on their canvas. */
function showLast() {
    const leaving = editor;
    dropEditor();
    leaving?.left();
    openPanel();
}

function onStarted() {
    dropEditor();
    panel?.replaceChildren();
    openPanel();
}

function fold() {
    const { sheet } = jobSheet();
    dropEditor();
    view = sheet && (going(sheet) || sheet.id === shownId) ? 'card' : null;
    draw();
}

/** The panel's × (Esc): the editor goes, a changed sheet asked about first: saved with its workflow (ComfyUI's own
 * Save), or not wanted (gone from the canvas); a new one left as it came goes without asking. A going sheet stays
 * as its card, and leaves the canvas once ended. */
async function close() {
    const leaving = editor;
    const how = leaving?.closing();
    if (how === 'ask') {
        // In the sandbox the workflow's file is not written: "keep" leaves the sheet in the open workflow only.
        const sandbox = inSandbox();
        const answer = await anomalousConfirm(t(sandbox ? 'jobSheetCloseAskSandbox' : 'jobSheetCloseAsk'), t('jobSheetCloseTitle'),
            { okLabel: t(sandbox ? 'jobSheetCloseKeep' : 'jobSheetCloseSave'), noLabel: t('jobSheetCloseDrop'), okClass: 'anomalous-btn-primary' });
        if (answer === null || editor !== leaving) return;
        if (answer && !sandbox) void app.extensionManager?.command?.execute?.('Comfy.SaveWorkflow');
        else if (!answer) leaving.drop();
    } else if (how === 'drop') leaving.drop();
    const { sheet } = jobSheet();
    dropEditor();
    view = sheet && going(sheet) ? 'card' : null;
    draw();
}

/** The sidebar with the sheet there is, going or ended. */
function openPanel() {
    view = 'panel';
    draw();
    if (wide) closeForWide(browser());
}

/** While the sidebar stands at the canvas's right (not wide), AMB's window keeps to its left: the room it leaves. */
function layoutRoom() {
    const rect = view === 'panel' && !spread() && panel?.isConnected ? panel.getBoundingClientRect() : null;
    const room = rect ? Math.ceil(window.innerWidth - rect.left + 8) : 0;
    const fits = Boolean(rect?.width) && window.innerWidth - room >= MIN_BESIDE;
    const had = document.body.classList.contains('anomalous-sheet-room');
    document.body.classList.toggle('anomalous-sheet-room', fits);
    if (had !== fits) editor?.redraw();
    if (fits) {
        document.documentElement.style.setProperty('--amb-sheet-room', `${room}px`);
    } else {
        document.documentElement.style.removeProperty('--amb-sheet-room');
        browser()?.peekRail?.(false); // the rail shown again beside the sheet starts folded next time
        restoreSheetDock();
    }
}

function draw() {
    drawNow();
    layoutRoom();
}

/** Draws what shows now: the sidebar (editor or sheet), the card, or nothing. */
function drawNow() {
    const { sheet, mine, resting } = jobSheet();
    if (sheet && sheet.id !== shownId && going(sheet)) {
        shownId = sheet.id;
        if (view !== 'panel') view = 'card'; // a new sheet (the AI's too) shows in the corner; the panel open stays
    }
    clearTimeout(ticker);
    ticker = resting > 0 ? setTimeout(draw, 1000) : null; // the pause's countdown
    if (view === 'panel' && !editor && !sheet) view = null;
    if (view !== 'panel') panel?.remove();
    if (view !== 'card' || !sheet) card?.remove();
    if (view === 'panel') {
        const box = mountPanel();
        if (editor) {
            editor.offerLast(Boolean(sheet) && !going(sheet));
            if (!box.contains(editor.node)) box.replaceChildren(panelHead(null), bar.node, editor.node);
            return;
        }
        let body = box.querySelector(':scope > .anomalous-job-sheet-body');
        if (!body) {
            body = el('div', 'anomalous-job-sheet-body');
            body.append(el('div', 'anomalous-job-sheet-standing'), el('div', 'anomalous-js-results'));
            box.replaceChildren(panelHead(sheet), body, el('div', 'anomalous-js-foot'));
        } else {
            box.firstChild.replaceWith(panelHead(sheet));
        }
        settle(body.firstChild, going(sheet) ? standing(sheet, mine, resting) : []);
        settle(box.lastChild, going(sheet) ? [] : endedActions(sheet));
        drawResults(body.lastChild, sheet, { owner: browser(), wide, onRead: draw });
        return;
    }
    if (view === 'card' && sheet) {
        const box = mountCard();
        const head = el('div', 'anomalous-job-sheet-head');
        head.append(el('span', 'anomalous-job-sheet-title', t('jobSheetTitle')),
            el('span', 'anomalous-job-sheet-who', sheet.by === 'ai' ? t('jobSheetByAi') : sheet.title || ''));
        if (!going(sheet)) head.append(button('anomalous-job-sheet-icon', '×', () => { view = null; draw(); }, t('jobSheetClose')));
        const actions = el('div', 'anomalous-job-sheet-actions');
        actions.append(...(going(sheet) ? goingActions(sheet, mine) : endedActions(sheet)), button('anomalous-job-sheet-button', t('jobSheetUnfold'), openPanel));
        settle(box, [head, ...(going(sheet) ? progress(sheet, mine, resting) : [el('div', 'anomalous-job-sheet-now', endedLine(sheet))]), newest(sheet), actions]);
    }
}

/** Opens the job sheet: a going one, else the editor. */
export function openJobSheet() {
    if (!going(jobSheet().sheet)) return begin();
    dropEditor();
    openPanel();
}

/** Follows the sheet on this page; `getBrowser` gives AMB's window (for its image workbench). */
export function watchJobSheetCard(getBrowser) {
    browser = getBrowser;
    onJobSheet(draw);
    window.addEventListener('anomalous-language-change', () => {
        if (editor) newEditor();
        panel?.replaceChildren();
        draw();
    });
    window.addEventListener('resize', layoutRoom);
    void watchJobSheet(PAGE);
}

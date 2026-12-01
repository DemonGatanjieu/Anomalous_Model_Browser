/**
 * The job sheet on the canvas (任务单): many runs of this canvas one after another, a frame (分镜) each. Opened
 * from the canvas's right-click menu (canvas_menu.js) as a sidebar at the canvas's right, as the AI co-pilot
 * stands: the editor before it runs (ui_job_sheet_editor.js), then where the sheet stands with pause / go on /
 * stop and what it made, frame by frame (ui_job_sheet_results.js). Wide view (remembered) spreads it over most
 * of the canvas to look through many pictures. AMB's floating button stays above it, and while it stands at the
 * side AMB's window keeps to its left (--amb-sheet-room on the page, the body's anomalous-sheet-room), so
 * Prompt Studio and the sheet stand side by side: a frame pressed in the sheet is what the studio edits
 * (job_sheet_link.js). Folded, it is a small card in the canvas's corner with the progress, the newest pictures
 * and the same buttons, and a press opens the sidebar again; a sheet the AI gives (run_workflow(sheet=…)) shows
 * there. A sheet whose page is gone can go on from here. Ended, it can be changed and run again, or a new one
 * begun. The server's words are api/job_sheets.py; the run is job_sheet_run.js.
 */

import { api } from '../../../scripts/api.js';
import { jobOf } from './job_sheet_plan.js';
import { askSheet, clearSheet, jobSheet, onJobSheet, watchJobSheet } from './job_sheet_run.js';
import { createEditor, draftFromSheet } from './ui_job_sheet_editor.js';
import { drawResults } from './ui_job_sheet_results.js';
import { translate as t } from './locales.js';
import { PAGE } from './mcp_bridge.js';
import { settle } from './ui_dom.js';

const SHOWN_PICTURES = 4;
const WHAT_CHARS = 60;
const WIDE_KEY = 'anomalous_job_sheet_wide';
const MIN_BESIDE = 560; // AMB's window beside the sidebar needs at least this much

let card = null;
let panel = null;
let view = null; // 'panel' | 'card' | null
let editor = null; // the editor while the panel shows it
let shownId = ''; // the sheet last shown going: a new one shows as the card; an older one that ended is not shown
let ticker = null;
let browser = () => null;
let wide = (() => {
    try { return globalThis.localStorage?.getItem(WIDE_KEY) === '1'; } catch { return false; }
})();

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, run, title = '') {
    const node = el('button', className, label);
    node.type = 'button';
    node.title = title;
    node.onclick = run;
    return node;
}

const going = sheet => sheet && !['done', 'stopped'].includes(sheet.state);
const home = () => document.querySelector('.graph-canvas-panel') || document.body;

/** A key typed in the panel is the panel's, never the canvas's; saving and the F keys still go through. */
function keepKeys(node) {
    node.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !event.target.closest('input, textarea, select')) return void fold();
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
    panel.classList.toggle('is-wide', wide);
    panel.setAttribute('aria-label', t('jobSheetTitle'));
    if (panel.parentElement !== home()) home().append(panel);
    return panel;
}

/** What one row says, short: its own words, its prompt, else its settings. */
function rowWords(row) {
    const words = row.label || row.prompt;
    if (words) return words.length > WHAT_CHARS ? `${words.slice(0, WHAT_CHARS)}…` : words;
    const flat = Object.entries(row.values || {}).flatMap(([key, value]) => (value && typeof value === 'object'
        ? Object.entries(value).map(([name, item]) => `#${key} ${name} ${item}`) : [`${key} ${value}`]));
    return flat.join(' · ') || t('jobSheetAsIs');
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
    return t('jobSheetNow', { row: job.row + 1, rows: sheet.rows.length, round: job.round + 1, count: row.count, what: rowWords(row) });
}

function newest(sheet) {
    const strip = el('div', 'anomalous-job-sheet-pictures');
    for (const item of (sheet.last || []).slice(-SHOWN_PICTURES)) {
        const picture = el('img', 'anomalous-job-sheet-picture');
        const query = new URLSearchParams({ filename: item.filename, subfolder: item.subfolder || '', type: item.folder || 'output' });
        picture.src = api.apiURL(`/view?${query}`);
        picture.alt = item.filename;
        picture.loading = 'lazy';
        strip.append(picture);
    }
    return strip;
}

/** The progress and the buttons of a going or ended sheet (the panel's and the card's). */
function standing(sheet, mine, resting, compact) {
    const live = going(sheet);
    const bar = el('div', 'anomalous-job-sheet-progress');
    const fill = el('span');
    fill.style.width = `${Math.round((sheet.done / Math.max(1, sheet.total)) * 100)}%`;
    bar.append(fill);
    const counts = [t('jobSheetDone', { done: sheet.done, total: sheet.total }), t('jobSheetPictures', { count: sheet.pictures })];
    if (sheet.failed) counts.push(t('jobSheetFailed', { count: sheet.failed }));
    const line = el('div', 'anomalous-job-sheet-now', live ? nowLine(sheet, mine, resting) : (sheet.state === 'done' ? t('jobSheetFinished') : t('jobSheetStopped')));
    line.classList.toggle('is-bad', live && sheet.state === 'paused' && Boolean(sheet.note));
    const actions = el('div', 'anomalous-job-sheet-actions');
    if (live && sheet.stale && !mine) actions.append(button('anomalous-job-sheet-start', t('jobSheetTakeOver'), () => void askSheet('go')));
    else if (live && sheet.state === 'paused') actions.append(button('anomalous-job-sheet-start', t('jobSheetGo'), () => void askSheet('go')));
    else if (live) actions.append(button('anomalous-job-sheet-button', t('jobSheetPause'), () => void askSheet('pause'), t('jobSheetPauseHint')));
    if (live) actions.append(button('anomalous-job-sheet-button', t('jobSheetStop'), () => void askSheet('stop'), t('jobSheetStopHint')));
    else {
        actions.append(button('anomalous-job-sheet-start', t('jobSheetAgain'), () => again(sheet)),
            button('anomalous-job-sheet-button', t('jobSheetNew'), () => begin(sheet)));
    }
    if (compact) actions.append(button('anomalous-job-sheet-button', t('jobSheetUnfold'), () => openPanel()));
    const parts = [bar, el('div', 'anomalous-job-sheet-counts', counts.join(' · ')), line];
    if (compact) parts.push(newest(sheet));
    parts.push(actions);
    return parts;
}

function panelHead(sheet) {
    const row = el('div', 'anomalous-job-sheet-head');
    const who = sheet ? [sheet.by === 'ai' ? t('jobSheetByAi') : '', sheet.title].filter(Boolean).join(' · ') : '';
    row.append(el('span', 'anomalous-job-sheet-title', t('jobSheetTitle')), el('span', 'anomalous-job-sheet-who', who),
        button('anomalous-job-sheet-button is-wide-toggle', t(wide ? 'jobSheetNarrow' : 'jobSheetWide'), () => {
            wide = !wide;
            try { globalThis.localStorage?.setItem(WIDE_KEY, wide ? '1' : '0'); } catch { /* this page only */ }
            panel?.replaceChildren();
            draw();
        }, t(wide ? 'jobSheetNarrowHint' : 'jobSheetWideHint')));
    if (sheet && going(sheet)) row.append(button('anomalous-job-sheet-button', t('jobSheetFoldToCard'), () => fold(), t('jobSheetFold')));
    row.append(button('anomalous-job-sheet-icon', '×', () => close(), t('jobSheetClose')));
    return row;
}

/** The ended sheet's frames back in the editor, to change and run again on the canvas as it is now. */
function again(sheet) {
    draftFromSheet(sheet);
    begin(sheet);
}

/** The editor goes (its frame leaves Prompt Studio). */
function dropEditor() {
    editor?.dispose();
    editor = null;
}

function newEditor() {
    dropEditor();
    editor = createEditor({ onStarted, openStudio: () => browser()?.openPromptStudio?.() });
}

/** The editor for a new sheet; an ended one is cleared (its pictures stay in the gallery). */
function begin(sheet) {
    const open = () => {
        newEditor();
        view = 'panel';
        draw();
    };
    if (sheet && !going(sheet)) void clearSheet().catch(() => {}).then(open);
    else open();
}

function onStarted() {
    dropEditor();
    view = 'panel';
    panel?.replaceChildren();
    draw();
}

function fold() {
    const { sheet } = jobSheet();
    dropEditor();
    view = sheet && (going(sheet) || sheet.id === shownId) ? 'card' : null;
    draw();
}

/** The panel's ×: the editor goes; a sheet stays as its card while it goes, and leaves the canvas once ended. */
function close() {
    const { sheet } = jobSheet();
    dropEditor();
    view = sheet && going(sheet) ? 'card' : null;
    draw();
}

function openPanel() {
    view = 'panel';
    draw();
}

/** While the sidebar stands at the canvas's right (not wide), AMB's window keeps to its left: the room it leaves. */
function layoutRoom() {
    const rect = view === 'panel' && !wide && panel?.isConnected ? panel.getBoundingClientRect() : null;
    const room = rect ? Math.ceil(window.innerWidth - rect.left + 8) : 0;
    const fits = Boolean(rect?.width) && window.innerWidth - room >= MIN_BESIDE;
    document.body.classList.toggle('anomalous-sheet-room', fits);
    if (fits) document.documentElement.style.setProperty('--amb-sheet-room', `${room}px`);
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
            if (!box.contains(editor.node)) box.replaceChildren(panelHead(null), editor.node);
            return;
        }
        let body = box.querySelector(':scope > .anomalous-job-sheet-body');
        if (!body) {
            body = el('div', 'anomalous-job-sheet-body');
            body.append(el('div', 'anomalous-job-sheet-standing'), el('div', 'anomalous-js-results'));
            box.replaceChildren(panelHead(sheet), body);
        } else {
            box.firstChild.replaceWith(panelHead(sheet));
        }
        settle(body.firstChild, standing(sheet, mine, resting, false));
        drawResults(body.lastChild, sheet, browser());
        return;
    }
    if (view === 'card' && sheet) {
        const box = mountCard();
        const head = el('div', 'anomalous-job-sheet-head');
        head.append(el('span', 'anomalous-job-sheet-title', t('jobSheetTitle')),
            el('span', 'anomalous-job-sheet-who', sheet.by === 'ai' ? t('jobSheetByAi') : sheet.title || ''));
        if (!going(sheet)) head.append(button('anomalous-job-sheet-icon', '×', () => { view = null; draw(); }, t('jobSheetClose')));
        settle(box, [head, ...standing(sheet, mine, resting, true)]);
    }
}

/** Opens the job sheet: the panel with the sheet there is, else the editor. */
export function openJobSheet() {
    const { sheet } = jobSheet();
    if (sheet) {
        dropEditor();
        view = 'panel';
        return void draw();
    }
    begin(null);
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

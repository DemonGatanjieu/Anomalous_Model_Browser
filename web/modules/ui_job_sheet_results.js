/**
 * What a job sheet made, in its panel (ui_job_sheet.js), read apart from the sheet's word (job_sheet_run.js
 * sheetResults, again when it made more or the panel opens). By frame: its number and what it has unlike the others
 * (job_sheet_names.js), then its pictures, two in a row over the sidebar's width; a sheet of one picture a frame has
 * two frames in a row. Pictures moved or deleted since are said in the frame's line, no empty box. A star picks a
 * frame's picture (job_sheets.py keeps it, one per frame); once any is picked, the picked ones can be seen alone (one
 * per frame, to read the whole storyboard through), and Keep its words saves the prompts that picture was made with
 * among the saved prompts, named after the frame (ui_keep_menu.js keepPictureAs, as the gallery's Keep does). Wide
 * view can also show every picture as one grid. Draw again gives a frame one more round. Pictures are the gallery's
 * thumbnails (ui_kept_toast.js outputThumbnail, the model outputs' card look); a press opens the gallery's image
 * workbench (ui_gallery_detail.js) on the pictures of that view, to move through them with their parameters.
 */

import { api } from '../../../scripts/api.js';
import { frameNames, readModelNames, short } from './job_sheet_names.js';
import { chooseFinal, drawAgain, sheetResults } from './job_sheet_run.js';
import { followModelNames } from './model_names.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';

const VIEW_KEY = 'anomalous_job_sheet_view';
const VIEWS = ['frames', 'finals', 'flat'];
const WORDS = 90;

const state = { id: '', rev: -1, data: null, request: null, view: readView(), host: null, finals: '', sheet: null, owner: null, wide: false };

function readView() {
    try {
        const kept = globalThis.localStorage?.getItem(VIEW_KEY);
        return VIEWS.includes(kept) ? kept : 'frames';
    } catch {
        return 'frames';
    }
}

const same = (a, b) => Boolean(a && b) && a.filename === b.filename && (a.subfolder || '') === (b.subfolder || '');
const picturesOf = frame => frame.rounds.flatMap(round => round.pictures);
const totalOf = (frame, key) => frame.rounds.reduce((sum, round) => sum + (round[key] || 0), 0);
const pickedOf = (frame, finals) => picturesOf(frame).find(picture => same(finals[String(frame.row)], picture));

/** An ended sheet in one line: how it ended, how many pictures there are, what failed. */
export function endedLine(sheet) {
    const gone = state.id === sheet.id && state.data ? state.data.frames.reduce((sum, frame) => sum + totalOf(frame, 'gone'), 0) : 0;
    const left = sheet.pictures - gone;
    const words = sheet.state === 'done' ? [t('jobSheetFinished')] : [t('jobSheetStopped'), t('jobSheetDone', { done: sheet.done, total: sheet.total })];
    words.push(gone && left <= 0 ? t('jobSheetAllGone') : t('jobSheetPictures', { count: left }));
    if (sheet.failed) words.push(t('jobSheetFailed', { count: sheet.failed }));
    return words.join(' · ');
}

/** A picture as the image workbench takes it. */
function item(picture, frame) {
    const query = new URLSearchParams({ filename: picture.filename, subfolder: picture.subfolder || '', type: picture.folder || 'output' });
    return { filename: picture.filename, subfolder: picture.subfolder || '', url: api.apiURL(`/view?${query}`),
        sourceImage: { type: 'output', filename: picture.filename, subfolder: picture.subfolder || '' }, frame };
}

async function openWorkbench(items, index) {
    const { showImageWorkbench } = await import('./ui_gallery_detail.js');
    await showImageWorkbench(state.owner, items[index].sourceImage, items[index].url, { items, currentIndex: index });
}

/** A picture's card: the gallery thumbnail (opens the workbench on `items` at `at`) and its star. */
function card(picture, frame, items, at) {
    const box = el('article', 'amb-history-card anomalous-js-picture');
    const open = button('amb-history-picture', '', () => void openWorkbench(items, at), t('galleryOpenPicture'));
    const img = el('img');
    img.src = outputThumbnail(picture);
    img.alt = picture.filename;
    img.loading = 'lazy';
    img.draggable = false;
    open.append(img);
    const chosen = same(state.data.finals[String(frame)], picture);
    const star = button(`anomalous-js-star${chosen ? ' is-on' : ''}`, chosen ? '★' : '☆',
        () => void chooseFinal(frame, chosen ? null : { filename: picture.filename, subfolder: picture.subfolder || '' }).catch(() => {}),
        t(chosen ? 'jobSheetFinalOff' : 'jobSheetFinalOn'));
    star.setAttribute('aria-pressed', String(chosen));
    box.classList.toggle('is-final', chosen);
    box.append(open, star);
    return box;
}

/** Keep its words: the prompts `frame`'s picked picture was made with, saved under the frame's words; none unpicked. */
function keepWords(frame) {
    const final = pickedOf(frame, state.data.finals);
    if (!final) return [];
    const sourceImage = { type: 'output', filename: final.filename, subfolder: final.subfolder || '' };
    return [button('anomalous-js-button', t('jobSheetKeepWords'), async () => {
        const { keepPictureAs } = await import('./ui_keep_menu.js');
        await keepPictureAs(state.owner, 'prompt', sourceImage, { name: frame.label || '' });
    }, t('jobSheetKeepWordsHint'))];
}

/** A frame's number and name, the whole of its words in the tooltip. */
function heading(frame, name) {
    const number = el('span', 'anomalous-js-result-number', frame.row + 1);
    number.title = t('jobSheetFrameNumber', { number: frame.row + 1 });
    const words = el('span', 'anomalous-js-result-words', short(name, WORDS));
    words.title = frame.label || name;
    return [number, words];
}

/** A frame with nothing to look at takes a line: its pictures are gone, or it made none (yet). */
function bareFrame(frame, name, going) {
    const gone = totalOf(frame, 'gone');
    const line = el('section', 'anomalous-js-result-frame is-bare');
    line.append(...heading(frame, name), el('span', 'anomalous-js-result-count', gone ? t('jobSheetGone', { count: gone }) : t('jobSheetNoPictures')));
    if (!gone && (frame.rounds.length || !going)) line.append(againButton(frame));
    return line;
}

const againButton = frame => button('anomalous-js-button', t('jobSheetDrawAgain'), () => void drawAgain(frame.row, 1).catch(() => {}), t('jobSheetDrawAgainHint'));

function framesView(names) {
    const { data, sheet } = state;
    const single = data.frames.length > 1 && sheet.rows.every(row => row.count === 1);
    const items = data.frames.flatMap(frame => picturesOf(frame).map(picture => item(picture, frame.row)));
    const list = el('div', `anomalous-js-result-list${single ? ' is-single' : ''}`);
    let at = 0;
    for (const frame of data.frames) {
        const pictures = picturesOf(frame);
        if (!pictures.length) {
            list.append(bareFrame(frame, names[frame.row], !['done', 'stopped'].includes(sheet.state)));
            continue;
        }
        const many = !single || pictures.length > 1;
        const section = el('section', `anomalous-js-result-frame${many ? ' is-many' : ''}`);
        const tools = el('div', 'anomalous-js-result-tools');
        tools.append(...keepWords(frame), againButton(frame));
        const grid = el('div', 'anomalous-js-result-grid');
        for (const picture of pictures) grid.append(card(picture, frame.row, items, at++));
        section.append(...heading(frame, names[frame.row]), ...(many ? [tools, grid] : [grid, tools]));
        for (const [key, words] of [['gone', 'jobSheetGone'], ['cut', 'jobSheetCut']]) {
            const count = totalOf(frame, key);
            if (count) section.append(el('p', 'anomalous-js-result-empty', t(words, { count })));
        }
        list.append(section);
    }
    return list;
}

function finalsView(names) {
    const chosen = state.data.frames.map(frame => ({ frame, picture: pickedOf(frame, state.data.finals) }));
    const items = chosen.filter(entry => entry.picture).map(entry => item(entry.picture, entry.frame.row));
    const grid = el('div', 'anomalous-js-result-grid');
    let at = 0;
    for (const { frame, picture } of chosen) {
        const cell = el('figure', 'anomalous-js-result-final');
        const caption = el('figcaption');
        caption.append(...heading(frame, names[frame.row]));
        cell.append(picture ? card(picture, frame.row, items, at++) : el('div', 'anomalous-js-result-missing', t('jobSheetNoFinal')), caption,
            ...(picture ? keepWords(frame) : []));
        grid.append(cell);
    }
    return grid;
}

function flatView() {
    const pictures = state.data.frames.flatMap(frame => picturesOf(frame).map(picture => ({ picture, row: frame.row })));
    const items = pictures.map(({ picture, row }) => item(picture, row));
    const grid = el('div', 'anomalous-js-result-grid');
    pictures.forEach(({ picture, row }, at) => grid.append(card(picture, row, items, at)));
    return grid;
}

/** The ways to look at them, when there are two or more: the picked ones once any is, all as one grid in Wide view. */
function viewBar(view, views, picked) {
    const bar = el('div', 'anomalous-js-result-bar');
    const switcher = el('div', 'anomalous-js-modes');
    switcher.setAttribute('role', 'radiogroup');
    for (const name of views) {
        const node = button(`anomalous-js-mode${view === name ? ' is-on' : ''}`, t(`jobSheetView_${name}`), () => {
            state.view = name;
            try { globalThis.localStorage?.setItem(VIEW_KEY, name); } catch { /* this page only */ }
            render();
        });
        node.setAttribute('role', 'radio');
        node.setAttribute('aria-checked', String(view === name));
        switcher.append(node);
    }
    bar.append(switcher, ...(picked ? [el('span', 'anomalous-js-result-count', t('jobSheetFinalsCount', { done: picked, total: state.data.frames.length }))] : []));
    return bar;
}

function render() {
    const { host, data, sheet, wide } = state;
    if (!host?.isConnected || !data) return;
    const names = frameNames(sheet.rows);
    const picked = data.frames.filter(frame => pickedOf(frame, data.finals)).length;
    const views = VIEWS.filter(view => (view === 'finals' ? picked : view === 'flat' ? wide : true));
    const view = views.includes(state.view) ? state.view : 'frames';
    if (!data.frames.some(frame => frame.rounds.length)) return void host.replaceChildren(el('p', 'anomalous-js-result-empty', t('jobSheetResultsEmpty')));
    host.replaceChildren(...(views.length > 1 ? [viewBar(view, views, picked)] : []),
        view === 'finals' ? finalsView(names) : view === 'flat' ? flatView() : framesView(names));
}

/** Draws `sheet`'s pictures into `host`, reading them again only when the sheet made more or `host` is a new one.
 * `owner`: AMB's window; `wide`: Wide view; `onRead()` once they are read (endedLine then knows what is gone). */
export function drawResults(host, sheet, { owner, wide, onRead }) {
    const finals = JSON.stringify(sheet.finals || {});
    const moved = host !== state.host;
    const fresh = moved || sheet.id !== state.id || sheet.made_rev !== state.rev;
    const other = sheet.id !== state.id;
    const picks = finals !== state.finals;
    if (other) state.data = null;
    Object.assign(state, { host, sheet, owner, wide, finals, id: sheet.id, rev: sheet.made_rev });
    if (state.data) state.data = { ...state.data, finals: sheet.finals || {} };
    if (moved) followModelNames(host, render);
    readModelNames(sheet.rows, render);
    if (state.data && (moved || picks)) render();
    if (!fresh) return;
    state.request?.abort();
    const request = new AbortController();
    state.request = request;
    if (!state.data) host.replaceChildren(el('p', 'anomalous-js-result-empty', t('loading')));
    sheetResults(request.signal).then((data) => {
        if (request.signal.aborted || !data) return;
        state.data = data;
        render();
        onRead();
    }).catch((error) => {
        if (request.signal.aborted || !host.isConnected) return;
        state.rev = -1; // read again with the next word
        host.replaceChildren(el('p', 'anomalous-js-result-empty', t('jobSheetResultsError', { why: String(error.message || error).slice(0, 200) })));
    });
}

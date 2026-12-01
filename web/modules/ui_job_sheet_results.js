/**
 * What a job sheet made, in its panel (ui_job_sheet.js), read apart from the sheet's word (job_sheet_run.js
 * sheetResults, again only when it made more). Three views: by frame (a frame a line: its number and words, then
 * every picture of its rounds in a row, with Draw again for one more round), the chosen pictures only (one per
 * frame, to read the whole storyboard through), and every picture as one grid. A star on a picture makes it the
 * frame's chosen one (job_sheets.py keeps it), and Keep its words saves the prompts that picture was made with
 * among the saved prompts, named after the frame (ui_keep_menu.js keepPictureAs, as the gallery's Keep does).
 * Pictures are the gallery's thumbnails (ui_kept_toast.js outputThumbnail, the model outputs' card look); a press
 * opens the gallery's image workbench (ui_gallery_detail.js) on the pictures of that view, to move through them
 * with their parameters.
 */

import { api } from '../../../scripts/api.js';
import { chooseFinal, drawAgain, sheetResults } from './job_sheet_run.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { translate as t } from './locales.js';

const VIEW_KEY = 'anomalous_job_sheet_view';
const VIEWS = ['frames', 'finals', 'flat'];
const WORDS = 90;

const state = { id: '', rev: -1, data: null, request: null, view: readView(), host: null, finals: '' };

function readView() {
    try {
        const kept = globalThis.localStorage?.getItem(VIEW_KEY);
        return VIEWS.includes(kept) ? kept : 'frames';
    } catch {
        return 'frames';
    }
}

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

const same = (a, b) => Boolean(a && b) && a.filename === b.filename && (a.subfolder || '') === (b.subfolder || '');
const short = text => (text.length > WORDS ? `${text.slice(0, WORDS)}…` : text);

/** A picture as the image workbench takes it. */
function item(picture, frame) {
    const query = new URLSearchParams({ filename: picture.filename, subfolder: picture.subfolder || '', type: picture.folder || 'output' });
    return { filename: picture.filename, subfolder: picture.subfolder || '', url: api.apiURL(`/view?${query}`),
        sourceImage: { type: 'output', filename: picture.filename, subfolder: picture.subfolder || '' }, frame };
}

async function openWorkbench(owner, items, index) {
    const { showImageWorkbench } = await import('./ui_gallery_detail.js');
    await showImageWorkbench(owner, items[index].sourceImage, items[index].url, { items, currentIndex: index });
}

/** A picture's card: the gallery thumbnail (opens the workbench) and its star. */
function card(owner, picture, frame, finals, items, at) {
    const box = el('article', 'amb-history-card anomalous-js-picture');
    const open = button('amb-history-picture', '', () => void openWorkbench(owner, items, at), t('galleryOpenPicture'));
    const img = el('img');
    img.src = outputThumbnail(picture);
    img.alt = picture.filename;
    img.loading = 'lazy';
    img.draggable = false;
    open.append(img);
    const chosen = same(finals[String(frame)], picture);
    const star = button(`anomalous-js-star${chosen ? ' is-on' : ''}`, chosen ? '★' : '☆',
        () => void chooseFinal(frame, chosen ? null : { filename: picture.filename, subfolder: picture.subfolder || '' }).catch(() => {}),
        t(chosen ? 'jobSheetFinalOff' : 'jobSheetFinalOn'));
    star.setAttribute('aria-pressed', String(chosen));
    box.classList.toggle('is-final', chosen);
    box.append(open, star);
    return box;
}

const picturesOf = frame => frame.rounds.flatMap(round => round.pictures);

/** Keep its words: the prompts `frame`'s chosen picture was made with, saved under the frame's words; none unchosen. */
function keepWords(owner, frame, finals) {
    const final = finals[String(frame.row)];
    if (!final) return [];
    const sourceImage = { type: 'output', filename: final.filename, subfolder: final.subfolder || '' };
    return [button('anomalous-js-button', t('jobSheetKeepWords'), async () => {
        const { keepPictureAs } = await import('./ui_keep_menu.js');
        await keepPictureAs(owner, 'prompt', sourceImage, { name: frame.label || '' });
    }, t('jobSheetKeepWordsHint'))];
}

function framesView(owner, data) {
    const items = data.frames.flatMap(frame => picturesOf(frame).map(picture => item(picture, frame.row)));
    let at = 0;
    return data.frames.map((frame) => {
        const line = el('section', 'anomalous-js-result-frame');
        const head = el('div', 'anomalous-js-result-head');
        const cut = frame.rounds.reduce((sum, round) => sum + (round.cut || 0), 0);
        head.append(el('span', 'anomalous-js-frame-number', `#${frame.row + 1}`), el('span', 'anomalous-js-result-words', short(frame.label || t('jobSheetAsIs'))),
            el('span', 'anomalous-js-result-count', t('jobSheetRounds', { count: frame.rounds.length })),
            ...keepWords(owner, frame, data.finals),
            button('anomalous-js-button', t('jobSheetDrawAgain'), () => void drawAgain(frame.row, 1).catch(() => {}), t('jobSheetDrawAgainHint')));
        const strip = el('div', 'anomalous-js-result-strip');
        const pictures = picturesOf(frame);
        if (!pictures.length) strip.append(el('p', 'anomalous-js-result-empty', t('jobSheetNoPictures')));
        for (const picture of pictures) strip.append(card(owner, picture, frame.row, data.finals, items, at++));
        line.append(head, strip);
        if (cut) line.append(el('p', 'anomalous-js-result-empty', t('jobSheetCut', { count: cut })));
        line.title = frame.label || '';
        return line;
    });
}

function finalsView(owner, data) {
    const chosen = data.frames.map(frame => ({ frame, picture: picturesOf(frame).find(picture => same(data.finals[String(frame.row)], picture)) }));
    const items = chosen.filter(entry => entry.picture).map(entry => item(entry.picture, entry.frame.row));
    const grid = el('div', 'anomalous-js-result-finals');
    let at = 0;
    for (const { frame, picture } of chosen) {
        const cell = el('figure', 'anomalous-js-result-final');
        if (picture) cell.append(card(owner, picture, frame.row, data.finals, items, at++));
        else cell.append(el('div', 'anomalous-js-result-missing', t('jobSheetNoFinal')));
        cell.append(el('figcaption', '', `#${frame.row + 1} ${short(frame.label || '')}`), ...(picture ? keepWords(owner, frame, data.finals) : []));
        grid.append(cell);
    }
    return [grid];
}

function flatView(owner, data) {
    const pictures = data.frames.flatMap(frame => picturesOf(frame).map(picture => ({ picture, row: frame.row })));
    const items = pictures.map(({ picture, row }) => item(picture, row));
    const grid = el('div', 'anomalous-js-result-grid');
    pictures.forEach(({ picture, row }, at) => grid.append(card(owner, picture, row, data.finals, items, at)));
    return [grid];
}

function render(owner) {
    const { host, data } = state;
    if (!host?.isConnected || !data) return;
    const bar = el('div', 'anomalous-js-result-bar');
    const switcher = el('div', 'anomalous-js-modes');
    switcher.setAttribute('role', 'radiogroup');
    for (const view of VIEWS) {
        const node = button(`anomalous-js-mode${state.view === view ? ' is-on' : ''}`, t(`jobSheetView_${view}`), () => {
            state.view = view;
            try { globalThis.localStorage?.setItem(VIEW_KEY, view); } catch { /* this page only */ }
            render(owner);
        });
        node.setAttribute('role', 'radio');
        node.setAttribute('aria-checked', String(state.view === view));
        switcher.append(node);
    }
    const chosen = data.frames.filter(frame => data.finals[String(frame.row)]).length;
    bar.append(switcher, el('span', 'anomalous-js-result-count', t('jobSheetFinalsCount', { done: chosen, total: data.frames.length })));
    const any = data.frames.some(frame => picturesOf(frame).length);
    const body = !any ? [el('p', 'anomalous-js-result-empty', t('jobSheetResultsEmpty'))]
        : state.view === 'finals' ? finalsView(owner, data) : state.view === 'flat' ? flatView(owner, data) : framesView(owner, data);
    const scroll = host.scrollTop;
    host.replaceChildren(bar, ...body);
    host.scrollTop = scroll;
}

/** Draws `sheet`'s pictures into `host`, reading them again only when the sheet made more; `owner`: AMB's window. */
export function drawResults(host, sheet, owner) {
    const finals = JSON.stringify(sheet.finals || {});
    const fresh = sheet.id !== state.id || sheet.made_rev !== state.rev;
    const moved = host !== state.host;
    state.host = host;
    if (!fresh) {
        if (state.data && (moved || finals !== state.finals)) {
            state.finals = finals;
            state.data = { ...state.data, finals: sheet.finals || {} };
            render(owner);
        }
        return;
    }
    if (sheet.id !== state.id) state.data = null;
    state.id = sheet.id;
    state.rev = sheet.made_rev;
    state.finals = finals;
    state.request?.abort();
    const request = new AbortController();
    state.request = request;
    if (!state.data) host.replaceChildren(el('p', 'anomalous-js-result-empty', t('loading')));
    sheetResults(request.signal).then((data) => {
        if (request.signal.aborted || !data) return;
        state.data = data;
        render(owner);
    }).catch((error) => {
        if (request.signal.aborted || !host.isConnected) return;
        state.rev = -1; // read again with the next word
        host.replaceChildren(el('p', 'anomalous-js-result-empty', t('jobSheetResultsError', { why: String(error.message || error).slice(0, 200) })));
    });
}

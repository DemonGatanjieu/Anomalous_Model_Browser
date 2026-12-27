/**
 * The job sheet editor's frames (分镜, ui_job_sheet_editor.js), a line each: its number and what it changes
 * (job_sheet_changes.js: the first against the canvas, the others against the first), its runs when it has its own.
 * The words are typed in Prompt Studio beside the sheet, so they are not written out here again. The frame worked on
 * (`draft.at`, pressed to be so) is open under its line: a row for each canvas box the sheet changes (`boxes()`),
 * named like the box ("正向 #6"), with its own words marked and the rest left out, or that it is as in the first
 * frame; pressing a row makes that box the one worked on (job_sheet_link.js; a canvas node picked does the same) and
 * opens AMB's Prompts page when it is not open. Its ⋯ moves it, gives it runs of its own, removes it. With no room
 * beside the sheet (a narrow window) the rows hold the words whole and turn into a text box where they stand, and ⋯
 * leads to Prompt Studio too. + adds a copy of the last frame; Paste many (`pasteButton`, for the sidebar's head)
 * makes frames of pasted lines (their words in the first box). The studio showing the frame, it and its box worked
 * on are marked in the job sheet's colour and brought into sight; what the studio writes shows at once. The frame's
 * `keep()` is what keeping it in the prompt library saves.
 */

import { MAX_COUNT, MAX_ROWS, bounded, promptsOf } from './job_sheet_plan.js';
import { frameChanges, nearOwn } from './job_sheet_changes.js';
import { mainWords, nextFrame } from './job_sheet_frames.js';
import { linkFrame, linkedBox, linkedFrame, onFrameLink, studioOnFrame, studioOpen, unlinkFrame } from './job_sheet_link.js';
import { short } from './job_sheet_names.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { translate as t } from './locales.js';
import { button, el, namedButton } from './ui_dom.js';

const LINE_CHARS = 160;
const positive = box => box.role === 'positive' || box.role === 'both';
/** Whether Prompt Studio has room beside the sheet (ui_job_sheet.js). */
const roomBeside = () => document.body.classList.contains('anomalous-sheet-room');

/**
 * The frames of `draft` (frames, at, count: the editor's, on the canvas, kept by `save()`). `boxes()` gives the
 * boxes the sheet changes that the canvas has ({key, role, text, …}), `boxName(box)` what a box is called;
 * `changed()` after a frame's words or runs change; `openStudio(force)` opens AMB's Prompts page; `noBoxes()` what to
 * say when the sheet changes none; `sheetName()` the workflow's name. Returns {node, pasteButton, draw(),
 * linkCurrent(), dispose()}.
 */
export function createFrameList({ draft, save, changed, openStudio, boxes, boxName, noBoxes, sheetName }) {
    const box = el('section', 'anomalous-js-section anomalous-js-frames-box');
    const list = el('ol', 'anomalous-js-frames');
    list.setAttribute('aria-label', t('jobSheetStripLabel'));
    const plus = button('anomalous-js-frame-add', t('jobSheetAddFrame'), () => {
        if (draft.frames.length >= MAX_ROWS) return;
        draft.frames.push(nextFrame(draft.frames));
        go(draft.frames.length - 1);
        changed();
        openStudio(false);
    });
    const links = new WeakMap(); // a frame -> its link, made once
    let lines = []; // each frame's {item, line, own (its words), runs}, as drawn now
    let fields = new Map(); // the open frame's boxes: key -> {field, show(change)}
    let marked = ''; // the frame's box last marked as the studio's, to bring a new one into sight
    const runsOf = () => bounded(draft.count, 1, MAX_COUNT, 1);

    /** Goes to frame `index`: the one worked on, so the one Prompt Studio edits. */
    function go(index) {
        if (index < 0 || index >= draft.frames.length) return;
        const keys = list.contains(document.activeElement);
        draft.at = index;
        save();
        draw();
        lines[index].item.scrollIntoView({ block: 'nearest' });
        if (keys) lines[index].line.focus({ preventScroll: true });
        linkFrame(linkOf(draft.frames[index]));
    }

    // --- many at once, pasted (each line the words of the first box) ---------------------------------------
    const paste = el('div', 'anomalous-js-paste');
    paste.hidden = true;
    const pasteText = el('textarea', 'anomalous-js-paste-text');
    pasteText.placeholder = t('jobSheetPlaceholder');
    pasteText.rows = 5;
    const blocks = el('label', 'anomalous-js-check');
    const blocksBox = el('input');
    blocksBox.type = 'checkbox';
    blocks.append(blocksBox, el('span', '', t('jobSheetBlocks')));
    const pasteIn = (replace) => {
        const texts = promptsOf(pasteText.value, blocksBox.checked);
        const first = boxes().find(positive) || boxes()[0];
        if (!texts.length || !first) return;
        const made = texts.map(text => ({ values: { [first.key]: text } }));
        const kept = draft.frames.filter(frame => mainWords(frame, boxes()));
        draft.frames = (replace ? made : [...kept, ...made]).slice(0, MAX_ROWS);
        pasteText.value = '';
        paste.hidden = true;
        go(replace ? 0 : Math.min(kept.length, draft.frames.length - 1));
        changed();
    };
    const pasteActions = el('div', 'anomalous-js-row');
    pasteActions.append(button('anomalous-js-button', t('jobSheetPasteReplace'), () => pasteIn(true)),
        button('anomalous-js-button', t('jobSheetPasteAppend'), () => pasteIn(false)));
    paste.append(pasteText, blocks, pasteActions);
    const pasteButton = button('anomalous-job-sheet-button', t('jobSheetPasteToggle'), () => {
        paste.hidden = !paste.hidden;
        if (!paste.hidden) {
            box.parentElement?.scrollTo?.({ top: 0 });
            pasteText.focus();
        }
    }, t('jobSheetPasteHint'));
    box.append(paste, list, plus);

    // --- the link to Prompt Studio ---------------------------------------------------------------------
    function linkOf(frame) {
        let link = links.get(frame);
        if (link) return link;
        link = {
            frame,
            number: () => draft.frames.indexOf(frame) + 1,
            /** The frame's boxes: {key, role, short (its name in the sheet), name (its node)}. */
            boxes: () => boxes().map(item => ({ key: item.key, role: item.role, short: boxName(item),
                name: `#${item.node} ${item.title}${item.name && item.name !== 'text' ? ` · ${item.name}` : ''}` })),
            read: key => String(frame.values?.[key] ?? ''),
            write(key, value) {
                (frame.values ||= {})[key] = value;
                save();
                say();
                changed();
            },
            /** What keeping the frame in the prompt library saves: its boxes with words ({role, text, label}, the
             * first positive and the first negative first), the name offered and the group (the workflow's name). */
            keep() {
                const shown = boxes().filter(item => String(frame.values?.[item.key] ?? '').trim());
                const main = shown.find(positive) || shown.find(item => item.role !== 'negative');
                const negative = shown.find(item => item.role === 'negative');
                const order = [main, negative, ...shown.filter(item => item !== main && item !== negative)].filter(Boolean);
                const group = sheetName();
                return {
                    cards: order.map(item => ({ role: item.role === 'negative' ? 'negative' : 'positive', text: frame.values[item.key].trim(), label: boxName(item) })),
                    name: t('jobSheetKeepName', { sheet: group || t('jobSheetTitle'), number: draft.frames.indexOf(frame) + 1 }),
                    group,
                };
            },
            /** Whether there is a frame `step` away (−1 before, 1 after). */
            can: step => draft.frames[draft.frames.indexOf(frame) + step] !== undefined,
            /** The frame `step` away takes the studio (and is the one shown). */
            step: step => go(draft.frames.indexOf(frame) + step),
        };
        links.set(frame, link);
        return link;
    }
    /** The frame the studio shows marked, and its box worked on (brought into sight when it is a new one). */
    function lit() {
        const on = studioOnFrame() && linkedFrame()?.frame === draft.frames[draft.at];
        const key = fields.has(linkedBox()) ? linkedBox() : [...fields.keys()][0] || '';
        lines[draft.at]?.item.classList.toggle('is-linked', on);
        for (const [fieldKey, { field }] of fields) field.classList.toggle('is-studio-box', on && fieldKey === key);
        const mark = on ? `${draft.at}:${key}` : '';
        if (on && mark !== marked) fields.get(key)?.field.scrollIntoView({ block: 'nearest' });
        marked = mark;
    }
    const stopLighting = onFrameLink(lit);

    // --- a frame's line, and the open one's boxes ----------------------------------------------------------
    /** What a box is called in a line: its role, its node's number too when the sheet changes two of them. */
    const tagOf = item => (boxes().filter(other => other.role === item.role).length > 1 ? boxName(item) : t(`jobSheetRole_${item.role || 'text'}`));

    /** Frame `at` in a line: what it changes, its main box's first. */
    function lineOf(change, at) {
        if (change.skipped) return t('jobSheetFrameSkipped');
        if (change.same) return t(at ? 'jobSheetFrameSame' : 'jobSheetAsIs');
        const main = change.boxes.find(item => positive(item.box)) || change.boxes[0];
        return [main, ...change.boxes.filter(item => item !== main)].filter(item => !item.same).map((item) => {
            const said = item.added.join(', ')
                || (item.removed.length ? t('jobSheetFrameWithout', { words: item.removed.join(', ') }) : t('jobSheetFrameReordered'));
            return item === main ? said : `${tagOf(item.box)} ${said}`;
        }).join(' · ');
    }

    /** A box's words in short: a frame's own marked among their neighbours, what it lacks after them. */
    function shownWords(item, at, whole) {
        if (item.same && at) return [t('jobSheetFrameSame')];
        if (item.same || !item.shared) return [whole];
        const near = item.added.length ? nearOwn(item.pieces) : [];
        const parts = near.flatMap((piece, index) => [index ? (piece && near[index - 1] && !near[index - 1].own ? ', ' : ' ') : '',
            piece?.own ? el('mark', '', piece.text) : piece?.text || '…']);
        if (item.removed.length) parts.push(el('span', 'anomalous-js-box-without', `${parts.length ? ' · ' : ''}${t('jobSheetFrameWithout', { words: item.removed.join(', ') })}`));
        return parts.length ? parts : [t('jobSheetFrameReordered')];
    }

    /** The open frame's row for a box, pressed to edit it in Prompt Studio beside the sheet (opened when it is not), or
     * right here with no room for it. Returns {field, show(change)}. */
    function boxRow(frame, item) {
        const field = el('div', `anomalous-js-field-box is-${item.role || 'text'}`);
        const words = el('div', 'anomalous-js-frame-text is-read');
        words.tabIndex = 0;
        words.setAttribute('role', 'button');
        words.title = t('jobSheetBoxPressHint');
        const whole = () => String(frame.values?.[item.key] ?? '');
        let editor = null;
        const show = (change) => {
            if (editor) {
                if (document.activeElement !== editor) editor.value = whole();
                return;
            }
            const empty = !whole().trim();
            words.replaceChildren(...(empty ? [t('jobSheetBoxPlaceholder')] : roomBeside() ? shownWords(change, draft.at, whole()) : [whole()]));
            words.classList.toggle('is-quiet', empty || (roomBeside() && change.same && draft.at > 0));
        };
        function editHere() {
            editor = el('textarea', 'anomalous-js-frame-text');
            editor.placeholder = t('jobSheetBoxPlaceholder');
            editor.setAttribute('aria-label', boxName(item));
            editor.value = whole();
            editor.oninput = () => {
                (frame.values ||= {})[item.key] = editor.value;
                save();
                changed();
                say();
            };
            editor.onblur = () => {
                editor.replaceWith(words);
                editor = null;
                say();
            };
            words.replaceWith(editor);
            editor.focus();
        }
        const press = () => {
            linkFrame(linkOf(frame), item.key);
            if (!roomBeside()) editHere();
            else if (!studioOpen()) openStudio(true);
        };
        words.onclick = press;
        words.onkeydown = (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            press();
        };
        field.append(el('span', 'anomalous-js-box-name', boxName(item)), words);
        return { field, show };
    }

    /** The frame's own runs, typed in its line (the sheet's count again: none of its own). */
    function editRuns(frame, slot) {
        const input = el('input', 'anomalous-js-runs-input');
        Object.assign(input, { type: 'number', min: 1, max: MAX_COUNT, step: 1, value: String(frame.count || runsOf()), title: t('jobSheetFrameRunsOwn') });
        input.setAttribute('aria-label', t('jobSheetFrameRuns'));
        const finish = () => {
            input.onblur = null;
            const value = bounded(input.value, 1, MAX_COUNT, runsOf());
            if (value === runsOf()) delete frame.count;
            else frame.count = value;
            save();
            say();
            changed();
        };
        input.onblur = finish;
        input.onkeydown = (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            finish();
        };
        slot.replaceChildren(input);
        input.focus();
        input.select();
    }

    function openMore(anchor, frame, at, slot) {
        const move = step => () => {
            const to = at + step;
            [draft.frames[at], draft.frames[to]] = [draft.frames[to], draft.frames[at]];
            go(to);
            changed();
        };
        const remove = () => {
            draft.frames.splice(at, 1);
            go(Math.min(at, draft.frames.length - 1));
            changed();
        };
        const studio = () => {
            linkFrame(linkOf(frame));
            openStudio(true);
        };
        openPopupMenu(anchor, [
            !roomBeside() && { label: t('jobSheetToStudio'), run: studio },
            at > 0 && { label: t('jobSheetFrameEarlier'), run: move(-1) },
            at < draft.frames.length - 1 && { label: t('jobSheetFrameLater'), run: move(1) },
            { label: t('jobSheetFrameRunsSet'), run: () => editRuns(frame, slot) },
            draft.frames.length > 1 && { label: t('jobSheetFrameRemove'), run: remove, danger: true },
        ].filter(Boolean));
    }

    function frameItem(frame, at) {
        const current = at === draft.at;
        const item = el('li', `anomalous-js-frame${current ? ' is-current' : ''}`);
        const head = el('div', 'anomalous-js-frame-head');
        const own = el('span', 'anomalous-js-frame-own');
        const line = button('anomalous-js-frame-line', '', () => {
            if (current) linkFrame(linkOf(frame));
            else go(at);
            openStudio(false);
        });
        line.setAttribute('aria-expanded', String(current));
        line.append(el('span', 'anomalous-js-frame-number', at + 1), own);
        const runs = el('span', 'anomalous-js-runs');
        head.append(line, runs);
        item.append(head);
        if (current) {
            const more = namedButton('anomalous-js-icon', '⋯', () => openMore(more, frame, at, runs), t('jobSheetFrameMore'));
            head.append(more);
            const words = el('div', 'anomalous-js-frame-words');
            const shown = boxes();
            if (!shown.length) words.append(el('p', 'anomalous-js-hint', noBoxes()));
            fields = new Map(shown.map(each => [each.key, boxRow(frame, each)]));
            words.append(...[...fields.values()].map(row => row.field));
            item.append(words);
        }
        return { item, line, own, runs };
    }

    /** Says again what every frame changes: a word written in the first changes what the others differ in. */
    function say() {
        const shown = boxes();
        frameChanges(draft.frames, shown).forEach((change, at) => {
            const drawn = lines[at];
            const frame = draft.frames[at];
            drawn.own.textContent = short(lineOf(change, at), LINE_CHARS);
            drawn.own.classList.toggle('is-quiet', change.skipped || (change.same && at > 0));
            drawn.line.title = short(mainWords(frame, shown), LINE_CHARS * 2);
            if (!drawn.runs.querySelector('input:focus')) drawn.runs.textContent = frame.count ? t('jobSheetFrameRunsTimes', { count: frame.count }) : '';
            if (at === draft.at) for (const item of change.boxes) fields.get(item.box.key)?.show(item);
        });
        plus.disabled = draft.frames.length >= MAX_ROWS;
    }

    function draw() {
        draft.at = bounded(draft.at, 0, draft.frames.length - 1, 0);
        marked = '';
        fields = new Map();
        lines = draft.frames.map(frameItem);
        list.replaceChildren(...lines.map(drawn => drawn.item));
        say();
        lit();
    }

    return {
        node: box,
        pasteButton,
        draw,
        /** The frame worked on goes to Prompt Studio (any other linked before lets go: pasted over or removed). */
        linkCurrent: () => linkFrame(linkOf(draft.frames[draft.at])),
        /** The editor goes: its frames leave Prompt Studio. */
        dispose() {
            stopLighting();
            unlinkFrame(link => links.get(link.frame) === link);
        },
    };
}

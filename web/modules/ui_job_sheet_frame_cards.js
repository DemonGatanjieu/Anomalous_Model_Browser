/**
 * The job sheet editor's frames (分镜, ui_job_sheet_editor.js), each as it will run: a field for every canvas box the
 * sheet changes (`boxes()`), named like the box ("正向 #6"), its words going into that box whole, an empty one keeping
 * the canvas's (job_sheet_frames.js). The row fixed at the editor's top holds the numbered tabs
 * (ui_job_sheet_frame_strip.js: go to a frame, + adds a copy of the last) and the way frames show: one at a time
 * (逐格, big) or every frame in a list (列表), remembered in this browser. The frame worked on (`draft.at`: the one
 * shown, or in the list the one last pressed) also has, under its fields, the canvas's other prompt boxes to take in
 * ("Every frame also changes": `choice.take(box)`), a field's × to let its box go (`choice.drop(key)`) and the boxes
 * gone from the canvas (`choice.forget(key)`); and at its foot Prompt Studio, its runs as a quiet ×n (pressed, this
 * frame gets its own), move and remove. Paste many (`pasteButton`, for the sidebar's head) makes frames of pasted
 * lines (their words in the first box). While the editor shows, its frame worked on is the one linked to Prompt
 * Studio (job_sheet_link.js); pressing a field makes its box the one worked on (the studio shows it, a canvas node
 * picked does the same) and opens AMB's Prompts page when there is room beside the sheet (`openStudio(false)`; the
 * Prompt Studio button opens it anyway). The studio showing it, the frame is outlined and its box worked on marked,
 * brought into sight; what the studio writes shows at once.
 */

import { MAX_COUNT, MAX_ROWS, bounded, promptsOf } from './job_sheet_plan.js';
import { mainWords, nextFrame } from './job_sheet_frames.js';
import { linkFrame, linkedBox, linkedFrame, onFrameLink, studioOnFrame, unlinkFrame } from './job_sheet_link.js';
import { createFrameStrip } from './ui_job_sheet_frame_strip.js';
import { translate as t } from './locales.js';

const VIEWS = ['tabs', 'list'];
const VIEW_KEY = 'anomalous_job_sheet_frames_view';
const positive = box => box.role === 'positive' || box.role === 'both';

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

function readView() {
    try {
        return globalThis.localStorage?.getItem(VIEW_KEY) === 'list' ? 'list' : 'tabs';
    } catch {
        return 'tabs';
    }
}

/**
 * The frames of `draft` (frames, at, count: the editor's, on the canvas, kept by `save()`). `boxes()` gives the
 * boxes the sheet changes that the canvas has ({key, role, …}), `boxName(box)` what a box is called; `choice` the
 * boxes to choose: {others() (the canvas's boxes not taken), missing() (keys gone from the canvas), take(box),
 * drop(key), forget(key)}; `changed()` after a frame's words or runs change; `openStudio(force)` opens AMB's Prompts
 * page. Returns {node, strip (the row for the editor's top), pasteButton, draw(), linkCurrent(), dispose()}.
 */
export function createFrameCards({ draft, save, changed, openStudio, boxes, boxName, choice }) {
    const box = el('section', 'anomalous-js-section anomalous-js-frames-box');
    const list = el('ol', 'anomalous-js-frames');
    const links = new WeakMap(); // a frame -> its link, made once
    const cards = new Map(); // a frame -> {item, fields: Map(key -> {field, text}), studio} as drawn now
    let view = readView();
    let marked = ''; // the frame's box last marked as the studio's, to bring a new one into sight
    const runsOf = () => bounded(draft.count, 1, MAX_COUNT, 1);
    const tabbed = () => view === 'tabs';
    const strip = createFrameStrip({ pick: index => go(index), add: () => addFrame() });
    const switcher = el('div', 'anomalous-js-modes anomalous-js-views');
    switcher.setAttribute('role', 'radiogroup');
    switcher.setAttribute('aria-label', t('jobSheetFrameViews'));
    const stripRow = el('div', 'anomalous-js-strip-row');
    stripRow.append(strip.node, switcher);

    /** Brings frame `at`'s card into sight: one at a time, the frames' top; in the list, the card at the top. */
    function reveal() {
        const scroller = box.parentElement;
        const card = list.children[tabbed() ? 0 : draft.at];
        if (!card || !scroller) return;
        if (tabbed()) scroller.scrollTop = 0;
        else scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
    }
    /** Goes to frame `index` (a tab, ‹ ›): the one worked on, so the one Prompt Studio edits. */
    function go(index) {
        if (index < 0 || index >= draft.frames.length) return;
        draft.at = index;
        save();
        draw();
        reveal();
        linkFrame(linkOf(draft.frames[index]));
    }
    function addFrame() {
        if (draft.frames.length >= MAX_ROWS) return;
        draft.frames.push(nextFrame(draft.frames));
        go(draft.frames.length - 1);
        changed();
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
    box.append(paste, list);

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
                const field = cards.get(frame)?.fields.get(key);
                if (field) field.text.value = value;
                drawStrip();
                changed();
            },
            /** Its first positive box's words and its first negative box's, to keep as one prompt. */
            pair() {
                const shown = boxes();
                const of = item => (item ? String(frame.values?.[item.key] ?? '') : '');
                return { positive: of(shown.find(positive) || shown.find(item => item.role !== 'negative')), negative: of(shown.find(item => item.role === 'negative')) };
            },
            /** Whether there is a frame `step` away (−1 before, 1 after). */
            can: step => draft.frames[draft.frames.indexOf(frame) + step] !== undefined,
            /** The frame `step` away takes the studio (and is the one shown). */
            step: step => go(draft.frames.indexOf(frame) + step),
        };
        links.set(frame, link);
        return link;
    }
    /** The studio's frame outlined, its box worked on marked (brought into sight when it is a new one). */
    function lit() {
        const link = studioOnFrame() ? linkedFrame() : null;
        const keys = boxes().map(item => item.key);
        const key = keys.includes(linkedBox()) ? linkedBox() : keys[0] || '';
        for (const [frame, card] of cards) {
            const on = link?.frame === frame;
            card.item.classList.toggle('is-linked', on);
            card.studio?.classList.toggle('is-on', on);
            if (card.studio) card.studio.textContent = t(on ? 'jobSheetToStudioOn' : 'jobSheetToStudio');
            for (const [fieldKey, { field }] of card.fields) field.classList.toggle('is-studio-box', on && fieldKey === key);
            const mark = on ? `${draft.frames.indexOf(frame)}:${key}` : '';
            if (on && mark !== marked) {
                card.item.scrollIntoView({ block: 'nearest' }); // the whole frame when it fits, its head never cut
                card.fields.get(key)?.field.scrollIntoView({ block: 'nearest' });
            }
            if (on) marked = mark;
        }
        drawStrip();
    }
    const stopLighting = onFrameLink(lit);

    // --- a frame's card --------------------------------------------------------------------------------
    /** The frame's runs: a quiet ×n; pressed, a number field for this frame's own (the sheet's count again: none of its own). */
    function runsChip(frame) {
        const wrap = el('span', 'anomalous-js-runs');
        const showChip = () => {
            const own = Boolean(frame.count);
            wrap.replaceChildren(button(`anomalous-js-runs-chip${own ? ' is-own' : ''}`, `×${frame.count || runsOf()}`, edit,
                t(own ? 'jobSheetFrameRunsOwn' : 'jobSheetFrameRunsHint', { count: runsOf() })));
        };
        function edit() {
            const input = el('input', 'anomalous-js-runs-input');
            Object.assign(input, { type: 'number', min: 1, max: MAX_COUNT, step: 1, value: String(frame.count || runsOf()) });
            input.setAttribute('aria-label', t('jobSheetFrameRuns'));
            let done = false;
            const finish = () => {
                if (done) return;
                done = true;
                const value = bounded(input.value, 1, MAX_COUNT, runsOf());
                if (value === runsOf()) delete frame.count;
                else frame.count = value;
                save();
                changed();
                showChip();
                drawStrip();
            };
            input.onblur = finish;
            input.onkeydown = (event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                finish();
            };
            wrap.replaceChildren(input);
            input.focus();
            input.select();
        }
        showChip();
        return wrap;
    }

    /** The boxes chosen for every frame, under the frame worked on: the canvas's others to take in, the gone ones. */
    function alsoRow() {
        const others = choice.others();
        const gone = choice.missing();
        if (!others.length && !gone.length) return null;
        const row = el('div', 'anomalous-js-also');
        row.append(el('span', 'anomalous-js-label', t('jobSheetBoxesAlso')));
        for (const item of others) {
            row.append(button(`anomalous-js-box-add is-${item.role || 'text'}`, `+ ${boxName(item)}`, () => choice.take(item),
                t('jobSheetBoxAddHint', { box: `#${item.node} ${item.title}`, words: item.text.trim().slice(0, 80) || t('jobSheetFrameEmpty') })));
        }
        for (const key of gone) {
            row.append(button('anomalous-js-box-add is-missing', t('jobSheetBoxMissing', { box: `#${key.split(':')[0]}` }),
                () => choice.forget(key), t('jobSheetBoxMissingHint')));
        }
        return row;
    }

    function frameCard(frame, at) {
        const one = tabbed();
        const current = at === draft.at;
        const item = el('li', `anomalous-js-frame${current ? ' is-current' : ''}`);
        // In the list the frame pressed becomes the one worked on: its tools show, the others' hide (nothing drawn
        // again, so the field pressed keeps the keys).
        const workOn = (key) => {
            if (!one && draft.at !== at) {
                draft.at = at;
                save();
                for (const [other, card] of cards) card.item.classList.toggle('is-current', other === frame);
            }
            linkFrame(linkOf(frame), key);
            openStudio(false);
        };
        if (!one) item.append(el('span', 'anomalous-js-frame-number', `#${at + 1}`));

        const words = el('div', 'anomalous-js-frame-words');
        const fields = new Map();
        const shown = boxes();
        if (!shown.length) words.append(el('p', 'anomalous-js-hint', t(choice.others().length ? 'jobSheetNoBoxesChosen' : 'jobSheetNoBox')));
        for (const box of shown) {
            const field = el('div', `anomalous-js-field-box is-${box.role || 'text'}`);
            const name = el('div', 'anomalous-js-box-name');
            name.append(el('span', '', boxName(box)),
                button('anomalous-js-box-drop', '×', () => choice.drop(box.key), t('jobSheetBoxDropHint', { box: boxName(box) })));
            const text = el('textarea', 'anomalous-js-frame-text');
            text.rows = box.role === 'negative' || !one ? 1 : 3;
            text.placeholder = t('jobSheetBoxPlaceholder');
            text.setAttribute('aria-label', boxName(box));
            text.value = String(frame.values?.[box.key] ?? '');
            text.oninput = () => {
                (frame.values ||= {})[box.key] = text.value;
                save();
                changed();
                drawStrip();
            };
            text.addEventListener('focus', () => workOn(box.key));
            text.addEventListener('pointerdown', () => workOn(box.key));
            field.append(name, text);
            fields.set(box.key, { field, text });
            words.append(field);
        }
        item.append(words);
        const also = alsoRow();
        if (also) item.append(also);
        const studio = button('anomalous-js-chip is-studio', t('jobSheetToStudio'), () => {
            linkFrame(linkOf(frame));
            openStudio(true);
        }, t('jobSheetToStudioHint'));
        const move = (step) => {
            const to = at + step;
            if (to < 0 || to >= draft.frames.length) return;
            [draft.frames[at], draft.frames[to]] = [draft.frames[to], draft.frames[at]];
            go(to);
            changed();
        };
        const foot = el('div', 'anomalous-js-frame-foot');
        foot.append(studio, el('span', 'anomalous-js-grow'), runsChip(frame),
            button('anomalous-js-icon', one ? '←' : '↑', () => move(-1), t(one ? 'jobSheetFrameEarlier' : 'jobSheetFrameUp')),
            button('anomalous-js-icon', one ? '→' : '↓', () => move(1), t(one ? 'jobSheetFrameLater' : 'jobSheetFrameDown')),
            button('anomalous-js-icon is-danger', '×', () => {
                draft.frames.splice(at, 1);
                if (!draft.frames.length) draft.frames.push({ values: {} });
                go(Math.min(at, draft.frames.length - 1));
                changed();
            }, t('jobSheetFrameRemove')));
        item.append(foot);
        cards.set(frame, { item, fields, studio });
        return item;
    }

    function drawStrip() {
        const shown = boxes();
        strip.draw({ frames: draft.frames, at: draft.at, linked: studioOnFrame() ? linkedFrame()?.frame : null,
            full: draft.frames.length >= MAX_ROWS, wordsOf: frame => mainWords(frame, shown) });
    }

    function draw() {
        draft.at = bounded(draft.at, 0, draft.frames.length - 1, 0);
        const one = tabbed();
        box.classList.toggle('is-one', one);
        switcher.replaceChildren(...VIEWS.map((name) => {
            const on = name === view;
            const node = button(`anomalous-js-mode${on ? ' is-on' : ''}`, t(`jobSheetFrameView_${name}`), () => {
                if (on) return;
                view = name;
                try { globalThis.localStorage?.setItem(VIEW_KEY, name); } catch { /* this page only */ }
                draw();
                reveal();
            }, t(`jobSheetFrameViewHint_${name}`));
            node.setAttribute('role', 'radio');
            node.setAttribute('aria-checked', String(on));
            return node;
        }));
        cards.clear();
        marked = '';
        list.replaceChildren(...(one ? [frameCard(draft.frames[draft.at], draft.at)] : draft.frames.map(frameCard)));
        lit();
    }

    return {
        node: box,
        strip: stripRow,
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

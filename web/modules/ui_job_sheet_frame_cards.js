/**
 * The job sheet editor's frames (分镜, ui_job_sheet_editor.js), each as it will run: its words go into the canvas's
 * positive box whole, its negative (when it has one) into the negative boxes (job_sheet_frames.js). The numbered
 * tabs fixed at the editor's top (ui_job_sheet_frame_strip.js) go to a frame and add one, a copy of the last to
 * change; below, one frame at a time (逐格, big) or every frame in a list (列表), the way remembered in this browser.
 * A frame's card: its number, its runs as a quiet ×n (the sheet's own count; pressed, this frame gets its own),
 * move / remove; its words and, once it has one (in Wide view always, beside the words), its own negative; Prompt
 * Studio and + Its own negative, on the frame worked on (`draft.at`: the one shown, or in the list the one last
 * pressed; the others show only their words, so more fit). Paste many beside the title makes frames of pasted lines.
 * Pressing or typing in a frame links it to Prompt Studio (job_sheet_link.js) and opens AMB's Prompts page when there
 * is room beside the sheet (`openStudio(false)`; its Prompt Studio button opens it anyway): while the studio is open
 * the linked frame is outlined and says so, what the studio writes shows in the frame at once, the studio's ‹ › step
 * through the frames, and a frame gone to (a tab, ‹ ›) is the one it edits.
 */

import { MAX_COUNT, MAX_ROWS, bounded, promptsOf } from './job_sheet_plan.js';
import { nextFrame } from './job_sheet_frames.js';
import { linkFrame, linkedFrame, onFrameLink, studioOpen, unlinkFrame } from './job_sheet_link.js';
import { createFrameStrip } from './ui_job_sheet_frame_strip.js';
import { translate as t } from './locales.js';

const VIEWS = ['tabs', 'list'];
const VIEW_KEY = 'anomalous_job_sheet_frames_view';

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
 * The frames of `draft` (frames, at, count: the editor's, on the canvas, kept by `save()`). `changed()` after a
 * frame's words or runs change; `openStudio(force)` opens AMB's Prompts page. Returns {node, strip (the tabs, for
 * the editor's top), draw(), linkCurrent(), dispose()}.
 */
export function createFrameCards({ draft, save, changed, openStudio }) {
    const box = el('section', 'anomalous-js-section anomalous-js-frames-box');
    const head = el('div', 'anomalous-js-frames-head');
    const title = el('h3', 'anomalous-js-heading');
    const switcher = el('div', 'anomalous-js-modes anomalous-js-views');
    switcher.setAttribute('role', 'radiogroup');
    switcher.setAttribute('aria-label', t('jobSheetFrameViews'));
    const list = el('ol', 'anomalous-js-frames');
    const links = new WeakMap(); // a frame -> its link, made once
    const cards = new Map(); // a frame -> {item, text, negative, addNegative} as drawn now
    let view = readView();
    const runsOf = () => bounded(draft.count, 1, MAX_COUNT, 1);
    const tabbed = () => view === 'tabs';
    const strip = createFrameStrip({ pick: index => go(index), add: () => addFrame() });

    /** Brings frame `at`'s card to the top of what scrolls, its head in sight (never under the tabs). */
    function reveal() {
        const card = list.children[tabbed() ? 0 : draft.at];
        const scroller = box.parentElement;
        if (!card || !scroller) return;
        scroller.scrollTop += card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
    }
    /** Goes to frame `index` (a tab, ‹ ›); Prompt Studio open, it edits that frame from now on. */
    function go(index) {
        if (index < 0 || index >= draft.frames.length) return;
        draft.at = index;
        save();
        draw();
        reveal();
        if (studioOpen()) linkFrame(linkOf(draft.frames[index]));
    }
    function addFrame() {
        if (draft.frames.length >= MAX_ROWS) return;
        draft.frames.push(nextFrame(draft.frames));
        go(draft.frames.length - 1);
        changed();
    }

    // --- many at once, pasted ----------------------------------------------------------------------------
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
        if (!texts.length) return;
        const kept = draft.frames.filter(frame => String(frame.text || '').trim());
        draft.frames = (replace ? texts.map(text => ({ text })) : [...kept, ...texts.map(text => ({ text }))]).slice(0, MAX_ROWS);
        pasteText.value = '';
        paste.hidden = true;
        go(replace ? 0 : Math.min(kept.length, draft.frames.length - 1));
        changed();
    };
    const pasteActions = el('div', 'anomalous-js-row');
    pasteActions.append(button('anomalous-js-button', t('jobSheetPasteReplace'), () => pasteIn(true)),
        button('anomalous-js-button', t('jobSheetPasteAppend'), () => pasteIn(false)));
    paste.append(pasteText, blocks, pasteActions);
    head.append(title, switcher, button('anomalous-js-button', t('jobSheetPasteToggle'), () => {
        paste.hidden = !paste.hidden;
        if (!paste.hidden) pasteText.focus();
    }));
    box.append(head, paste, list);

    // --- the link to Prompt Studio ---------------------------------------------------------------------
    function linkOf(frame) {
        let link = links.get(frame);
        if (link) return link;
        link = {
            frame,
            label: () => t('promptStudioEditingFrame', { number: draft.frames.indexOf(frame) + 1 }),
            read: role => String((role === 'negative' ? frame.negative : frame.text) || ''),
            write(role, value) {
                if (role === 'negative') frame.negative = value || undefined;
                else frame.text = value;
                save();
                const card = cards.get(frame);
                if (card && role === 'negative') {
                    card.negative.value = value;
                    card.negative.hidden = !value;
                    card.addNegative.hidden = Boolean(value);
                } else if (card) card.text.value = value;
                drawStrip();
                changed();
            },
            /** Whether there is a frame `step` away (−1 before, 1 after). */
            can: step => draft.frames[draft.frames.indexOf(frame) + step] !== undefined,
            /** The frame `step` away takes the studio (and is the one shown). */
            step: step => go(draft.frames.indexOf(frame) + step),
        };
        links.set(frame, link);
        return link;
    }
    function lit() {
        const link = studioOpen() ? linkedFrame() : null;
        for (const [frame, card] of cards) card.item.classList.toggle('is-linked', link?.frame === frame);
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

    /** In the list, the frame pressed is the one worked on: its tools show, the others' hide (nothing drawn again). */
    function workOn(at) {
        if (draft.at === at) return;
        draft.at = at;
        save();
        for (const [frame, card] of cards) card.item.classList.toggle('is-current', draft.frames.indexOf(frame) === at);
        drawStrip();
    }

    function frameCard(frame, at) {
        const one = tabbed();
        const item = el('li', `anomalous-js-frame${at === draft.at ? ' is-current' : ''}`);
        const link = () => {
            linkFrame(linkOf(frame));
            if (!one) workOn(at);
            openStudio(false);
        };
        const move = (step) => {
            const to = at + step;
            if (to < 0 || to >= draft.frames.length) return;
            [draft.frames[at], draft.frames[to]] = [draft.frames[to], draft.frames[at]];
            go(to);
            changed();
        };
        const top = el('div', 'anomalous-js-frame-head');
        top.append(el('span', 'anomalous-js-frame-number', `#${at + 1}`), runsChip(frame),
            el('span', 'anomalous-js-frame-linked', t('jobSheetFrameLinked')));
        const moves = el('div', 'anomalous-js-frame-moves');
        moves.append(button('anomalous-js-icon', one ? '←' : '↑', () => move(-1), t(one ? 'jobSheetFrameEarlier' : 'jobSheetFrameUp')),
            button('anomalous-js-icon', one ? '→' : '↓', () => move(1), t(one ? 'jobSheetFrameLater' : 'jobSheetFrameDown')),
            button('anomalous-js-icon is-danger', '×', () => {
                unlinkFrame(linkOf(frame));
                draft.frames.splice(at, 1);
                if (!draft.frames.length) draft.frames.push({ text: '' });
                go(Math.min(at, draft.frames.length - 1));
                changed();
            }, t('jobSheetFrameRemove')));

        const text = el('textarea', 'anomalous-js-frame-text');
        text.rows = one ? 6 : 2;
        text.placeholder = t('jobSheetFramePlaceholder');
        text.value = frame.text || '';
        text.oninput = () => {
            frame.text = text.value;
            save();
            changed();
            drawStrip();
        };
        const negative = el('textarea', 'anomalous-js-frame-negative');
        negative.rows = 1;
        negative.placeholder = t('jobSheetFrameNegativePlaceholder');
        negative.value = frame.negative || '';
        negative.hidden = !frame.negative;
        const addNegative = button('anomalous-js-chip is-negative', t('jobSheetFrameNegative'), () => {
            negative.hidden = false;
            addNegative.hidden = true;
            negative.focus();
        });
        addNegative.hidden = Boolean(frame.negative);
        negative.oninput = () => {
            frame.negative = negative.value || undefined;
            if (negative.value) { // typed in Wide view, where it shows anyway: it stays in sight in the sidebar too
                negative.hidden = false;
                addNegative.hidden = true;
            }
            save();
            changed();
        };
        for (const field of [text, negative]) {
            field.addEventListener('focus', link);
            field.addEventListener('pointerdown', link);
        }
        const words = el('div', 'anomalous-js-frame-words');
        words.append(text, negative);
        const studio = button('anomalous-js-chip is-studio', t('jobSheetToStudio'), () => {
            linkFrame(linkOf(frame));
            if (!one) workOn(at);
            openStudio(true);
        }, t('jobSheetToStudioHint'));
        const foot = el('div', 'anomalous-js-frame-foot');
        foot.append(studio, addNegative);
        item.append(top, foot, moves, words);
        cards.set(frame, { item, text, negative, addNegative });
        return item;
    }

    function drawStrip() {
        strip.draw({ frames: draft.frames, at: draft.at, linked: studioOpen() ? linkedFrame()?.frame : null, full: draft.frames.length >= MAX_ROWS });
    }

    function draw() {
        unlinkFrame(link => links.get(link.frame) === link && !draft.frames.includes(link.frame)); // pasted over or removed
        draft.at = bounded(draft.at, 0, draft.frames.length - 1, 0);
        const one = tabbed();
        box.classList.toggle('is-one', one);
        title.textContent = t('jobSheetFramesTitleAt', { count: draft.frames.length, number: draft.at + 1 });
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
        list.replaceChildren(...(one ? [frameCard(draft.frames[draft.at], draft.at)] : draft.frames.map(frameCard)));
        lit();
    }

    return {
        node: box,
        strip: strip.node,
        draw,
        /** The frame worked on goes to Prompt Studio. */
        linkCurrent: () => linkFrame(linkOf(draft.frames[draft.at])),
        /** The editor goes: its frames leave Prompt Studio. */
        dispose() {
            stopLighting();
            unlinkFrame(link => links.get(link.frame) === link);
        },
    };
}

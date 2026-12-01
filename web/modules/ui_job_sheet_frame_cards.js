/**
 * The job sheet editor's frames (分镜, ui_job_sheet_editor.js), shown one at a time (逐格: a strip of numbered tabs
 * fixed at the editor's top, ui_job_sheet_frame_strip.js, and the frame below, big) or as a list to scroll (列表);
 * the way is remembered with the draft, and so is the frame worked on (`at`: the one shown, or in the list the one
 * last pressed). A frame's card: its number, its runs as a quiet ×n (the sheet's own count; pressed, this frame gets
 * its own), move / remove; its words and, once it has one (in Wide view always, beside the words), its own negative;
 * on the frame worked on, Take a saved prompt, Prompt Studio and + Its own negative (in the list the others show only
 * their words, so more of them fit). Below the frames: + Add a frame, frames from saved prompts (one for each pick)
 * and Paste many (a line or a block each).
 * Pressing or typing in a frame's words or negative links it to Prompt Studio (job_sheet_link.js), and its
 * Prompt Studio button also opens AMB's Prompts page (`openStudio`): while the studio is open the linked frame
 * is outlined and says so, what the studio writes shows in the frame at once, and the studio's ‹ › step through
 * the frames (one at a time, the strip follows). Showing another frame there while the studio is open links it.
 */

import { MAX_COUNT, MAX_ROWS, bounded, promptsOf } from './job_sheet_plan.js';
import { linkFrame, linkedFrame, onFrameLink, studioOpen, unlinkFrame } from './job_sheet_link.js';
import { createFrameStrip } from './ui_job_sheet_frame_strip.js';
import { translate as t } from './locales.js';

export const FRAME_VIEWS = Object.freeze(['tabs', 'list']);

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

/**
 * The frames of `draft` (frames, at, view, count, mode, paste, blocks: the editor's, kept by `save()`). `changed()`
 * after a frame's words or runs change; `takeInto(frame, entry)` puts a saved prompt into a frame and says how many
 * tags were left out; `pickFor(from, use, useLabel)` opens the saved prompts' window; `openStudio()` AMB's Prompts
 * page. Returns {node, strip (the tabs, for the editor's top), draw(), dispose()}.
 */
export function createFrameCards({ draft, save, changed, takeInto, pickFor, openStudio }) {
    const box = el('section', 'anomalous-js-section anomalous-js-frames-box');
    const head = el('div', 'anomalous-js-frames-head');
    const title = el('h3', 'anomalous-js-heading');
    const switcher = el('div', 'anomalous-js-modes anomalous-js-views');
    switcher.setAttribute('role', 'radiogroup');
    switcher.setAttribute('aria-label', t('jobSheetFrameViews'));
    const list = el('ol', 'anomalous-js-frames');
    const links = new WeakMap(); // a frame -> its link, made once
    const cards = new Map(); // a frame -> {item, text, negative, addNegative} as drawn now
    const runsOf = () => bounded(draft.count, 1, MAX_COUNT, 1);
    const tabbed = () => draft.view !== 'list';
    const strip = createFrameStrip({ pick: index => show(index), add: () => addFrame() });

    /** Shows frame `index` (one at a time); Prompt Studio open, it edits that frame from now on. */
    function show(index) {
        if (index < 0 || index >= draft.frames.length) return false;
        draft.at = index;
        save();
        draw();
        if (studioOpen()) linkFrame(linkOf(draft.frames[index]));
        return true;
    }
    function addFrame() {
        if (draft.frames.length >= MAX_ROWS) return;
        draft.frames.push({ text: '' });
        draft.at = draft.frames.length - 1;
        save();
        draw();
        changed();
        list.querySelector('.anomalous-js-frame:last-child textarea')?.focus();
    }

    // --- many at once: pasted, or from saved prompts ---------------------------------------------------
    const paste = el('div', 'anomalous-js-paste');
    paste.hidden = !draft.paste;
    const pasteText = el('textarea', 'anomalous-js-paste-text');
    pasteText.placeholder = t('jobSheetPlaceholder');
    pasteText.rows = 5;
    pasteText.value = draft.paste;
    pasteText.oninput = () => { draft.paste = pasteText.value; save(); };
    const blocks = el('label', 'anomalous-js-check');
    const blocksBox = el('input');
    blocksBox.type = 'checkbox';
    blocksBox.checked = draft.blocks;
    blocksBox.onchange = () => { draft.blocks = blocksBox.checked; save(); };
    blocks.append(blocksBox, el('span', '', t('jobSheetBlocks')));
    const pasteIn = (replace) => {
        const texts = promptsOf(pasteText.value, draft.blocks);
        if (!texts.length) return;
        const kept = draft.frames.filter(frame => String(frame.text || '').trim());
        draft.frames = (replace ? texts.map(text => ({ text })) : [...kept, ...texts.map(text => ({ text }))]).slice(0, MAX_ROWS);
        draft.at = replace ? 0 : Math.min(kept.length, draft.frames.length - 1);
        draft.paste = '';
        pasteText.value = '';
        paste.hidden = true;
        save();
        draw();
        changed();
    };
    const pasteActions = el('div', 'anomalous-js-row');
    pasteActions.append(button('anomalous-js-button', t('jobSheetPasteReplace'), () => pasteIn(true)),
        button('anomalous-js-button', t('jobSheetPasteAppend'), () => pasteIn(false)));
    paste.append(pasteText, blocks, pasteActions);

    const takeFrames = button('anomalous-js-button', t('jobSheetTakeFrames'), () => void pickFor(takeFrames, (entry) => {
        const last = draft.frames.at(-1);
        const frame = last && !String(last.text || '').trim() ? last : { text: '' };
        if (frame !== last && draft.frames.length >= MAX_ROWS) return t('jobSheetTooManyRows', { most: MAX_ROWS });
        const skipped = takeInto(frame, entry);
        if (frame !== last) draft.frames.push(frame);
        draft.at = draft.frames.indexOf(frame);
        save();
        draw();
        changed();
        const number = draft.at + 1;
        return skipped ? t('jobSheetTookFrameSkipped', { number, count: skipped }) : t('jobSheetTookFrame', { number });
    }, t('jobSheetTakeAsFrame')));
    const add = button('anomalous-js-add', t('jobSheetAddFrame'), addFrame);
    const more = el('div', 'anomalous-js-frames-more');
    more.append(add, takeFrames, button('anomalous-js-button', t('jobSheetPasteToggle'), () => {
        paste.hidden = !paste.hidden;
        if (!paste.hidden) pasteText.focus();
    }));
    head.append(title, switcher);
    box.append(head, list, more, paste);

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
                if (tabbed()) drawStrip();
                changed();
            },
            /** Whether there is a frame `step` away (−1 before, 1 after). */
            can: step => draft.frames[draft.frames.indexOf(frame) + step] !== undefined,
            /** The frame `step` away takes the studio (and is the one shown). */
            step(step) {
                const to = draft.frames.indexOf(frame) + step;
                if (to < 0 || to >= draft.frames.length) return;
                draft.at = to;
                save();
                draw();
                linkFrame(linkOf(draft.frames[to]));
            },
        };
        links.set(frame, link);
        return link;
    }
    function lit() {
        const link = studioOpen() ? linkedFrame() : null;
        for (const [frame, card] of cards) card.item.classList.toggle('is-linked', link?.frame === frame);
        if (tabbed()) drawStrip();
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
                frame.count = value === runsOf() ? undefined : value;
                save();
                changed();
                showChip();
                if (tabbed()) drawStrip();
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
    }

    function frameCard(frame, at) {
        const item = el('li', `anomalous-js-frame${at === draft.at ? ' is-current' : ''}`);
        const link = () => {
            linkFrame(linkOf(frame));
            if (!tabbed()) workOn(at);
        };
        const one = tabbed();
        const move = (step) => {
            const to = at + step;
            if (to < 0 || to >= draft.frames.length) return;
            [draft.frames[at], draft.frames[to]] = [draft.frames[to], draft.frames[at]];
            draft.at = to;
            save();
            draw();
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
                draft.at = Math.min(at, draft.frames.length - 1);
                save();
                draw();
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
            if (one) drawStrip();
        };
        const negative = el('textarea', 'anomalous-js-frame-negative');
        negative.rows = 1;
        negative.placeholder = t('jobSheetFrameNegativePlaceholder');
        negative.value = frame.negative || '';
        negative.hidden = !frame.negative;
        negative.oninput = () => {
            frame.negative = negative.value;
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
        const note = el('p', 'anomalous-js-frame-note');
        note.hidden = true;

        const addNegative = button('anomalous-js-chip is-negative', t('jobSheetFrameNegative'), () => {
            negative.hidden = false;
            addNegative.hidden = true;
            negative.focus();
        });
        addNegative.hidden = Boolean(frame.negative);
        const take = button('anomalous-js-chip', t('jobSheetTakeSaved'), () => void pickFor(take, (entry) => {
            const skipped = takeInto(frame, entry);
            text.value = frame.text;
            negative.value = frame.negative || '';
            negative.hidden = !frame.negative;
            addNegative.hidden = Boolean(frame.negative);
            note.textContent = t('jobSheetSkipped', { count: skipped });
            note.hidden = !skipped;
            save();
            changed();
            if (one) drawStrip();
        }, t('jobSheetTakeInto', { number: at + 1 })));
        const studio = button('anomalous-js-chip is-studio', t('jobSheetToStudio'), () => {
            link();
            openStudio();
        }, t('jobSheetToStudioHint'));
        const foot = el('div', 'anomalous-js-frame-foot');
        foot.append(take, studio, addNegative);
        item.append(top, foot, moves, words, note);
        cards.set(frame, { item, text, negative, addNegative });
        return item;
    }

    function drawStrip() {
        strip.draw({ frames: draft.frames, at: draft.at, linked: studioOpen() ? linkedFrame()?.frame : null, full: draft.frames.length >= MAX_ROWS });
    }

    function draw() {
        unlinkFrame(link => links.get(link.frame) === link && !draft.frames.includes(link.frame)); // pasted over
        draft.at = Math.max(0, Math.min(Number(draft.at) || 0, draft.frames.length - 1));
        const one = tabbed();
        box.hidden = draft.mode === 'asis';
        box.classList.toggle('is-one', one);
        strip.node.hidden = !one || box.hidden;
        title.textContent = one ? t('jobSheetFramesTitleAt', { count: draft.frames.length, number: draft.at + 1 })
            : t('jobSheetFramesTitle', { count: draft.frames.length });
        switcher.replaceChildren(...FRAME_VIEWS.map((view) => {
            const on = (view === 'tabs') === one;
            const node = button(`anomalous-js-mode${on ? ' is-on' : ''}`, t(`jobSheetFrameView_${view}`), () => {
                if (on) return;
                draft.view = view;
                save();
                draw();
            }, t(`jobSheetFrameViewHint_${view}`));
            node.setAttribute('role', 'radio');
            node.setAttribute('aria-checked', String(on));
            return node;
        }));
        cards.clear();
        list.replaceChildren(...(one ? [frameCard(draft.frames[draft.at], draft.at)] : draft.frames.map(frameCard)));
        add.disabled = draft.frames.length >= MAX_ROWS;
        lit();
    }

    return {
        node: box,
        strip: strip.node,
        draw,
        /** The editor goes: its frames leave Prompt Studio. */
        dispose() {
            stopLighting();
            unlinkFrame(link => links.get(link.frame) === link);
        },
    };
}

/**
 * The job sheet editor's frames (分镜, ui_job_sheet_editor.js), a card each: its number, its runs as a quiet ×n
 * (the sheet's own count; pressed, this frame gets its own), up / down / remove; its words; its own negative
 * once it has one; Take a saved prompt, Prompt Studio and + Its own negative. "+ Add a frame" at the foot;
 * frames from saved prompts (a frame for each pick) and Paste many (a line or a block each) at the head.
 * Pressing or typing in a frame's words or negative links it to Prompt Studio (job_sheet_link.js), and its
 * Prompt Studio button also opens AMB's Prompts page (`openStudio`): while the studio is open the linked frame
 * is outlined and says so, and what the studio writes shows in the frame at once.
 */

import { MAX_COUNT, MAX_ROWS, bounded, promptsOf } from './job_sheet_plan.js';
import { linkFrame, linkedFrame, onFrameLink, studioOpen, unlinkFrame } from './job_sheet_link.js';
import { translate as t } from './locales.js';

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
 * The frames of `draft` (frames, count, mode, paste, blocks: the editor's, kept by `save()`). `changed()` after a
 * frame's words or runs change; `takeInto(frame, entry)` puts a saved prompt into a frame and says how many tags
 * were left out; `pickFor(from, use, useLabel)` opens the saved prompts' window; `openStudio()` AMB's Prompts
 * page. Returns {node, draw(), dispose()}.
 */
export function createFrameCards({ draft, save, changed, takeInto, pickFor, openStudio }) {
    const box = el('section', 'anomalous-js-section anomalous-js-frames-box');
    const head = el('div', 'anomalous-js-frames-head');
    const title = el('h3', 'anomalous-js-heading');
    const list = el('ol', 'anomalous-js-frames');
    const links = new WeakMap(); // a frame -> its link, made once
    const cards = new Map(); // a frame -> {item, text, negative, addNegative} as drawn now
    const runsOf = () => bounded(draft.count, 1, MAX_COUNT, 1);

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
        save();
        draw();
        changed();
        const number = draft.frames.indexOf(frame) + 1;
        return skipped ? t('jobSheetTookFrameSkipped', { number, count: skipped }) : t('jobSheetTookFrame', { number });
    }, t('jobSheetTakeAsFrame')));
    head.append(title, takeFrames, button('anomalous-js-button', t('jobSheetPasteToggle'), () => {
        paste.hidden = !paste.hidden;
        if (!paste.hidden) pasteText.focus();
    }));
    const add = button('anomalous-js-add', t('jobSheetAddFrame'), () => {
        if (draft.frames.length >= MAX_ROWS) return;
        draft.frames.push({ text: '' });
        save();
        draw();
        changed();
        list.querySelector('.anomalous-js-frame:last-child textarea')?.focus();
    });
    box.append(head, paste, list, add);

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
                changed();
            },
        };
        links.set(frame, link);
        return link;
    }
    function lit() {
        const link = studioOpen() ? linkedFrame() : null;
        for (const [frame, card] of cards) card.item.classList.toggle('is-linked', link?.frame === frame);
    }
    const stopLighting = onFrameLink(lit);

    // --- a frame's card --------------------------------------------------------------------------------
    /** The frame's runs: a quiet ×n; pressed, a number field for this frame's own (the sheet's count again: none of its own). */
    function runsChip(frame) {
        const wrap = el('span', 'anomalous-js-runs');
        const show = () => {
            const own = Boolean(frame.count);
            const chip = button(`anomalous-js-runs-chip${own ? ' is-own' : ''}`, `×${frame.count || runsOf()}`, edit,
                t(own ? 'jobSheetFrameRunsOwn' : 'jobSheetFrameRunsHint', { count: runsOf() }));
            wrap.replaceChildren(chip);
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
                show();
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
        show();
        return wrap;
    }

    function frameCard(frame, at) {
        const item = el('li', 'anomalous-js-frame');
        const link = () => linkFrame(linkOf(frame));
        const move = (step) => {
            const to = at + step;
            if (to < 0 || to >= draft.frames.length) return;
            [draft.frames[at], draft.frames[to]] = [draft.frames[to], draft.frames[at]];
            save();
            draw();
            changed();
        };
        const top = el('div', 'anomalous-js-frame-head');
        top.append(el('span', 'anomalous-js-frame-number', `#${at + 1}`), runsChip(frame),
            el('span', 'anomalous-js-frame-linked', t('jobSheetFrameLinked')), el('span', 'anomalous-js-grow'),
            button('anomalous-js-icon', '↑', () => move(-1), t('jobSheetFrameUp')),
            button('anomalous-js-icon', '↓', () => move(1), t('jobSheetFrameDown')),
            button('anomalous-js-icon is-danger', '×', () => {
                unlinkFrame(linkOf(frame));
                draft.frames.splice(at, 1);
                if (!draft.frames.length) draft.frames.push({ text: '' });
                save();
                draw();
                changed();
            }, t('jobSheetFrameRemove')));

        const text = el('textarea', 'anomalous-js-frame-text');
        text.rows = 2;
        text.placeholder = t('jobSheetFramePlaceholder');
        text.value = frame.text || '';
        text.oninput = () => {
            frame.text = text.value;
            save();
            changed();
        };
        const negative = el('input', 'anomalous-js-frame-negative');
        negative.type = 'text';
        negative.placeholder = t('jobSheetFrameNegativePlaceholder');
        negative.value = frame.negative || '';
        negative.hidden = !frame.negative;
        negative.oninput = () => {
            frame.negative = negative.value;
            save();
            changed();
        };
        for (const field of [text, negative]) {
            field.addEventListener('focus', link);
            field.addEventListener('pointerdown', link);
        }
        const note = el('p', 'anomalous-js-frame-note');
        note.hidden = true;

        const addNegative = button('anomalous-js-chip', t('jobSheetFrameNegative'), () => {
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
        }, t('jobSheetTakeInto', { number: at + 1 })));
        const studio = button('anomalous-js-chip is-studio', t('jobSheetToStudio'), () => {
            link();
            openStudio();
        }, t('jobSheetToStudioHint'));
        const foot = el('div', 'anomalous-js-frame-foot');
        foot.append(take, studio, addNegative);
        item.append(top, text, note, negative, foot);
        cards.set(frame, { item, text, negative, addNegative });
        return item;
    }

    function draw() {
        unlinkFrame(link => links.get(link.frame) === link && !draft.frames.includes(link.frame)); // pasted over
        box.hidden = draft.mode === 'asis';
        title.textContent = t('jobSheetFramesTitle', { count: draft.frames.length });
        cards.clear();
        list.replaceChildren(...draft.frames.map(frameCard));
        add.disabled = draft.frames.length >= MAX_ROWS;
        lit();
    }

    return {
        node: box,
        draw,
        /** The editor goes: its frames leave Prompt Studio. */
        dispose() {
            stopLighting();
            unlinkFrame(link => links.get(link.frame) === link);
        },
    };
}

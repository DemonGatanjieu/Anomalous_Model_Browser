/**
 * What a new AI task brings from the computer, on the start page (ui_ai_starter_sheet.js): pictures
 * chosen with "+ Pictures or notes", dropped on the page or pasted (kept in ai_inbox through
 * ui_ai_drop.js, the way the message box keeps them) and notes, a workflow .json or words in .txt / .md
 * (read as data only by ai_start_docs.js). On Start the pictures go with the task's first message and
 * each note follows as a message of its own (ui_ai_handoff.js createTask).
 */

import { readDoc } from './ai_start_docs.js';
import { translate as t } from './locales.js';
import { takePictures } from './ui_ai_drop.js';
import { thumbUrl } from './ui_ai_gallery_pick.js';
import { icon } from './ui_ai_icons.js';

export const PICTURE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
const MAX_PICTURES = 4;
const MAX_NOTES = 3;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

/** A hidden file picker: `choose()` opens it, the files go to `take(files)`. */
export function filePicker(accept, take) {
    const input = el('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.hidden = true;
    input.onchange = () => {
        const files = [...(input.files || [])];
        input.value = ''; // the same file again is a new choice
        if (files.length) take(files);
    };
    return { input, choose: () => input.click() };
}

/**
 * The strip of what is brought: { node, bind(box, field) (dropping on `box`, pasting in `field`),
 * read() → { refs (the pictures, for the first message), notes (texts, a message each) } }.
 */
export function startAttach() {
    const pictures = [];
    const notes = [];
    const node = el('div', 'anomalous-ai-start-attach');
    const chips = el('div', 'anomalous-ai-start-attach-chips');
    const hint = el('p', 'anomalous-ai-start-attach-hint', t('aiStartAttachHint'));
    const say = (text) => {
        hint.textContent = text;
        hint.classList.add('is-error');
    };
    // The hint again only when something is taken away: a file refused stays said while the others arrive.
    const calm = () => {
        hint.classList.remove('is-error');
        hint.textContent = t('aiStartAttachHint');
    };
    const draw = () => {
        chips.replaceChildren(...pictures.map((item, at) => chip(item.title, () => pictures.splice(at, 1), thumbUrl(item.image))),
            ...notes.map((note, at) => chip(note.name, () => notes.splice(at, 1))));
    };
    const chip = (name, drop, thumb = '') => {
        const box = el('span', 'anomalous-ai-start-attach-chip');
        if (thumb) {
            const img = el('img');
            img.src = thumb;
            img.alt = '';
            box.append(img);
        } else box.append(icon('page', 13));
        box.append(el('span', 'anomalous-ai-start-attach-name', name));
        const remove = el('button', 'anomalous-ai-start-attach-remove', '×');
        remove.type = 'button';
        remove.title = t('aiStartAttachRemove');
        remove.setAttribute('aria-label', `${t('aiStartAttachRemove')} ${name}`);
        remove.onclick = () => { drop(); calm(); draw(); };
        box.append(remove);
        box.title = name;
        return box;
    };
    const takeNotes = async (files) => {
        for (const file of files) {
            if (notes.length >= MAX_NOTES) return say(t('aiStartAttachFull'));
            try {
                notes.push(await readDoc(file, t));
                draw();
            } catch (error) {
                say(t(error.message, { name: file.name }));
            }
        }
    };
    let take = null;
    const picker = filePicker(`${PICTURE_ACCEPT},.json,.txt,.md`, (files) => { calm(); take?.(files); });
    const add = el('button', 'anomalous-ai-start-attach-add');
    add.type = 'button';
    add.append(icon('plus', 13), el('span', '', t('aiStartAttach')));
    add.onclick = picker.choose;
    const row = el('div', 'anomalous-ai-start-attach-row');
    row.append(add, chips);
    node.append(row, hint, picker.input);
    return {
        node,
        bind(box, field) {
            take = takePictures(box, field, {
                add: (item) => { pictures.push(item); draw(); },
                room: () => MAX_PICTURES - pictures.length,
                say,
                others: files => void takeNotes(files),
                dropText: t('aiStartDropHere'),
            });
        },
        read: () => ({
            refs: pictures.map(item => ({ kind: 'pictures', id: item.id, label: item.title, attached: true })),
            notes: notes.map(note => note.text),
        }),
    };
}

/**
 * Start-box attachments and "+" menu for the AI co-pilot start screen (ui_copilot_home.js):
 * picks pictures from the gallery (ui_ai_gallery_pick.js), uploads local pictures or notes
 * (.json workflow / .txt / .md via ai_start_docs.js), and accepts dropped files or pasted
 * screenshots (ui_ai_drop.js). Selected items render as removable chips inside the input box
 * and are kept in a caller-owned store so redraws never drop them.
 */

import { readDoc } from './ai_start_docs.js';
import { translate as t } from './locales.js';
import { filePicker, PICTURE_ACCEPT, takePictures } from './ui_ai_drop.js';
import { galleryPicker, thumbUrl } from './ui_ai_gallery_pick.js';
import { icon } from './ui_ai_icons.js';
import { el } from './ui_dom.js';

const MAX_PICTURES = 4;
const MAX_NOTES = 3;
const PLUS_ID = 'anomalous-copilot-home-plus';

const KIND_ICONS = { packs: 'nodes', ways: 'blocks' }; // the other kinds have an icon of their own name

function makeChip(name, onRemove, { thumb = '', kind = 'page' } = {}) {
    const chip = el('span', 'anomalous-copilot-home-chip');
    if (thumb) {
        const img = el('img');
        img.src = thumb;
        img.alt = '';
        chip.append(img);
    } else {
        chip.append(icon(KIND_ICONS[kind] || kind, 14));
    }
    chip.append(el('span', 'anomalous-copilot-home-chip-name', name));
    const remove = el('button', 'anomalous-copilot-home-chip-remove', '×');
    remove.type = 'button';
    remove.title = t('aiStartAttachRemove');
    remove.setAttribute('aria-label', `${t('aiStartAttachRemove')} ${name}`);
    remove.onclick = onRemove;
    chip.append(remove);
    chip.title = name;
    return chip;
}

/**
 * What `store` ({things, pictures, notes}) brings along as chips in `tray`, each with its way out; `changed()` after one left.
 * The canvas card's start (ui_ai_float_start.js) shows the same ones.
 */
export function drawBrought(tray, store, changed) {
    const { things, pictures, notes } = store;
    const leave = (list, at) => () => {
        list.splice(at, 1);
        drawBrought(tray, store, changed);
        changed();
    };
    tray.replaceChildren(
        ...things.map((thing, at) => makeChip(thing.name, leave(things, at), { kind: thing.ref?.kind })),
        ...pictures.map((item, at) => makeChip(item.title || item.id, leave(pictures, at), { thumb: thumbUrl(item.image) })),
        ...notes.map((note, at) => makeChip(note.name, leave(notes, at))),
    );
    tray.hidden = !things.length && !pictures.length && !notes.length;
}

/** What `store` brings along, for a task made of it (ai_start_scenes.js startTaskOf, ui_ai_handoff.js createTask). */
export const readBrought = store => ({
    things: [...store.things],
    refs: store.pictures.map(item => ({ kind: 'pictures', id: item.id, label: item.title || item.id, attached: true })),
    notes: store.notes.map(note => note.text),
});

/**
 * Wires "+" menu, gallery picker, file upload, drag-drop and paste onto `askBox` + `field`.
 * `store`: `{ pictures: [], notes: [], things: [] }` kept by the caller across redraws (ai_start_draft.js); `changed()` after
 * something came or left.
 */
export function createHomeAttach(askBox, field, store = {}, changed = () => {}) {
    const { pictures, notes, things } = Object.assign(store, { pictures: store.pictures || [], notes: store.notes || [], things: store.things || [] });
    const tray = el('div', 'anomalous-copilot-home-tray');
    const status = el('div', 'anomalous-copilot-home-attach-note');
    status.hidden = true;
    const plusBtn = el('button', 'anomalous-copilot-home-plus');
    plusBtn.type = 'button';
    plusBtn.id = PLUS_ID;
    plusBtn.append(icon('plus', 17));
    plusBtn.title = t('copilotHomePlusTip');
    plusBtn.setAttribute('aria-label', t('copilotHomePlus'));
    plusBtn.setAttribute('aria-haspopup', 'menu');
    plusBtn.setAttribute('aria-expanded', 'false');

    const say = (text) => {
        status.textContent = text;
        status.hidden = !text;
    };
    const clearStatus = () => say('');
    const room = () => Math.max(0, MAX_PICTURES - pictures.length);

    const left = () => {
        clearStatus();
        changed();
    };
    const drawTray = () => drawBrought(tray, store, left);

    function addPicture(item) {
        if (!item?.id || pictures.some(have => have.id === item.id)) return;
        if (pictures.length >= MAX_PICTURES) return say(t('aiStartAttachFull'));
        pictures.push(item);
        drawTray();
        left();
    }

    async function takeNotes(files) {
        for (const file of files) {
            if (notes.length >= MAX_NOTES) return say(t('aiStartAttachFull'));
            try {
                notes.push(await readDoc(file, t));
                drawTray();
                left();
            } catch (error) {
                say(t(error.message, { name: file.name }));
            }
        }
    }

    let menuPanel = null;
    let stopMenu = null;
    const isGalleryOpen = () => Boolean(askBox.querySelector('.anomalous-ai-pics'));

    const picker = galleryPicker(askBox, room, (items) => {
        for (const item of items) addPicture(item);
        field.focus();
    }, plusBtn);
    const openGallery = () => {
        picker.toggle();
        askBox.querySelector('.anomalous-ai-pics')?.scrollIntoView?.({ block: 'nearest' }); // its button in sight in a low window
    };
    const closeGallery = () => {
        if (!isGalleryOpen()) return;
        picker.close();
    };

    const take = takePictures(askBox, field, {
        add: addPicture,
        room,
        say,
        others: files => void takeNotes(files),
        dropText: t('aiStartDropHere'),
    });
    const uploader = filePicker(`${PICTURE_ACCEPT},.json,.txt,.md`, (files) => {
        clearStatus();
        void take(files);
    });

    function closeMenu(refocus = false, fromKeyboard = false) {
        if (!menuPanel) return;
        stopMenu?.();
        stopMenu = null;
        menuPanel.remove();
        menuPanel = null;
        if (!isGalleryOpen()) {
            plusBtn.classList.remove('is-on');
            plusBtn.setAttribute('aria-expanded', 'false');
        }
        if (refocus) plusBtn.focus(fromKeyboard ? undefined : { focusVisible: false });
    }

    function openMenu(fromKeyboard = false) {
        closeGallery();
        const panel = el('div', 'anomalous-copilot-home-plus-menu');
        panel.dataset.anomalousEscape = '1';
        const list = el('div', 'anomalous-ai-plus-menu');
        list.setAttribute('role', 'menu');
        list.setAttribute('aria-labelledby', PLUS_ID);

        const itemBtn = (iconName, label, onSelect) => {
            const btn = el('button', 'anomalous-ai-plus-item');
            btn.type = 'button';
            btn.setAttribute('role', 'menuitem');
            btn.append(icon(iconName, 16), el('span', 'anomalous-ai-plus-item-label', label));
            btn.onclick = onSelect;
            return btn;
        };

        const items = [
            itemBtn('image', t('copilotHomePlusGallery'), () => {
                closeMenu(false);
                openGallery();
            }),
            itemBtn('page', t('copilotHomePlusUpload'), () => {
                closeMenu(false);
                uploader.choose();
            }),
        ];
        list.append(...items);
        panel.addEventListener('keydown', (event) => {
            const idx = items.indexOf(document.activeElement);
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeMenu(true, true);
                return;
            }
            if (event.key === 'Tab') {
                closeMenu(false);
                return;
            }
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                items[(idx + 1 + items.length) % items.length].focus();
            } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                items[(idx - 1 + items.length) % items.length].focus();
            } else if (event.key === 'Home') {
                event.preventDefault();
                items[0].focus();
            } else if (event.key === 'End') {
                event.preventDefault();
                items[items.length - 1].focus();
            }
        });
        panel.append(list, el('div', 'anomalous-ai-plus-hint', t('copilotHomePlusHint')));
        askBox.append(panel);
        panel.scrollIntoView?.({ block: 'nearest' });
        menuPanel = panel;
        plusBtn.classList.add('is-on');
        plusBtn.setAttribute('aria-expanded', 'true');

        const outside = (event) => {
            if (!panel.contains(event.target) && !plusBtn.contains(event.target)) closeMenu(false);
        };
        document.addEventListener('pointerdown', outside, true);
        stopMenu = () => document.removeEventListener('pointerdown', outside, true);
        if (fromKeyboard) items[0]?.focus();
    }

    plusBtn.onclick = (event) => {
        if (isGalleryOpen()) {
            closeGallery();
            return;
        }
        if (menuPanel) closeMenu(false);
        else openMenu(event.detail === 0);
    };
    plusBtn.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!menuPanel) openMenu(true);
            else menuPanel.querySelector('[role="menuitem"]')?.focus();
        } else if (event.key === 'Escape' && menuPanel) {
            event.preventDefault();
            event.stopPropagation();
            closeMenu(true, true);
        }
    });

    function closePanels() {
        closeMenu(false);
        closeGallery();
    }

    drawTray();
    return {
        tray,
        plusBtn,
        status,
        fileInput: uploader.input,
        draw: drawTray,
        hasItems: () => things.length > 0 || pictures.length > 0 || notes.length > 0,
        defaultTitle: () => {
            const first = pictures[0]?.title || notes[0]?.name || things[0]?.name || '';
            return first ? t('copilotHomeAttachTitle', { name: first }) : '';
        },
        read: () => readBrought(store),
        add: addPicture,
        has: id => pictures.some(have => have.id === id),
        /** A press on a picture outside the box: in, or out again. */
        toggle(item) {
            const at = pictures.findIndex(have => have.id === item.id);
            if (at < 0) return addPicture(item);
            pictures.splice(at, 1);
            drawTray();
            left();
        },
        pickPicture() {
            closeMenu(false);
            if (!isGalleryOpen()) openGallery();
        },
        closePanels,
        dispose: closePanels,
    };
}

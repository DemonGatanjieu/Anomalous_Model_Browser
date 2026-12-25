/**
 * The list "/" opens under a start's box (ui_copilot_home.js): every way to start and what to ask about the
 * canvas in front, the last one used first, narrowed by what is typed after "/": the keyboard's way to what the
 * cards under the box show. Arrows move, Enter or Tab takes, Esc closes and leaves what was typed; a Chinese word half
 * composed neither narrows nor takes. With nothing found, Enter sends the words as they are.
 */

import { translate as t } from './locales.js';
import { START_TRIGGER, likeliest } from './ai_start_scenes.js';
import { icon } from './ui_ai_icons.js';
import { el } from './ui_dom.js';

const LEAST_PX = 220;
const EDGE_PX = 8;
let serial = 0;

/**
 * Wires the list to `field` inside `box`. `groups(typed)`: what to show (ai_start_scenes.js startGroups);
 * `pick(start)`: one was taken, "/" and its words still in the box; `opened()`: other panels of the box close;
 * `within()`: the part that scrolls, whose foot the list stays above. Returns {keydown(event) (true when the key was the list's), close(), dispose()}.
 */
export function slashList(field, box, { groups, pick, opened = () => {}, within = () => null }) {
    const id = `anomalous-ai-slash-${++serial}`;
    const list = el('div', 'anomalous-ai-slash');
    list.id = id;
    list.hidden = true;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('aiSlashScenes'));
    box.append(list);
    field.setAttribute('aria-controls', id);
    field.setAttribute('aria-autocomplete', 'list');

    let open = null; // {items, at, rows} while it shows
    let dismissed = false; // closed with Esc over this "/": it stays closed until the "/" is gone
    let composing = false;

    const typedNow = () => field.value.match(START_TRIGGER)?.[1] ?? null;

    function close() {
        if (!open) return;
        open = null;
        list.hidden = true;
        list.classList.remove('is-up');
        list.replaceChildren();
        field.removeAttribute('aria-activedescendant');
        document.removeEventListener('pointerdown', outside, true);
    }

    function place() {
        const boxRect = box.getBoundingClientRect();
        const withinRect = within()?.getBoundingClientRect();
        const topBound = withinRect?.top ?? 0;
        const bottomBound = withinRect?.bottom || window.innerHeight || 0;
        const below = Math.max(0, bottomBound - boxRect.bottom - 20);
        const above = Math.max(0, boxRect.top - topBound - 20);
        const up = below < LEAST_PX && above > below;
        list.classList.toggle('is-up', up);
        const room = up ? above : below;
        list.style.maxHeight = room > 0 ? `${Math.min(460, Math.max(96, room))}px` : '';
    }

    function mark(at, scroll = true) {
        open.at = at;
        open.rows.forEach((row, index) => {
            row.classList.toggle('is-on', index === at);
            row.setAttribute('aria-selected', String(index === at));
        });
        const row = open.rows[at];
        if (!row) return field.removeAttribute('aria-activedescendant');
        field.setAttribute('aria-activedescendant', row.id);
        if (!scroll) return;
        const below = row.offsetTop + row.offsetHeight + EDGE_PX - list.clientHeight; // only the list scrolls, not the page under it
        list.scrollTop = at ? Math.min(Math.max(list.scrollTop, below), row.offsetTop - EDGE_PX) : 0;
    }

    function take(at) {
        const start = open?.items[at];
        if (!start) return;
        close();
        pick(start);
    }

    function show(words) {
        const wasOpen = Boolean(open);
        const found = groups(words);
        open = { items: found.flatMap(group => group.starts), at: 0, rows: [] };
        const nodes = [];
        for (const group of found) {
            const part = el('div', 'anomalous-ai-slash-group');
            part.setAttribute('role', 'group');
            const head = el('div', 'anomalous-ai-slash-head', t(group.head));
            head.id = `${id}-${group.head}`;
            part.setAttribute('aria-labelledby', head.id);
            part.append(head);
            for (const start of group.starts) {
                const at = open.rows.length;
                const row = el('div', 'anomalous-ai-slash-row');
                row.id = `${id}-${at}`;
                row.dataset.start = start.id;
                row.setAttribute('role', 'option');
                row.append(icon(start.icon, 16), el('span', 'anomalous-ai-slash-name', start.name), el('span', 'anomalous-ai-slash-key', t('aiSlashEnter')));
                row.onpointerdown = event => event.preventDefault(); // the box keeps the caret
                row.onclick = () => take(at);
                row.onpointermove = () => { if (open && open.at !== at) mark(at, false); };
                open.rows.push(row);
                part.append(row);
            }
            nodes.push(part);
        }
        if (!nodes.length) nodes.push(el('div', 'anomalous-ai-slash-none', t('aiSlashNone')));
        list.replaceChildren(...nodes);
        list.hidden = false;
        list.scrollTop = 0;
        mark(likeliest(open.items, words));
        place();
        if (wasOpen) return;
        document.addEventListener('pointerdown', outside, true);
        opened();
    }

    function outside(event) {
        if (event.target !== field && !list.contains(event.target)) close();
    }

    function update() {
        const words = typedNow();
        if (words === null) {
            dismissed = false;
            return close();
        }
        if (!dismissed) show(words);
    }

    const onInput = (event) => { if (!composing && !event?.isComposing) update(); };
    const onCompose = () => { composing = true; };
    const onComposed = () => { composing = false; update(); };
    const onBlur = () => setTimeout(() => { if (open && document.activeElement !== field) close(); }, 120);
    field.addEventListener('input', onInput);
    field.addEventListener('compositionstart', onCompose);
    field.addEventListener('compositionend', onComposed);
    field.addEventListener('blur', onBlur);

    return {
        keydown(event) {
            if (!open || composing || event.isComposing || event.keyCode === 229) return false;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const count = open.items.length;
                if (count) mark((open.at + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
                return true;
            }
            if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
                if (!open.items.length) {
                    close();
                    return false; // nothing found: the words go as they are
                }
                event.preventDefault();
                take(open.at);
                return true;
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                dismissed = true;
                close();
                return true;
            }
            return false;
        },
        close,
        dispose() {
            close();
            field.removeEventListener('input', onInput);
            field.removeEventListener('compositionstart', onCompose);
            field.removeEventListener('compositionend', onComposed);
            field.removeEventListener('blur', onBlur);
        },
    };
}

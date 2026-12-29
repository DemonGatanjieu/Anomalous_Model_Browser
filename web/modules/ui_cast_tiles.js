/**
 * What an opened card of the Characters page is built of (ui_cast_sheet.js): a card with its title and tools, a line of tabs
 * walked with the arrow keys, a tile, a field that grows with its words, a note on warm paper, a small tag.
 */

import { NOTE_CHARS } from './cast_cards.js';
import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { el, namedButton } from './ui_dom.js';

/** A card of the page: `title`, a quiet `sub` beside it, `tools` at the end of the line; what it holds is appended to it. */
export function castPart(title, sub = '', ...tools) {
    const part = el('section', 'amb-cast-part');
    const head = el('div', 'amb-cast-part-head');
    const heading = el('h3', 'amb-cast-part-title', title);
    if (sub) heading.append(el('small', '', sub));
    const ends = el('div', 'amb-cast-part-tools');
    ends.append(...tools);
    head.append(heading, ends);
    part.append(head);
    return part;
}

/** A line of tabs, [{ id, label }]: { element, show(id), count(id, number) }; `pick(id)` hears a press. */
export function castTabs({ label, tabs, pick, className = '' }) {
    const element = el('div', `amb-cast-tabs ${className}`.trim());
    element.setAttribute('role', 'tablist');
    element.setAttribute('aria-label', label);
    const nodes = new Map(tabs.map(({ id, label: words }) => {
        const node = namedButton('amb-cast-tab', '', () => pick(id), words);
        node.removeAttribute('title');
        node.setAttribute('role', 'tab');
        node.dataset.tab = id;
        node.append(el('span', '', words), el('span', 'amb-cast-tab-count'));
        return [id, node];
    }));
    element.append(...nodes.values());
    element.onkeydown = (event) => {
        const ids = [...nodes.keys()], at = ids.indexOf(event.target.closest?.('[role="tab"]')?.dataset.tab);
        const to = { ArrowLeft: (at - 1 + ids.length) % ids.length, ArrowRight: (at + 1) % ids.length, Home: 0, End: ids.length - 1 }[event.key];
        if (at < 0 || to === undefined) return;
        event.preventDefault();
        event.stopPropagation(); // the page's own arrow keys
        pick(ids[to]);
        nodes.get(ids[to]).focus();
    };
    return {
        element,
        show(id) {
            for (const [key, node] of nodes) {
                node.setAttribute('aria-selected', String(key === id));
                node.tabIndex = key === id ? 0 : -1;
            }
        },
        count(id, number) { nodes.get(id).lastChild.textContent = number || ''; },
    };
}

/** A tile. `paint(box)` draws its picture; `name`: under it; `badge: { text, warn }`: on it; `picked`: true or false where one of a line is chosen; `press`: on the picture. */
export function castTile({ paint, name = '', title = '', picked, press, badge = null }) {
    const tile = el('div', `amb-cast-tile${picked ? ' is-picked' : ''}`);
    const picture = namedButton('amb-cast-tile-picture', '', press, title || name);
    const frame = el('span', 'amb-cast-tile-frame');
    if (picked !== undefined) picture.setAttribute('aria-pressed', String(picked));
    paint(frame);
    picture.append(frame);
    if (picked) {
        const check = el('span', 'amb-cast-tile-check');
        check.append(icon('check', 12));
        picture.append(check);
    }
    if (badge?.text) picture.append(el('span', `amb-cast-tile-badge${badge.warn ? ' is-warn' : ''}`, badge.text));
    tile.append(picture);
    if (name) tile.append(el('span', 'amb-cast-tile-name', name));
    return tile;
}

export function plusTile(label, press) {
    const tile = el('div', 'amb-cast-tile is-plus');
    const plus = namedButton('amb-cast-tile-picture', '', () => press(plus), label);
    plus.append(icon('plus', 20), el('span', '', label));
    tile.append(plus);
    return tile;
}

/** A still in `box`; one that does not load leaves `words` there. */
export function stillIn(box, url, words = '') {
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.src = url;
    img.onerror = () => box.replaceChildren(el('span', 'amb-cast-tile-words', words));
    box.replaceChildren(img);
}

/** The page's number keys stay out of what is written in `field`; Esc still reaches it. */
export function writtenIn(field) {
    field.addEventListener('keydown', (event) => { if (event.key !== 'Escape') event.stopPropagation(); });
    return field;
}

/** A field of `value` as tall as its words; `typed(text)` hears every change. */
export function growing(className, { value, label, hint = '', most = 6000, typed }) {
    const field = writtenIn(el('textarea', className)); /* scroll-clip: none */
    Object.assign(field, { rows: 1, value, placeholder: hint, maxLength: most });
    field.setAttribute('aria-label', label);
    field.oninput = () => typed(field.value);
    return field;
}

/**
 * A line on warm paper, what the user wrote down about a model or a style: `lead` before it; read-only without `typed`. While there is
 * nothing in it, it is two quiet words that say one can be written, and `hint`, an example, once the cursor is there.
 */
export function noteStrip({ value, hint = '', lead = '', typed = null }) {
    const strip = el(typed ? 'label' : 'div', 'amb-cast-note');
    strip.append(icon('pencil', 13), ...(lead ? [el('strong', '', lead)] : []));
    if (!typed) {
        strip.append(el('span', '', value));
        return strip;
    }
    const mark = text => strip.classList.toggle('is-empty', !text.trim());
    const field = growing('amb-cast-note-words', { value, label: t('castNoteLabel'), hint: t('castNoteAdd'), most: NOTE_CHARS, typed: (text) => {
        mark(text);
        typed(text);
    } });
    field.onfocus = () => { field.placeholder = hint; };
    field.onblur = () => { field.placeholder = t('castNoteAdd'); };
    mark(value);
    strip.append(field);
    return strip;
}

export const castTag = (text, tone = '') => el('span', `amb-cast-tag${tone ? ` is-${tone}` : ''}`, text);

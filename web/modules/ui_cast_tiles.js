/**
 * The small pictures of an opened card (ui_cast_sheet.js): a row of tiles under its name, each a picture with a name, one of
 * a row chosen; the last of a row adds one. A long row shows its first ones and opens to all.
 */

import { translate as t } from './locales.js';
import { icon } from './ui_ai_icons.js';
import { button, el, namedButton } from './ui_dom.js';

const SHOWN = 7;

/**
 * A tile. `paint(box)` draws its picture; `name`: under it; `picked`: true or false where one of the row is chosen; `press`: on
 * the picture; `edit: { label, icon, run }`: the small button in its corner.
 */
export function castTile({ paint, name = '', title = '', picked, press, edit = null }) {
    const tile = el('div', `amb-cast-tile${picked ? ' is-picked' : ''}`);
    const picture = namedButton('amb-cast-tile-picture', '', press, title || name);
    if (picked !== undefined) picture.setAttribute('aria-pressed', String(picked));
    paint(picture);
    tile.append(picture);
    if (name) tile.append(el('span', 'amb-cast-tile-name', name));
    if (edit) {
        const corner = namedButton('amb-cast-tile-edit', '', edit.run, edit.label);
        corner.append(icon(edit.icon, 13));
        tile.append(corner);
    }
    return tile;
}

export function plusTile(label, press) {
    const tile = el('div', 'amb-cast-tile is-plus');
    const plus = namedButton('amb-cast-tile-picture', '', press, label);
    plus.append(icon('plus', 20));
    tile.append(plus, el('span', 'amb-cast-tile-name', label));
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

/** A row of `tiles` under `label`, with `last` at its end. `open`: a Set of the rows the user opened to all, by `label`. */
export function castRow({ label, note = '', tiles, last = null, open }) {
    const row = el('section', 'amb-cast-row');
    const head = el('h3', 'amb-cast-row-name', label);
    if (note) head.append(el('small', '', note));
    const line = el('div', 'amb-cast-tiles');
    const picked = tiles.findIndex(tile => tile.classList.contains('is-picked'));
    const all = open.has(label) || tiles.length <= SHOWN || picked >= SHOWN;
    line.append(...(all ? tiles : tiles.slice(0, SHOWN)));
    if (last) line.append(last);
    row.append(head, line);
    if (!all) {
        head.append(button('amb-cast-link', t('castAll', { count: tiles.length }), () => {
            open.add(label);
            line.prepend(...tiles);
            head.querySelector('.amb-cast-link').remove();
        }));
    }
    return row;
}

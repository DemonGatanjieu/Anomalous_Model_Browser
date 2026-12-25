/**
 * Home's shelf 「我攒下的」: the six kinds of things the user gathers here, each a tile with how many there are and the
 * latest few of them (GET /anomalous/shelf), or, while there is none, how the first one comes in. A press opens its
 * page; 「＋ 导入模型」 stands beside the title. What was read last is drawn at once on the next visit and then
 * brought up to date; pictures follow the content rules like any other in AMB's window (ui_visibility.js).
 */

import { translate as t } from './locales.js';
import { fillCover } from './ui_combo_recipe.js';
import { button, el } from './ui_dom.js';
import { draftName, draftPicture } from './ui_draft_pick.js';
import { mountCover } from './ui_model_cover.js';
import { pickModelFiles } from './ui_model_import.js';
import { recipeCoverUrl } from './ui_recipe_cards.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { PAGE_ICONS } from './ui_shell_rail.js';

/** The picture at `url` in `box`, or `name` in small when there is none. */
const picture = (box, url, name = '') => mountCover(box, url, { imageUrl: url || '', hoverTarget: null, fallback: () => box.replaceChildren(el('span', 'amb-combo-placeholder', name)) });

// `kind` names its words too (`shelf_<kind>`, `shelfNone_<kind>`). `cover(box, item)` draws one; a kind without it lists names.
const KINDS = Object.freeze([
    { kind: 'controls', page: 'poses', cover: (box, item) => picture(box, draftPicture(item), draftName(item)),
        // The library opens on the newest, in the tab it is in.
        open: (owner, items) => { if (items[0]) owner.controlWish = items[0]; owner.goTo('poses'); } },
    { kind: 'words', page: 'prompts' },
    { kind: 'models', page: 'models', cover: (box, item) => mountCover(box, item.preview_url, { hoverTarget: null, fallback: () => box.replaceChildren() }) },
    { kind: 'combos', page: 'combos', cover: (box, { name, card }) => fillCover(box, card.cover, card.source_image, name) },
    { kind: 'workflows', page: 'recipes', cover: (box, item) => picture(box, recipeCoverUrl(item), item.data.name) },
    { kind: 'pictures', page: 'gallery', cover: (box, item) => picture(box, outputThumbnail(item)) },
]);
let last = null;

function tile(owner, { kind, page, cover, open }, found) {
    const node = el('div', 'anomalous-shelf-tile'), items = found?.items || [];
    node.dataset.kind = kind;
    const name = button('anomalous-shelf-open', t(`shelf_${kind}`), () => (open ? open(owner, items) : owner.goTo(page)));
    const head = el('div', 'anomalous-shelf-head');
    const icon = el('span', 'anomalous-shelf-icon');
    icon.innerHTML = PAGE_ICONS[page]; // static markup only
    head.append(icon, name);
    if (found?.count) head.append(el('span', 'anomalous-shelf-count', found.count.toLocaleString()));
    node.append(head);
    if (!found) return node; // still being read, or it could not be
    if (!found.count) node.append(el('p', 'anomalous-shelf-none', t(`shelfNone_${kind}`)));
    else if (kind === 'models' && !items.length) node.append(el('p', 'anomalous-shelf-none', t('shelfNoCovers')));
    else if (!cover) node.append(el('p', 'anomalous-shelf-names', items.map(item => item.name).join(' · ')));
    else {
        const row = el('div', 'anomalous-shelf-covers');
        for (const item of items) {
            const box = el('span', 'anomalous-shelf-cover');
            cover(box, item);
            row.append(box);
        }
        node.append(row);
    }
    return node;
}

export function homeShelf(owner) {
    const root = el('section', 'anomalous-shelf');
    const importer = button('anomalous-shelf-import', t('homeImportModels'), () => pickModelFiles(owner));
    importer.title = t('importChipTitle');
    const head = el('div', 'anomalous-shelf-title');
    head.append(el('h2', '', t('shelfTitle')), el('p', '', t('shelfLead')), importer);
    const tiles = el('div', 'anomalous-shelf-tiles');
    let shown = '';
    const draw = (found) => {
        shown = JSON.stringify(found);
        tiles.replaceChildren(...KINDS.map(entry => tile(owner, entry, found?.[entry.kind])));
    };
    root.append(head, tiles);
    draw(last);
    fetch('/anomalous/shelf', { cache: 'no-store' }).then(response => (response.ok ? response.json() : null)).then((found) => {
        if (!found) return;
        last = found;
        if (root.isConnected && JSON.stringify(found) !== shown) draw(found); // the pictures stay when nothing changed
    }).catch(() => { /* the tiles still open their pages */ });
    return root;
}

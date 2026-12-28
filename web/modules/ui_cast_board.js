/**
 * The other tab of an opened card (ui_cast_sheet.js): every picture to look at, copies of the card's own, and every picture drawn
 * with it, from the gallery. A drawn one becomes the cover, a reference, an outfit or a pose, or goes to an AI, from the
 * picture itself.
 */

import { translate as t } from './locales.js';
import { handPicturesToAi } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { pictureTile } from './ui_ai_gallery_pick.js';
import { openPictures } from './ui_ai_images.js';
import { castPart, stillIn } from './ui_cast_tiles.js';
import { keptPictureUrl } from './ui_combo_cover.js';
import { button, el, namedButton } from './ui_dom.js';

/** A picture of the board; `ways`: [[label, run]], shown over it while it is pointed at. */
function boardTile(picture, ways) {
    const tile = el('div', 'amb-cast-board-tile');
    const does = el('div', 'amb-cast-board-ways');
    does.append(...ways.map(([label, run]) => button('', label, run)));
    tile.append(picture, does);
    return tile;
}

/** The board of card `note`. `on`: { made(): the pictures drawn, addRef(), dropRef(name), cover({ pic } or { image }), ref(image), item(kind, image) }. { element, draw() }. */
export function castBoard(owner, note, { on }) {
    const { data } = note;
    const element = el('div', 'amb-cast-board');

    function draw() {
        const refs = Array.isArray(data.refs) ? data.refs : [], images = on.made();
        const looked = castPart(t('castBoardRefs'), t('castBoardRefsSub'), button('amb-cast-tool', `＋ ${t('castRefsAdd')}`, on.addRef));
        const drawn = castPart(t('castMade'), images.length ? t('castMadeSub') : '');
        const kept = el('div', 'amb-cast-board-grid');
        kept.append(...refs.map((name) => {
            const shown = namedButton('amb-cast-board-picture', '', () => owner.showGalleryViewer(keptPictureUrl(name), false), t('drawSee'));
            stillIn(shown, keptPictureUrl(name));
            const tile = boardTile(shown, [[t('castKeepCover'), () => on.cover({ pic: name })]]);
            const out = namedButton('amb-cast-board-out', '', () => on.dropRef(name), t('castRefOut'));
            out.append(icon('close', 13));
            tile.append(out);
            return tile;
        }));
        const made = el('div', 'amb-cast-board-grid');
        made.append(...images.map((image) => {
            const shown = pictureTile(image, () => openPictures(owner, images, image));
            const tile = boardTile(shown, [[t('castKeepCover'), () => on.cover({ image })], [t('castKeepRef'), () => on.ref(image)],
                ...(data.about === 'character' ? ['outfits', 'poses'].map(kind => [t(`castKeep_${kind}`), () => on.item(kind, image)]) : []),
                [t('castAiChange'), () => void handPicturesToAi([[image.subfolder, image.filename].filter(Boolean).join('/')])]]);
            shown.querySelector('img').onerror = () => tile.remove(); // cleared from the gallery since
            return tile;
        }));
        looked.append(refs.length ? kept : el('p', 'amb-cast-quiet', t('castRefsLead')));
        drawn.append(images.length ? made : el('p', 'amb-cast-quiet', t('castMadeNone')));
        element.replaceChildren(looked, drawn);
    }
    return { element, draw };
}

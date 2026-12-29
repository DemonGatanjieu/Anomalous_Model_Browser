/**
 * The left side of an opened card (ui_cast_sheet.js), in sight while the right scrolls: the picture large; what is put together
 * for the canvas or an AI, a line for each thing chosen, let go by its ×; and a few of the pictures to look at. Also the soft
 * light behind the page, in the colour of the picture.
 */

import { controlOf } from './cast_cards.js';
import { translate as t } from './locales.js';
import { openPictures } from './ui_ai_images.js';
import { stillIn } from './ui_cast_tiles.js';
import { keptPictureUrl, outputPictureOf, paintComboCover } from './ui_combo_cover.js';
import { button, el, namedButton } from './ui_dom.js';

const REFS_SHOWN = 3;

/** The colour of a loaded picture as "r g b", its strong colours counting most; '' when it cannot be read. */
function colourOf(img) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let pixels;
    try {
        ctx.drawImage(img, 0, 0, 12, 12);
        pixels = ctx.getImageData(0, 0, 12, 12).data;
    } catch {
        return ''; // from another site: its pixels are not ours to read
    }
    const sum = [0, 0, 0, 0];
    for (let at = 0; at < pixels.length; at += 4) {
        const [r, g, b] = pixels.slice(at, at + 3), weight = Math.max(r, g, b) - Math.min(r, g, b) + 4;
        [r, g, b].forEach((value, channel) => { sum[channel] += value * weight; });
        sum[3] += weight;
    }
    return sum.slice(0, 3).map(value => Math.round(value / sum[3])).join(' ');
}

/**
 * The left side of card `note`. `choice`: castChoice's; `on`: { cover(): another one is picked, let(row), clear(), show(row), board(),
 * addRef(), light(colour) }. { element, picture(), chosen(), refs() }.
 */
export function castPortrait(owner, note, { choice, index, on }) {
    const { data } = note;
    const element = el('div', 'amb-cast-left');

    const frame = el('div', 'amb-cast-picture');
    const picture = button('amb-cast-picture-shown', '', () => {
        if (data.cover_pic) return void owner.showGalleryViewer(keptPictureUrl(data.cover_pic), false);
        const image = outputPictureOf(data);
        return image ? openPictures(owner, [image], image) : on.cover();
    }, t('drawSee'));
    picture.addEventListener('load', ({ target }) => { if (target.tagName === 'IMG') on.light(colourOf(target)); }, true);
    frame.append(picture, button('amb-cast-picture-change', t('coverChange'), on.cover));

    /** A small card of the side: `title`, `way` at the end of its line, and what it holds. */
    function side(title, way, ...content) {
        const card = el('section', 'amb-cast-side');
        const head = el('div', 'amb-cast-side-head');
        head.append(el('h3', '', title), ...(way ? [way] : []));
        card.append(head, ...content);
        return card;
    }

    const put = el('div');
    function paintChosen() {
        const picked = choice.rows.map(row => [row, choice.chosen(row)]).filter(([, entry]) => entry);
        if (!picked.length) return void put.replaceChildren(side(t('castPutTitle'), null, el('p', 'amb-cast-side-note', t(`castPutHint_${data.about}`))));
        const list = el('dl', 'amb-cast-put');
        for (const [row, entry] of picked) {
            const control = controlOf(entry.item);
            const line = el('div'), value = el('dd');
            value.append(button('', control ? `${entry.name} [${t(`castControl_${control.kind}`)}]` : entry.name, () => on.show(row)), namedButton('amb-cast-out', '×', () => on.let(row), t('castLetGo')));
            line.append(el('dt', '', t(`castPut_${row}`)), value);
            list.append(line);
        }
        put.replaceChildren(side(t('castPutTitle'), button('amb-cast-link', t('castPutClear'), on.clear), list));
    }

    const seen = el('div');
    function paintRefs() {
        const refs = Array.isArray(data.refs) ? data.refs : [];
        const title = refs.length ? t('castRefsCount', { count: refs.length }) : t('castRefs');
        if (!refs.length) return void seen.replaceChildren(side(title, button('amb-cast-link', `＋ ${t('castRefsAdd')}`, on.addRef), el('p', 'amb-cast-side-note', t('castRefsNote'))));
        const line = el('div', 'amb-cast-mini');
        line.append(...refs.slice(0, REFS_SHOWN).map((name) => {
            const tile = namedButton('', '', () => owner.showGalleryViewer(keptPictureUrl(name), false), t('drawSee'));
            stillIn(tile, keptPictureUrl(name));
            return tile;
        }));
        seen.replaceChildren(side(title, button('amb-cast-link', t('castRefsAll'), on.board), line, el('p', 'amb-cast-side-note', t('castRefsNote'))));
    }

    element.append(frame, put, seen);
    return { element, picture: () => paintComboCover(picture, data, { index, words: t('deckNoCover') }), chosen: paintChosen, refs: paintRefs };
}

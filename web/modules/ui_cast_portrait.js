/**
 * The left side of an opened card (ui_cast_sheet.js), in sight while the right scrolls: the picture large, the one just drawn in its
 * place with what to do with it; what is put together for the next one, a line a kind, each let go by its ×; and a few of
 * the pictures to look at. Also the soft light behind the page, in the colour of the picture.
 */

import { outputPicture } from './ai_task_view.js';
import { controlOf } from './cast_cards.js';
import { translate as t } from './locales.js';
import { openPictures, showPicture } from './ui_ai_images.js';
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
 * The left side of card `note`. `choice`: castChoice's; `on`: { cover(): another one is picked, keep(kind, image): the drawn picture is kept as 'cover' or 'refs', back():
 * the cover again, let(row), clear(), show(row), board(), addRef(), made(): the pictures drawn, light(colour) }. { element, picture(fresh), chosen(), refs() }.
 */
export function castPortrait(owner, note, { choice, index, on }) {
    const { data } = note;
    const element = el('div', 'amb-cast-left');
    let fresh = null; // the picture just drawn, in place of the cover

    const frame = el('div', 'amb-cast-picture');
    const picture = button('amb-cast-picture-shown', '', () => {
        if (fresh) return openPictures(owner, on.made(), fresh);
        if (data.cover_pic) return void owner.showGalleryViewer(keptPictureUrl(data.cover_pic), false);
        const image = outputPictureOf(data);
        return image ? openPictures(owner, [image], image) : on.cover();
    }, t('drawSee'));
    picture.addEventListener('load', ({ target }) => { if (target.tagName === 'IMG') on.light(colourOf(target)); }, true);
    const change = button('amb-cast-picture-change', t('coverChange'), on.cover);
    const mark = el('span', 'amb-cast-picture-fresh', `✓ ${t('castFreshMark')}`);
    frame.append(picture, change, mark);
    const said = el('div', 'amb-cast-fresh');

    function paintPicture(drawn = null) {
        fresh = drawn;
        if (fresh) {
            const img = el('img');
            img.alt = '';
            showPicture(img, fresh);
            picture.replaceChildren(img);
            picture.classList.remove('is-pose');
        } else {
            paintComboCover(picture, data, { index, words: t('deckNoCover') });
        }
        change.hidden = Boolean(fresh);
        mark.hidden = said.hidden = !fresh;
        if (!fresh) return;
        const kept = outputPicture(fresh); // one a workflow only previews is gone with ComfyUI
        said.replaceChildren(el('span', '', t('castFresh')), ...(kept ? [button('', t('castKeepCover'), () => on.keep('cover', fresh)), button('', t('castKeepRef'), () => on.keep('refs', fresh))] : []),
            button('', t('castBackToCover'), on.back));
    }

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
        const list = el('dl', 'amb-cast-put');
        for (const row of choice.rows) {
            const entry = choice.chosen(row);
            const value = el('dd', entry ? 'is-there' : '');
            if (entry) {
                const control = controlOf(entry.item);
                const name = button('', control ? `${entry.name} [${t(`castControl_${control.kind}`)}]` : entry.name, () => on.show(row));
                value.append(name, namedButton('amb-cast-out', '×', () => on.let(row), t('castLetGo')));
            } else {
                value.append(t('castPutNone'));
            }
            list.append(el('dt', '', t(`castPut_${row}`)), value);
        }
        put.replaceChildren(side(t('castPutTitle'), choice.any() ? button('amb-cast-link', t('castPutClear'), on.clear) : null, list));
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

    element.append(frame, said, put, seen);
    return { element, picture: paintPicture, chosen: paintChosen, refs: paintRefs };
}

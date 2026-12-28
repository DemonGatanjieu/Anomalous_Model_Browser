/**
 * An opened card of the Characters page: who it is, not what is loaded. The picture large on the left with the reference
 * pictures under it; on the right the name, what they are known by (ui_cast_traits.js), a note and, folded away, the models, then a row of pictures each for outfits,
 * poses, styles and scenes, one of a row chosen, and the pictures made; at the foot a line to write in and the button that draws
 * them (ui_cast_draw.js). A style and a scene open the same way, asking whom to draw. All words and strengths
 * are behind ⋯, in the combo's editor. Every change saves itself; what is chosen lasts as long as the page.
 */

import { outputPicture, uniquePictures } from './ai_task_view.js';
import { addTraits, isCast, itemWords, itemsOf, traitsOf } from './cast_cards.js';
import { keepPicture } from './cast_from_picture.js';
import { PARTS, partsOf } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { getCombo, readCombos } from './image_keep.js';
import { translate as t } from './locales.js';
import { castDraw } from './ui_cast_draw.js';
import { makeCard, makeItem, wordsShown } from './ui_cast_make.js';
import { castRow, castTile, plusTile, stillIn } from './ui_cast_tiles.js';
import { castTraits } from './ui_cast_traits.js';
import { castModels } from './ui_cast_models.js';
import { pictureTile } from './ui_ai_gallery_pick.js';
import { openPictures, showPicture } from './ui_ai_images.js';
import { keptPictureUrl, outputPictureOf, paintComboCover, pickComboCover, pickedPicture, picturesWith } from './ui_combo_cover.js';
import { drawComboTitle } from './ui_combo_head.js';
import { pickCover } from './ui_cover_pick.js';
import { button, el } from './ui_dom.js';
import { scheduleComboSave } from './ui_notebooks.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const MADE_KEPT = 48; // pictures a card remembers it made
const NOTE_CHARS = 2000;
const OWN = 'own:'; // before the id of a style a character has itself; without it, a style's card

const picks = new Map(); // a card's file → what is chosen in its rows: { outfits, poses (ids), style, scene, character (files) }
const opened = new Set(); // the rows shown to their end

/** What is chosen when a card is opened first: a character as its picture has it. */
const firstPicks = data => ({ outfits: itemsOf(data, 'outfits')[0]?.id || '', style: itemsOf(data, 'styles')[0] ? OWN + itemsOf(data, 'styles')[0].id : '' });

/**
 * Draws card `note` in `host`. `index`: modelIndex's or null; `scope`: this view's. Returns { place(), pickCover() }: puts what is
 * chosen on the canvas, opens the window for another cover. `inside()` opens the combo's editor.
 */
export function renderCastSheet(owner, host, note, { index, scope, inside }) {
    const { data, filename } = note;
    const { about } = data;
    if (!picks.has(filename)) picks.set(filename, firstPicks(data));
    const pick = picks.get(filename);
    const keep = () => void owner.saveCurrentNotebook(note);
    const others = new Map(); // a card of another kind → its whole file, once it is chosen
    let cards = []; // every card of the page: { filename, name, card }
    let fresh = null; // the picture just drawn, in place of the cover
    let found = []; // of the gallery, made with its words

    // ---- the picture, and those to look at ----
    const left = el('div', 'amb-cast-left');
    const frame = el('div', 'amb-cast-picture');
    const picture = button('amb-cast-picture-shown', '', seePicture);
    const change = button('amb-combo-side-change', t('coverChange'), pickAnother);
    const said = el('div', 'amb-cast-fresh');
    const refs = el('div');
    frame.append(picture, change);
    left.append(frame, said, refs);

    function pickAnother() {
        pickComboCover(note, Promise.resolve(madeOf()), (kept) => {
            Object.assign(data, kept);
            fresh = null;
            keep();
            paintPicture();
        });
    }
    function seePicture() {
        if (fresh) return openPictures(owner, madeOf(), fresh);
        if (data.cover_pic) return void owner.showGalleryViewer(keptPictureUrl(data.cover_pic), false);
        const image = outputPictureOf(data);
        return image ? openPictures(owner, [image], image) : pickAnother();
    }
    function paintPicture() {
        if (fresh) {
            const img = el('img');
            img.alt = '';
            showPicture(img, fresh);
            picture.replaceChildren(img);
            picture.classList.remove('is-pose');
        } else {
            paintComboCover(picture, data, { index, words: t('deckNoCover') });
        }
        picture.title = t('drawSee');
        change.hidden = Boolean(fresh);
        said.hidden = !fresh;
        if (!fresh) return;
        const kept = outputPicture(fresh); // one a workflow only previews is gone with ComfyUI
        const use = button('anomalous-draw-small', t('castKeepIt'), () => openPopupMenu(use, [
            { label: t('castKeepCover'), run: () => void keepFresh(name => Object.assign(data, { cover_pic: name, cover_image: outputPicture(fresh), cover_data: '' }), true) },
            { label: t('castKeepRef'), run: () => void keepFresh((name) => { data.refs = [...new Set([...(data.refs || []), name])]; }) },
            ...(about === 'character' ? ['outfits', 'poses'].map(kind => ({ label: t(`castKeep_${kind}`), run: () => addItem(kind, { image: fresh }) })) : []),
        ]));
        use.setAttribute('aria-haspopup', 'menu');
        said.replaceChildren(el('span', '', t('castFresh')), ...(kept ? [use] : []), button('amb-cast-link', t('castBackToCover'), () => {
            fresh = null;
            paintPicture();
        }));
    }
    /** Keeps the drawn picture with the card: `put(name of its copy)`. */
    async function keepFresh(put, cover = false) {
        try {
            put(await keepPicture({ image: fresh }));
        } catch (error) {
            console.error('[AMB] The picture could not be kept:', error);
            return void showWorkbenchToast(t('castMakeFailed'));
        }
        if (cover) fresh = null;
        keep();
        paintPicture();
        paintRefs();
        showWorkbenchToast(t('castKept'));
    }
    function paintRefs() {
        const tiles = (Array.isArray(data.refs) ? data.refs : []).map(name => castTile({
            paint: box => stillIn(box, keptPictureUrl(name)), title: t('drawSee'), press: () => owner.showGalleryViewer(keptPictureUrl(name), false),
            edit: { label: t('castRefOut'), icon: 'close', run: () => {
                data.refs = data.refs.filter(other => other !== name);
                keep();
                paintRefs();
            } },
        }));
        refs.replaceChildren(castRow({ label: t('castRefs'), note: t('castRefsNote'), tiles, open: opened, last: plusTile(t('castAdd'), () => pickCover({
            title: t('castRefsPick'), lead: t('castRefsLead'), many: true,
            async take(picked) {
                const name = await keepPicture(await pickedPicture(picked));
                data.refs = [...new Set([...(data.refs || []), name])];
                keep();
                paintRefs();
            },
        })) }));
    }

    // ---- who it is ----
    const right = el('div', 'amb-cast-right');
    const title = el('div', 'amb-cast-title');
    drawComboTitle(owner, title, note, () => bar.paint());
    const traits = el('div');
    const paintTraits = () => traits.replaceChildren(castTraits(data, { signal: scope.signal, changed() {
        keep();
        bar.paint();
        models?.look();
    } }));
    // Its models: a node group's are nodes, so those are looked at in its editor.
    const models = data.kind === STRUCTURED ? null : castModels(data, { main: true, folded: true, words: { text: () => traitsOf(data).join(', '), add(text) {
        addTraits(data, text);
        keep();
        paintTraits();
        bar.paint();
    } }, changed(typing) {
        if (typing) return scheduleComboSave(owner, note);
        keep();
        bar.paint();
    } });
    const { main: mainInside, loras: lorasInside } = partsOf(data), countInside = lorasInside.length + Number(Boolean(mainInside));
    const extras = el('div', 'amb-cast-extras');
    const remark = el('div', 'amb-cast-remark');
    extras.append(remark, ...(models ? [models.element] : countInside ? [button('amb-cast-add is-there', t('castModelsCount', { count: countInside }), inside, t('castInsideHint'))] : []));
    function paintRemark(writing = false) {
        remark.classList.toggle('is-open', Boolean(data.note || writing));
        if (!data.note && !writing) return void remark.replaceChildren(button('amb-cast-add', `＋ ${t('deckNote')}`, () => paintRemark(true)));
        const words = el('textarea', 'amb-cast-note'); /* scroll-clip: none */
        words.rows = 1;
        words.maxLength = NOTE_CHARS;
        words.value = data.note || '';
        words.placeholder = t('castNoteHint');
        words.setAttribute('aria-label', t('deckNote'));
        words.onkeydown = (event) => { if (event.key !== 'Escape') event.stopPropagation(); };
        words.oninput = () => {
            data.note = words.value;
            scheduleComboSave(owner, note);
        };
        words.onblur = () => { if (!words.value.trim()) paintRemark(); };
        remark.replaceChildren(words);
        if (writing) words.focus();
    }
    const rows = el('div', 'amb-cast-rows');
    const shelf = el('div');
    right.append(title, traits, extras, rows, shelf);

    // ---- what to draw them in ----
    function choose(row, value) {
        pick[row] = pick[row] === value ? '' : value;
        paintRows();
        bar.paint();
        void readChosen();
    }
    function addItem(kind, start = null) {
        makeItem({ kind, picture: start, base: () => data.baseModel, made(item) {
            data[kind] = [...itemsOf(data, kind), item];
            pick[kind] = item.id;
            keep();
            paintRows();
            bar.paint();
        } });
    }
    function changeItem(kind, item, row) {
        const put = (list) => {
            data[kind] = list;
            keep();
            paintRows();
            bar.paint();
        };
        makeItem({ kind, item, base: () => data.baseModel, made: changed => put(itemsOf(data, kind).map(other => (other.id === item.id ? changed : other))), removed() {
            if ([item.id, OWN + item.id].includes(pick[row])) pick[row] = '';
            put(itemsOf(data, kind).filter(other => other.id !== item.id));
        } });
    }
    const itemTile = (kind, item, row, value) => castTile({
        name: item.name, title: item.words || item.name, picked: pick[row] === value, press: () => choose(row, value),
        paint: box => (item.pic ? stillIn(box, keptPictureUrl(item.pic), wordsShown(item)) : box.append(el('span', 'amb-cast-tile-words', wordsShown(item)))),
        edit: { label: t('castItemChange'), icon: 'pencil', run: () => changeItem(kind, item, row) },
    });
    const cardTiles = part => cards.filter(({ card }) => card.about === part).map(({ filename: file, name, card }) => castTile({
        name, title: card.note || name, picked: pick[part] === file, press: () => choose(part, file), paint: box => paintComboCover(box, card, { index, words: name }),
    }));
    const newCard = part => plusTile(t('castAdd'), () => makeCard({ about: part, async made({ filename: file }) {
        pick[part] = file;
        await readCards();
    } }));

    function paintRows() {
        const all = [];
        if (about === 'character') {
            for (const kind of ['outfits', 'poses']) {
                all.push(castRow({ label: t(`castRow_${kind}`), open: opened, tiles: itemsOf(data, kind).map(item => itemTile(kind, item, kind, item.id)), last: plusTile(t('castAdd'), () => addItem(kind)) }));
            }
        }
        for (const part of PARTS.filter(other => other !== about)) {
            const own = part === 'style' && about === 'character' ? itemsOf(data, 'styles').map(item => itemTile('styles', item, 'style', OWN + item.id)) : [];
            const tiles = [...own, ...cardTiles(part)];
            if (part === 'scene' && !tiles.length) continue; // it has its own tab; an empty row here would only ask for one
            all.push(castRow({ label: t(part === 'character' ? `castWho_${about}` : `castKind_${part}`), open: opened, tiles, last: newCard(part) }));
        }
        rows.replaceChildren(...all);
    }

    /** What is chosen, as the bar draws it. */
    function now() {
        const item = kind => (about === 'character' && itemsOf(data, kind).find(({ id }) => id === pick[kind])) || null;
        const outfit = item('outfits'), pose = item('poses');
        const chosen = [{ about, name: note.name, data }];
        const names = [outfit?.name, pose?.name];
        for (const part of PARTS.filter(other => other !== about)) {
            const value = pick[part] || '';
            const own = value.startsWith(OWN) && itemsOf(data, 'styles').find(({ id }) => OWN + id === value);
            const card = own ? { name: own.name, data: { promptEn: own.words || '', loras: own.loras || [], mainModel: own.mainModel || null, promptNegative: own.negative || '' } } : others.get(value);
            if (!card) continue;
            chosen.push({ about: part, name: card.name, data: card.data });
            names.push(card.name);
        }
        for (const item of [outfit, pose]) if (item?.loras?.length) chosen.push({ about: '', name: item.name, data: { loras: item.loras } });
        return { cards: chosen, extra: [itemWords(outfit), itemWords(pose)].filter(Boolean), names: names.filter(Boolean) };
    }

    // ---- what came of it ----
    const madeOf = () => uniquePictures([...(Array.isArray(data.made) ? data.made : []), ...found].map(outputPicture).filter(Boolean));
    function paintMade() {
        const images = madeOf();
        shelf.replaceChildren(...(images.length ? [castRow({ label: t('castMade'), open: opened, tiles: images.map((image) => {
            const tile = el('div', 'amb-cast-tile');
            const shown = pictureTile(image, () => openPictures(owner, images, image));
            shown.querySelector('img').onerror = () => tile.remove(); // cleared from the gallery since
            tile.append(shown);
            return tile;
        }) })] : []));
    }
    const bar = castDraw(owner, { index, file: filename, called: () => (about === 'character' ? note.name : ''), now, drawn(pictures) {
        data.made = uniquePictures([...pictures.map(outputPicture).filter(Boolean), ...(Array.isArray(data.made) ? data.made : [])]).slice(0, MADE_KEPT);
        fresh = pictures[0];
        keep();
        paintPicture();
        paintMade();
        sheet.scrollTo({ top: 0 }); // where it shows
    } });

    async function readChosen() {
        const wanted = PARTS.map(part => pick[part]).filter(value => value && !value.startsWith(OWN) && !others.has(value));
        await Promise.all(wanted.map(async (file) => {
            const read = await getCombo(file, scope.signal).catch(() => null);
            if (read) others.set(file, read);
        }));
        if (!scope.signal.aborted && wanted.length) bar.paint();
    }
    async function readCards() {
        const read = await readCombos(true).catch(() => ({ combos: [] }));
        if (scope.signal.aborted) return;
        cards = read.combos.filter(({ filename: file, card }) => isCast(card) && file !== filename);
        for (const part of PARTS) if (pick[part] && !pick[part].startsWith(OWN) && !cards.some(({ filename: file }) => file === pick[part])) pick[part] = '';
        paintRows();
        await readChosen();
        bar.paint();
    }

    const sheet = el('div', 'amb-cast-sheet');
    sheet.append(left, right);
    host.replaceChildren(sheet, bar.element);
    paintPicture();
    paintRefs();
    paintTraits();
    paintRemark();
    paintRows();
    paintMade();
    void readCards();
    picturesWith(data, scope.signal).then((images) => {
        if (scope.signal.aborted) return;
        found = images;
        paintMade();
    }, () => { /* the gallery could not be read: the card is the same without */ });
    return { place: bar.place, pickCover: pickAnother };
}

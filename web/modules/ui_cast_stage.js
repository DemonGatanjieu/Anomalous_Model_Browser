/**
 * The stage of an opened card (ui_cast_sheet.js): outfits, poses, styles and scenes, one kind in sight at a time, a tile each;
 * a press takes one or lets it go; a row with nothing in it shows pictures of the card, each made into one by a press. Under them what is chosen: its picture, its words to change where they stand, what of the
 * control library a pose is bound to, the notes on its models, and a word when it is for another base model than the card. A style
 * and a scene ask here whom to draw.
 */

import { controlOf, itemWords, noteOf, setControl, setNote, traitsOf } from './cast_cards.js';
import { modelRefs } from './combo_cards.js';
import { translate as t } from './locales.js';
import { modelName } from './model_names.js';
import { controlPicture, pickControl } from './ui_control_pick.js';
import { shownAs } from './ui_cast_make.js';
import { castPart, castTabs, castTag, castTile, growing, noteStrip, plusTile, stillIn } from './ui_cast_tiles.js';
import { keptPictureUrl, paintComboCover } from './ui_combo_cover.js';
import { button, el, namedButton } from './ui_dom.js';
import { openPopupMenu } from './ui_popup_menu.js';

const WORDS_CHARS = 2000;
const OWN = ['outfits', 'poses']; // rows of the character's own; the others are cards

const shown = new Map(); // a card's file → the row in sight

/** What a tile shows of an item without a picture: what it puts into the prompt. */
const wordsShown = item => (itemWords(item) || item.name).slice(0, 60);

/** The picture of `entry` (cast_choice.js) in `box`. */
function paintEntry(box, { name, item, card }, index) {
    if (card) return void paintComboCover(box, card, { index, words: name });
    const control = controlOf(item);
    if (item.pic) stillIn(box, keptPictureUrl(item.pic), wordsShown(item));
    else if (control) controlPicture(box, control, wordsShown(item));
    else box.append(el('span', 'amb-cast-tile-words', wordsShown(item)));
}

/**
 * The stage of card `note`. `choice`: castChoice's; `index`: modelIndex's; `family(refs)`: the base model of [[folder, path]]; `mine()`: the
 * one the card is for, '' when not known. `on`: { chosen(row), kept(), typed(), add(kind, { picture, control }), change(kind, item, row),
 * newCard(part, picture), open(file), pictures(): those of the card to begin a row with }. { element, draw(), show(row), pictures(): they
 * were read anew }.
 */
export function castStage(owner, note, { choice, index, family, mine, on }) {
    const { data, filename } = note;
    const { about } = data;
    const word = row => t(row === 'character' ? `castWho_${about}` : `castTab_${row}`);
    const element = castPart(t(`castStage_${about}`));
    const tabs = castTabs({ label: t(`castStage_${about}`), tabs: choice.rows.map(id => ({ id, label: word(id) })), pick: show, className: 'is-stage' });
    const lead = el('p', 'amb-cast-quiet amb-cast-tiles-lead');
    const grid = el('div', 'amb-cast-tiles');
    const under = el('div', 'amb-cast-chosen');
    element.append(tabs.element, lead, grid, under);
    const row = () => (choice.rows.includes(shown.get(filename)) ? shown.get(filename) : choice.rows[0]);

    function show(id) {
        shown.set(filename, id);
        draw();
    }

    const refsOf = ({ item, card }) => (card ? card.model_refs || [] : modelRefs({ loras: item.loras, mainModel: item.mainModel }));
    /** The base model an entry is of, and whether the card is for another. */
    function baseOf(entry) {
        const base = entry.card?.ecosystem || family(refsOf(entry));
        return { base, other: Boolean(base && mine() && base !== mine()) };
    }

    /** What goes with an entry, on its tile: a control, LoRAs, the base model it is of, in amber when the card is of another. */
    function badge(entry) {
        const { item, card } = entry, { base, other: warn } = baseOf(entry);
        const control = controlOf(item), count = refsOf(entry).filter(([folder]) => folder === 'loras').length;
        const says = [control && t(`castControl_${control.kind}`), item && count > 0 && (control ? `${count} LoRA` : t('castBadgeLora', { count })), (card || warn || item.mainModel) && base,
            (noteOf(item) || item?.loras?.some(noteOf)) && t('castBadgeNote')].filter(Boolean);
        return { text: says.join(' · ') || (item ? t('castBadgeWords') : ''), warn };
    }

    /** The tile of `picture` in a row with nothing in it yet; a press makes the first one of it. */
    function beginTile(id, picture, make) {
        const tile = castTile({ title: t(OWN.includes(id) ? `castItemNew_${id}` : `castNew_${id}`), paint: box => stillIn(box, shownAs(picture)), press: () => make(picture) });
        tile.classList.add('is-begin');
        tile.querySelector('img').onerror = () => { // cleared from the gallery since
            tile.remove();
            lead.hidden = !grid.querySelector('.is-begin');
        };
        return tile;
    }

    function drawTiles() {
        const id = row(), entries = choice.entries(id);
        const make = picture => (OWN.includes(id) ? on.add(id, { picture }) : on.newCard(id, picture));
        const begin = entries.length ? [] : on.pictures().map(picture => beginTile(id, picture, make));
        lead.hidden = !begin.length;
        lead.textContent = t(`castBegin_${id}`);
        const tiles = entries.map((entry) => {
            const picked = choice.chosen(id)?.value === entry.value;
            return castTile({ name: entry.name, title: (entry.item ? itemWords(entry.item) : entry.card.note) || entry.name, picked, badge: badge(entry), paint: box => paintEntry(box, entry, index),
                press: () => {
                    choice.toggle(id, entry.value);
                    on.chosen(id);
                    under.scrollIntoView({ block: 'nearest' }); // what it is, in sight at once
                } });
        });
        const label = t(begin.length && id === 'outfits' ? 'castPlusOwn' : `castPlus_${id}`);
        const plus = id === 'poses' ? plusTile(label, node => openPopupMenu(node, [
            { label: t('castPoseControl'), title: t('castPoseControlHint'), run: () => pickControl(owner, control => on.add('poses', { control })) },
            { label: t('castPoseWords'), title: t('castPoseWordsHint'), run: () => on.add('poses') },
        ])) : plusTile(label, () => make(null));
        const at = [...grid.querySelectorAll('button')].indexOf(document.activeElement); // the one pressed keeps the keyboard
        grid.replaceChildren(...begin, ...tiles, plus);
        if (at >= 0) grid.querySelectorAll('button')[at]?.focus({ preventScroll: true });
    }

    /** What a pose follows of the control library, with another in its place or none. */
    function controlLine(item) {
        const control = controlOf(item);
        const bind = () => pickControl(owner, (picked) => {
            setControl(item, picked);
            on.kept();
            draw();
        });
        if (!control) return [button('amb-cast-tool', `＋ ${t('castPoseBind')}`, bind, t('castPoseControlHint'))];
        const tag = castTag(t('castPoseBound', { kind: t(`castControl_${control.kind}`), name: control.name || control.id }), 'accent');
        tag.append(namedButton('amb-cast-out', '×', () => {
            setControl(item, null);
            on.kept();
            draw();
        }, t('castPoseUnbind')));
        return [tag, button('amb-cast-link', t('castPoseOther'), bind)];
    }

    function ofItem({ name, kind, item }, id) {
        const words = growing('amb-cast-chosen-words', { value: item.words || '', label: t('castWords'), hint: controlOf(item) ? t('castWordsControl') : t('castWordsName', { name }), most: WORDS_CHARS, typed: (text) => {
            item.words = text;
            on.typed();
        } });
        words.onchange = drawTiles; // a tile without a picture shows its words
        const models = [...(item.mainModel ? [[item.mainModel, t('mainModel')]] : []), ...(item.loras || []).map(lora => [lora, lora.strength ?? 1])];
        const strips = models.map(([model, said]) => noteStrip({ lead: `${modelName(model.metadata, model.filename)} (${said})`, value: noteOf(model), hint: t('castNoteHint'), typed: (text) => {
            setNote(model, text);
            on.typed();
        } }));
        if (kind === 'styles') strips.push(noteStrip({ value: noteOf(item), hint: t('castNoteHintStyle'), typed: (text) => {
            setNote(item, text);
            on.typed();
        } }));
        const line = el('div', 'amb-cast-chosen-line');
        line.append(...(kind === 'poses' ? controlLine(item) : []));
        return { ways: [button('amb-cast-link', t('castItemChange'), () => on.change(kind, item, id))], rest: [words, ...(line.childElementCount ? [line] : []), ...strips] };
    }

    function ofCard({ value, card }) {
        const held = choice.whole.get(value)?.data;
        const said = held ? traitsOf(held).join(', ') : card.prompt || '';
        return { ways: [button('amb-cast-link', t('castOpenCard'), () => on.open(value))], rest: [...(said ? [el('p', 'amb-cast-chosen-said', said)] : []), ...(card.note ? [noteStrip({ value: card.note })] : [])] };
    }

    function drawChosen() {
        const id = row(), entry = choice.chosen(id);
        under.hidden = !entry;
        if (!entry) return;
        const picture = el('div', 'amb-cast-chosen-picture');
        const control = controlOf(entry.item);
        if (control) controlPicture(picture, control);
        else paintEntry(picture, entry, index);
        const { ways, rest } = entry.item ? ofItem(entry, id) : ofCard(entry);
        const head = el('div', 'amb-cast-chosen-head');
        const does = el('span', 'amb-cast-chosen-ways');
        does.append(...ways, button('amb-cast-link', t('castLetGo'), () => {
            choice.choose(id, '');
            on.chosen(id);
        }));
        head.append(el('strong', '', t('castChosen', { name: entry.name })), does);
        const copy = el('div', 'amb-cast-chosen-copy');
        const { base, other } = baseOf(entry);
        copy.append(head, ...(other ? [el('p', 'amb-cast-other', `⚠ ${t('castOtherBase', { name: entry.name, base, family: mine() })}`)] : []), ...rest);
        under.replaceChildren(picture, copy);
    }

    function draw() {
        tabs.show(row());
        for (const id of choice.rows) tabs.count(id, choice.entries(id).length);
        drawTiles();
        drawChosen();
    }

    return { element, draw, show, pictures: () => { if (!choice.entries(row()).length) drawTiles(); } };
}

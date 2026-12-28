/**
 * What is chosen on an opened card of the Characters page (ui_cast_sheet.js): one of each row, an outfit and a pose of the
 * character's own, a style (their own or a style's card), a scene, or for a style and a scene whom to draw; and what all of it
 * together puts into a picture. Lasts as long as the page, a card at a time. No DOM.
 */

import { controlOf, itemWords, itemsOf } from './cast_cards.js';
import { PARTS } from './combo_cards.js';

const OWN = 'own:'; // before the id of a style a character has itself; without it, a style's card

const picks = new Map(); // a card's file → { row: value }

/** The rows of a card of `about`: what can be chosen beside it. */
const rowsOf = about => (about === 'character' ? ['outfits', 'poses', 'style', 'scene'] : PARTS.filter(part => part !== about));

/** What is chosen when a card is opened first: a character as its picture has it. */
const firstPicks = data => ({ outfits: itemsOf(data, 'outfits')[0]?.id || '', style: itemsOf(data, 'styles')[0] ? OWN + itemsOf(data, 'styles')[0].id : '' });

/** The choice on card `note` ({ filename, name, data }). `cards` is every card of the page, { filename, name, card }, once read. */
export function castChoice(note) {
    const { data, filename } = note;
    const { about } = data;
    if (!picks.has(filename)) picks.set(filename, firstPicks(data));
    const pick = picks.get(filename);
    const rows = rowsOf(about);
    const whole = new Map(); // a card's file → all of it, once it was chosen
    let cards = [];

    /** What row `row` has: { value, name, kind, item } for one of the character's own, { value, name, card } for a card. */
    function entries(row) {
        const kind = row === 'style' ? 'styles' : row;
        const own = about === 'character' ? itemsOf(data, kind) : [];
        return [...own.map(item => ({ value: row === 'style' ? OWN + item.id : item.id, name: item.name, kind, item })),
            ...cards.filter(({ card }) => card.about === row).map(({ filename: value, name, card }) => ({ value, name, card }))];
    }
    const chosen = row => (pick[row] && entries(row).find(({ value }) => value === pick[row])) || null;

    /** What is chosen, as it is drawn: { cards: [{ name, about, data }], extra: words behind the character's, chips: [{ name, control }],
     * control: what of the control library the pose is bound to }. A card not read yet has its name only. */
    function now() {
        const found = rows.map(chosen).filter(Boolean), worn = ({ kind }) => kind === 'outfits' || kind === 'poses';
        const drawn = [{ about, name: note.name, data }];
        for (const { value, name, item, card } of found.filter(entry => !worn(entry))) {
            if (item) drawn.push({ about: 'style', name, data: { promptEn: item.words || '', loras: item.loras || [], mainModel: item.mainModel || null, promptNegative: item.negative || '' } });
            else if (whole.has(value)) drawn.push({ about: card.about, name, data: whole.get(value).data });
        }
        const own = found.filter(worn).map(({ item }) => item);
        for (const item of own) if (item.loras?.length) drawn.push({ about: '', name: item.name, data: { loras: item.loras } });
        const control = own.map(controlOf).find(Boolean) || null;
        return { cards: drawn, extra: own.map(itemWords).filter(Boolean), control, chips: [{ name: note.name }, ...found.map(({ name, item }) => ({ name, control: controlOf(item) }))] };
    }

    return {
        rows, entries, chosen, now, whole,
        choose: (row, value) => { pick[row] = value; },
        toggle: (row, value) => { pick[row] = pick[row] === value ? '' : value; },
        clear: () => { for (const row of rows) pick[row] = ''; },
        any: () => rows.some(row => chosen(row)),
        ownStyle: item => OWN + item.id,
        /** The cards there are now; what was chosen and is no more is let go. */
        take(read) {
            cards = read.filter(({ filename: file }) => file !== filename);
            for (const row of rows) if (pick[row] && !chosen(row)) pick[row] = '';
        },
        /** The files of the cards chosen and not read whole yet. */
        unread: () => rows.map(chosen).filter(entry => entry?.card && !whole.has(entry.value)).map(({ value }) => value),
    };
}

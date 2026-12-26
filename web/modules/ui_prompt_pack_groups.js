/**
 * The word packs in one prompt box (ui_prompt_box_editor.js). They are read from the box's text at every draw
 * (prompt_model_words.js), nothing about them is kept with the prompt; only which ones were in is remembered while the
 * box is there, so one that loses a word is still known. Tags of a pack that stand together are drawn in one frame
 * under the model's cover, the pack's name and the model's: its × takes the whole pack out, and where words are
 * missing it says how many and puts them back.
 */

import { translate as t } from './locales.js';
import { fillPack, isWhole, packRuns, packsIn, putSet, takePack } from './prompt_model_words.js';
import { smallCover } from './ui_prompt_model_covers.js';
import { splitPrompt } from './prompt_tags.js';
import { button, el, namedButton } from './ui_dom.js';

/**
 * `packs()` gives the packs the canvas's models have ([{ id, label, model, title, cover, words, loose }]),
 * `change(edit)` changes the box's text by `edit(text)`. Returns { look(text) (those in it, packsIn), toggled(text, id)
 * (the text with a pack put in, filled up or, whole, taken out), wrap(text, chips, covers) (the chips with frames
 * around the packs'; `covers` drawn before are used again, so they do not blink) }.
 */
export function createPackGroups({ packs, change }) {
    let known = new Set(); // the ids of those in at the last look

    function look(text) {
        const found = packsIn(text, packs(), known);
        known = new Set(found.filter(pack => !pack.loose).map(pack => pack.id));
        return found;
    }

    function take(text, id) {
        const found = look(text);
        const pack = found.find(item => item.id === id);
        known.delete(id);
        return pack ? takePack(text, pack, found) : text;
    }

    function fill(text, id) {
        const found = look(text);
        const pack = found.find(item => item.id === id);
        return pack ? fillPack(text, pack, found) : text;
    }

    function frame(pack, chips, covers) {
        const whole = isWhole(pack);
        const node = el('div', `anomalous-ps-group${whole ? '' : ' is-short'}`);
        node.setAttribute('role', 'group');
        node.setAttribute('aria-label', t('promptPackOf', { name: pack.label, model: pack.model }));
        const head = el('div', 'anomalous-ps-group-head');
        const drawn = covers.findIndex(cover => cover.dataset.cover === pack.cover && cover.dataset.model === pack.title);
        const cover = drawn < 0 ? smallCover(pack.cover, pack.title) : covers.splice(drawn, 1)[0];
        cover.dataset.model = pack.title;
        const name = el('div', 'anomalous-ps-group-name');
        name.append(el('b', '', pack.label), el('span', '', pack.model));
        name.title = `${pack.label}\n${pack.title}\n${pack.words.join(', ')}`;
        head.append(cover, name);
        if (!whole) {
            head.append(button('anomalous-ps-group-fill', t('promptPackFill', { count: pack.missing.length }), () => change(text => fill(text, pack.id)),
                t('promptPackFillHint', { words: pack.missing.join(', ') })));
        }
        head.append(namedButton('anomalous-ps-group-x', '×', () => change(text => take(text, pack.id)), t('promptPackTake', { name: pack.label })));
        const words = el('div', 'anomalous-ps-group-words');
        words.append(...chips);
        node.append(head, words);
        return node;
    }

    return {
        look,
        toggled(text, id) {
            const pack = look(text).find(item => item.id === id);
            if (!pack) return putSet(text, packs().find(item => item.id === id)?.words || []);
            return pack.missing.length ? fill(text, id) : take(text, id);
        },
        wrap: (text, chips, covers) => packRuns(splitPrompt(text).items.map(item => item.text), look(text)).flatMap(({ pack, from, to }) => {
            const own = chips.slice(from, to + 1);
            return pack ? [frame(pack, own, covers)] : own;
        }),
    };
}

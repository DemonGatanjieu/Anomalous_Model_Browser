/**
 * What a card is known by (特征, ui_cast_sheet.js): its own words, one by one, in the user's language where their meaning is
 * known; × takes one out, 「＋ 特征」 opens a line to write more in, with what else its picture's prompt said to add by a press.
 */

import { addTraits, dropTrait, leftOver, traitsOf } from './cast_cards.js';
import { translate as t } from './locales.js';
import { fetchGlosses, glossOf, pageGlossLang } from './prompt_gloss.js';
import { promptTagsOf } from './prompt_tags.js';
import { button, el, namedButton } from './ui_dom.js';
import { loadPromptPrefs } from './ui_prompt_view.js';

const OFFERED = 14;
const SENTENCE = 46; // characters from which a word is shown as a line of its own

/** The traits of card `data`; `changed()` once one came or went; `signal` ends with the page. */
export function castTraits(data, { changed, signal }) {
    const root = el('section', 'amb-cast-traits');
    const wanted = loadPromptPrefs().glossLang;
    const lang = wanted || pageGlossLang();
    const meaning = trait => (lang && glossOf(trait, lang)) || '';
    let writing = false, drawing = false;

    function change(work) {
        work();
        changed();
        draw();
    }

    function word(trait) {
        const said = meaning(trait);
        const node = el('span', `amb-cast-trait${trait.length > SENTENCE ? ' is-sentence' : ''}`);
        if (said) node.title = trait;
        node.append(el('span', '', said || trait), namedButton('amb-cast-trait-out', '×', () => change(() => dropTrait(data, trait)), t('castTraitOut')));
        return node;
    }

    function writer() {
        const field = el('input', 'amb-cast-trait-field');
        field.type = 'text';
        field.placeholder = t('castTraitHint');
        field.setAttribute('aria-label', t('castTraitAdd'));
        const add = () => {
            const text = field.value.trim();
            if (text) change(() => addTraits(data, promptTagsOf(text).join(', ')));
        };
        field.onkeydown = (event) => {
            event.stopPropagation(); // the page's number keys, and its Esc
            if (event.key === 'Enter' && !event.isComposing) add();
            if (event.key === 'Escape') {
                field.value = '';
                field.blur();
            }
        };
        field.onblur = () => {
            if (drawing) return; // the line is only drawn anew
            writing = false;
            if (field.value.trim()) add();
            else draw();
        };
        return field;
    }

    function draw() {
        drawing = true;
        const traits = traitsOf(data);
        const line = el('div', 'amb-cast-trait-line');
        line.append(...traits.map(word));
        const field = writing ? writer() : null;
        line.append(field || button('amb-cast-add', `＋ ${t('castTrait')}`, () => {
            writing = true;
            draw();
        }));
        if (lang && !writing && traits.some(trait => glossOf(trait, lang) === undefined)) line.append(asking(traits));
        root.replaceChildren(line);
        drawing = false;
        const offered = writing ? leftOver(data).slice(0, OFFERED) : [];
        if (offered.length) {
            const more = el('div', 'amb-cast-offered');
            more.append(el('span', '', t('castTraitOffered')), ...offered.map((piece) => {
                const node = button('amb-cast-offer', `＋ ${meaning(piece) || piece}`, () => change(() => addTraits(data, piece)), piece);
                node.onpointerdown = event => event.preventDefault(); // the line stays open for the next
                return node;
            }));
            root.append(more);
        }
        field?.focus();
    }

    /** Meanings come from the translation service, so only when asked for, or when the user has them shown on every prompt. */
    function asking(traits) {
        const ask = button('amb-cast-link', t('aiTagsMeaning'), async () => {
            ask.disabled = true;
            ask.textContent = t('aiTagsMeaningLoading');
            const ok = await fetchGlosses(traits, lang, signal);
            if (signal.aborted || !root.isConnected) return;
            if (ok && !writing) return draw();
            ask.disabled = false;
            ask.textContent = t('aiTagsMeaningFailed');
        }, t('aiTagsMeaningHint'));
        return ask;
    }

    draw();
    if (wanted) queueMicrotask(() => root.querySelector('.amb-cast-link')?.click());
    return root;
}

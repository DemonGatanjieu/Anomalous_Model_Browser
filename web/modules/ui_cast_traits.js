/**
 * The core prompt of an opened card (ui_cast_sheet.js): the words that go into every picture of it. One text in the card, shown
 * two ways: word by word, × takes one out, a line adds more with what else its picture's prompt said to add by a press; or as
 * it is written, to change like any text. Their meaning in the user's language beside them when asked for. With no words yet
 * the card says so, with an AI to look at the picture for them. A negative prompt the card has stands under them.
 */

import { addTraits, besides, dropTrait, leftOver, places, traitsOf } from './cast_cards.js';
import { piecesOf } from './combo_cards.js';
import { translate as t } from './locales.js';
import { fetchGlosses, glossOf, pageGlossLang } from './prompt_gloss.js';
import { promptTagsOf } from './prompt_tags.js';
import { castPart, growing, writtenIn } from './ui_cast_tiles.js';
import { button, el, namedButton } from './ui_dom.js';
import { loadPromptPrefs } from './ui_prompt_view.js';

const OFFERED = 14;
const SENTENCE = 46; // characters from which a word is shown as a line of its own

const modes = new Map(); // a card's file → 'pieces' or 'text', once the user chose
let meant = null; // whether meanings are shown, on every card

/**
 * The core prompt of `data`, the card in `file`. `changed(typing)`: after every change; `extract()`: asks an AI to look at the
 * picture; `signal` ends with the page. { element, draw() }.
 */
export function castCore(data, { file, changed, extract, signal }) {
    const wanted = loadPromptPrefs().glossLang, lang = wanted || pageGlossLang();
    meant ??= Boolean(wanted);
    const meaning = piece => (meant && lang && glossOf(piece, lang)) || '';
    const mode = () => modes.get(file) || (places(data).some(place => piecesOf(place.get()).sentences) ? 'text' : 'pieces');

    const switches = el('div', 'amb-cast-switch');
    switches.setAttribute('role', 'group');
    switches.setAttribute('aria-label', t('castCoreAs'));
    switches.append(...['pieces', 'text'].map((as) => {
        const node = button('', t(`castCoreAs_${as}`), () => {
            modes.set(file, as);
            draw();
        });
        node.dataset.as = as;
        return node;
    }));
    const gloss = button('amb-cast-tool', '', () => {
        meant = !meant;
        void means();
    }, t('aiTagsMeaningHint'));
    gloss.hidden = !lang;
    const ask = button('amb-cast-tool is-ai', `✦ ${t('castExtract')}`, extract, t('castExtractHint'));
    const element = castPart(t(`castCore_${data.about}`), t(`castCoreSub_${data.about}`), switches, gloss, ask);
    const body = el('div', 'amb-cast-core'), others = el('div', 'amb-cast-besides');
    element.append(body, others);

    const none = el('div', 'amb-cast-guide');
    const copy = el('div', 'amb-cast-guide-copy');
    copy.append(el('strong', '', t('castCoreNone')), el('span', '', t('castCoreNoneHint')));
    none.append(copy, button('amb-cast-tool is-ai is-large', `✦ ${t('castExtract')}`, extract));

    // ---- word by word ----
    const line = el('div', 'amb-cast-trait-line');
    const field = writtenIn(el('input', 'amb-cast-trait-field'));
    Object.assign(field, { type: 'text', placeholder: t('castTraitHint') });
    field.setAttribute('aria-label', t('castTraitAdd'));
    const add = () => {
        const text = field.value.trim();
        field.value = '';
        if (text) change(() => addTraits(data, promptTagsOf(text).join(', ')));
    };
    field.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) add();
        if (event.key === 'Escape' && field.value) {
            event.stopPropagation();
            field.value = '';
        }
    });
    field.onblur = add;
    line.append(field);
    const offered = el('div', 'amb-cast-offered');

    function pill(trait) {
        const said = meaning(trait);
        const node = el('span', `amb-cast-trait${trait.length > SENTENCE ? ' is-sentence' : ''}`);
        if (said) node.title = trait;
        node.append(el('span', '', said || trait), namedButton('amb-cast-out', '×', () => change(() => dropTrait(data, trait)), t('castTraitOut')));
        return node;
    }
    function drawPieces(traits) {
        for (const node of [...line.children]) if (node !== field) node.remove(); // the field stays: it may be written in
        field.before(...traits.map(pill));
        drawOffered();
    }
    function drawOffered() {
        const more = traitsOf(data).length && document.activeElement !== field ? [] : leftOver(data).slice(0, OFFERED);
        offered.replaceChildren(...(more.length ? [el('span', '', t('castTraitOffered')), ...more.map((piece) => {
            const node = button('amb-cast-offer', `＋ ${meaning(piece) || piece}`, () => change(() => addTraits(data, piece)), piece);
            node.onpointerdown = event => event.preventDefault(); // the line stays open for the next
            return node;
        })] : []));
    }
    field.addEventListener('focus', drawOffered);
    field.addEventListener('blur', () => { if (!signal.aborted) drawOffered(); });

    // ---- as it is written ----
    /** A text a place; of a node group's boxes, the ones with words in them. */
    function texts() {
        const all = places(data), written = all.filter(place => place.get().trim());
        return (written.length ? written : all.slice(-1)).map((place) => {
            const said = el('p', 'amb-cast-core-meaning');
            const tell = () => {
                const { pieces } = piecesOf(place.get());
                said.textContent = pieces.some(meaning) ? pieces.map(piece => meaning(piece) || piece).join(t('listSeparator')) : '';
            };
            const words = growing('amb-cast-core-text', { value: place.get(), label: t(`castCore_${data.about}`), hint: t('castCoreTextHint'), typed: (text) => {
                place.set(text);
                changed(true);
                drawHead();
            } });
            words.onchange = () => void means();
            tell();
            const box = el('div', 'amb-cast-core-place');
            box.append(words, said);
            box.tell = tell;
            return box;
        });
    }

    /** A line each for what else its prompts say. */
    function drawOthers() {
        others.replaceChildren(...besides(data).map(({ negative, name, get, set }) => {
            const line = el('label', 'amb-cast-beside'), label = negative ? t('recipePromptRoleNegative') : name || t('comboSlotText');
            line.append(el('span', '', label), growing('amb-cast-beside-words', { value: get(), label, typed: (text) => {
                set(text);
                changed(true);
            } }));
            return line;
        }));
    }

    function change(work) {
        work();
        changed();
        drawHead();
        drawPieces(traitsOf(data));
        void means();
    }

    /** What goes with there being words or none: the guide, or the button in the head. */
    function drawHead() {
        const some = traitsOf(data).length > 0, as = mode();
        none.hidden = some;
        ask.hidden = !some;
        for (const node of switches.children) node.setAttribute('aria-pressed', String(node.dataset.as === as));
        gloss.setAttribute('aria-pressed', String(meant));
        gloss.textContent = `译 ${t('castMeaning')}`;
    }

    function draw() {
        drawHead();
        drawOthers();
        if (mode() === 'text') return void body.replaceChildren(none, ...texts());
        body.replaceChildren(none, line, offered);
        drawPieces(traitsOf(data));
    }

    /** Meanings come from the translation service, so only while the user has them shown. */
    async function means() {
        const traits = traitsOf(data);
        const show = () => {
            drawHead();
            if (mode() === 'pieces') drawPieces(traitsOf(data));
            else for (const box of body.querySelectorAll('.amb-cast-core-place')) box.tell();
        };
        show();
        if (!meant || !lang || traits.every(trait => glossOf(trait, lang) !== undefined)) return;
        gloss.textContent = t('aiTagsMeaningLoading');
        const ok = await fetchGlosses(traits, lang, signal);
        if (signal.aborted) return;
        show();
        if (!ok) gloss.textContent = t('aiTagsMeaningFailed');
    }

    draw();
    if (meant) void means();
    return { element, draw };
}

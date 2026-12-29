/**
 * The window that makes a card of the Characters page, or an outfit, a pose or a style of a character: a picture and a name,
 * and it is there. What the picture's prompt says goes where it belongs by itself (cast_from_picture.js); it can be changed
 * on the opened card. An outfit or a pose needs no picture and no words either: its name goes into the prompt then. It may have
 * LoRAs of its own, a style also the model that draws (ui_cast_models.js).
 */

import { controlOf, newItem, withoutWords } from './cast_cards.js';
import { cardData, keepPicture, lorasOf, readPicture } from './cast_from_picture.js';
import { PARTS } from './combo_cards.js';
import { saveNewCombo } from './image_keep.js';
import { translate as t } from './locales.js';
import { joinWords } from './prompt_composition.js';
import { aiWindow } from './ui_ai_connect.js';
import { icon } from './ui_ai_icons.js';
import { thumbUrl } from './ui_ai_gallery_pick.js';
import { castModels } from './ui_cast_models.js';
import { stillIn } from './ui_cast_tiles.js';
import { keptPictureUrl, pickedPicture } from './ui_combo_cover.js';
import { pickCover } from './ui_cover_pick.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';

const NAME_CHARS = 60;
const WORDS_CHARS = 2000;

/** What a picture is shown as: one kept already ({ pic }), one of output ({ image }) or a file ({ data }). */
export const shownAs = ({ pic, image, data }) => (pic ? keptPictureUrl(pic) : image ? thumbUrl(image) : data);

/**
 * The window itself. `picture`: the one there is; `first`: ask for one at once; `seen(picture, say, words)` hears a picture that
 * was picked and may say what was read out of it; `words`: the field for what goes into the prompt, by its value; `extra`: elements
 * before the name, `after(field)`: those behind the words; `save({ name, words, picture })` keeps it all; `remove`: what the button at the left does.
 */
function openWindow({ title, go, hint, name = '', words = null, wordsLabel = '', wordsHint = '', picture = null, first = false, lead = '', extra = [], after = () => [], seen, save, remove = null }) {
    const body = el('div', 'amb-cast-make');
    let shown = picture;
    const frame = button('amb-cast-make-picture', '', () => pick(), t('castMakePicture'));
    const side = el('div', 'amb-cast-make-side');
    const called = el('input', 'amb-cast-make-name');
    called.type = 'text';
    called.maxLength = NAME_CHARS;
    called.value = name;
    called.placeholder = hint;
    called.setAttribute('aria-label', t('castMakeName'));
    const field = words === null ? null : el('textarea', 'amb-cast-make-words'); /* scroll-clip: none */
    if (field) {
        field.value = words;
        field.maxLength = WORDS_CHARS;
        field.setAttribute('aria-label', wordsLabel);
    }
    const said = el('p', 'amb-cast-make-said', lead);
    said.setAttribute('role', 'status');
    const done = button('anomalous-draw-go', go, () => void finish());
    const foot = el('div', 'amb-cast-make-foot');
    if (remove) foot.append(button('anomalous-draw-small is-danger', t('castItemRemove'), () => { close(); remove(); }));
    foot.append(done);
    side.append(...extra, called);
    if (field) side.append(el('label', 'amb-cast-make-label', wordsLabel), field, ...after(field));
    side.append(said, foot);
    body.append(frame, side);

    const paint = () => {
        frame.classList.toggle('is-empty', !shown);
        if (shown) stillIn(frame, shownAs(shown));
        else frame.replaceChildren(icon('image', 26), el('span', '', t('castMakePicture')));
        done.disabled = !called.value.trim();
        if (field) field.placeholder = wordsHint || (called.value.trim() ? t('castWordsName', { name: called.value.trim() }) : t('castWordsHint'));
    };
    function pick() {
        pickCover({ title: t('castMakePicture'), async take(picked) {
            shown = await pickedPicture(picked);
            paint();
            said.textContent = '';
            called.focus();
            void seen?.(shown, (text) => { said.textContent = text; }, field);
        } });
    }
    async function finish() {
        const wanted = called.value.trim();
        if (!wanted || body.inert) return;
        body.inert = true;
        try {
            await save({ name: wanted, words: field?.value.trim() || '', picture: shown });
            close();
        } catch (error) {
            console.error('[AMB] The card could not be saved:', error);
            body.inert = false;
            await anomalousAlert(t('castMakeFailed'));
        }
    }
    called.oninput = paint;
    called.onkeydown = (event) => {
        if (event.key !== 'Escape') event.stopPropagation(); // the page's number keys
        if (event.key === 'Enter' && !event.isComposing) void finish();
    };
    if (field) field.onkeydown = (event) => { if (event.key !== 'Escape') event.stopPropagation(); };
    const close = aiWindow(title, body);
    body.closest('.anomalous-ai-connect-dialog').classList.add('is-cast-make');
    paint();
    called.focus();
    if (shown) void seen?.(shown, (text) => { said.textContent = text; }, field);
    else if (first) pick();
    return close;
}

/** How a copy of a picked picture is kept: its name; one kept already stays. */
const copyOf = async picture => (!picture ? '' : picture.pic || keepPicture(picture));

/**
 * A new card of `about`. `picture`: the one it is from (shownAs), else one is picked first; `choose`: the user says what it is
 * a card of. `made({ filename, name, about })` hears it.
 */
export function makeCard({ about = PARTS[0], picture: first = null, choose = false, made }) {
    let kind = about;
    let read = null; // a promise of what the picture says
    const kinds = el('div', 'amb-cast-kinds');
    kinds.setAttribute('role', 'radiogroup');
    kinds.append(...PARTS.map((part) => {
        const node = button('amb-cast-kind', t(`castKind_${part}`), () => {
            kind = part;
            mark();
            tell();
        });
        node.setAttribute('role', 'radio');
        node.dataset.about = part;
        return node;
    }));
    const mark = () => [...kinds.children].forEach(node => node.setAttribute('aria-checked', String(node.dataset.about === kind)));
    let tell = () => {};
    mark();
    openWindow({
        title: choose ? t('castMakeTitle') : t(`castNew_${about}`), go: t('castMakeGo'), hint: t('castNameHint'),
        picture: first, first: !first, extra: choose ? [kinds] : [],
        seen(picture, say) {
            const mine = read = picture.image ? readPicture(picture.image) : Promise.resolve(null);
            tell = () => mine.then((found) => {
                if (mine !== read) return;
                const count = found ? found.sorted[kind === 'character' ? 'traits' : kind].length : 0;
                say(count ? t('castFound', { count }) : t('castFoundNone'));
            });
            return tell();
        },
        async save({ name, picture }) {
            const [pic, found] = await Promise.all([copyOf(picture), read]);
            const kept = await saveNewCombo(name, cardData(kind, { read: found, pic, image: picture?.image || null }));
            made({ filename: kept.filename, name: kept.name, about: kind });
        },
    });
}

/**
 * Makes or changes (`item`) one of a character's `kind` ('outfits', 'poses', 'styles'); `picture`: to start from; `base()`: the
 * base model hers is of; `made(item)`, `removed()`.
 */
export function makeItem({ kind, item = null, picture = null, base, made, removed = null }) {
    const { loras = [], mainModel = null, ...rest } = item || newItem({});
    const holder = { loras: loras.map(lora => ({ ...lora })), mainModel };
    let found = null, models = null;
    openWindow({
        title: t(item ? 'castItemChange' : `castItemNew_${kind}`), go: t(item ? 'castItemSave' : 'castItemGo'), hint: t(`castItemHint_${kind}`), name: item?.name || '',
        words: item?.words || '', wordsLabel: t('castWords'), wordsHint: controlOf(item) ? t('castWordsControl') : '', picture: picture || (item?.pic ? { pic: item.pic } : null),
        after(field) {
            models = castModels(holder, { main: kind === 'styles', base, words: { text: () => field.value, add: (text) => { field.value = joinWords([field.value, text]); },
                drop: (gone) => { field.value = withoutWords(field.value, gone); } } });
            field.oninput = models.look;
            return [models.element, models.add];
        },
        async seen(given, say, field) {
            const mine = found = given.image ? readPicture(given.image) : null;
            const read = await mine;
            if (mine !== found || !read) return;
            const words = field.value.trim() ? '' : joinWords(read.sorted[kind === 'styles' ? 'style' : kind]);
            const own = holder.loras.length ? [] : lorasOf(read, kind);
            if (own.length) models.take(own);
            if (words) field.value = words;
            models.look();
            if (words || own.length) say(t('castWordsFound'));
        },
        async save({ name, words, picture: given }) {
            await made({ ...rest, name, words, pic: await copyOf(given), ...(holder.loras.length && { loras: holder.loras }), ...(holder.mainModel && { mainModel: holder.mainModel }) });
        },
        remove: removed,
    });
}

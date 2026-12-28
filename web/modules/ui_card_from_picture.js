/**
 * A card out of a picture (「从图里存卡」, and a row of the gallery's star menu): the picture on the left; on the right what
 * the card is of, its name, the words of its prompt to pick from (those that surely belong are picked already,
 * combo_cards.js guessAbout; their meaning comes under them by a press) and its models with the strengths they had. It is saved as a new
 * combo with the picture as its cover, every word and number as in the picture. From the Combos page a picture is picked first.
 */

import { PARTS, ABOUTS, guessAbout, piecesOf } from './combo_cards.js';
import { MAIN_TYPES, UNLABELED_BASE_MODEL, comboTitle, localModels, readImage, saveNewCombo, withStrength } from './image_keep.js';
import { translate as t } from './locales.js';
import { fetchGlosses, glossOf, pageGlossLang } from './prompt_gloss.js';
import { joinWords } from './prompt_composition.js';
import { aiWindow } from './ui_ai_connect.js';
import { pictureGrid } from './ui_ai_gallery_pick.js';
import { showPicture } from './ui_ai_images.js';
import { fillCover, ingredientName, shortType } from './ui_combo_recipe.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { loadPromptPrefs } from './ui_prompt_view.js';

const NO_WORKFLOW = 'Image has no reusable UI workflow'; // the inspect route's message
// The kind of a LoRA by its tags on Civitai, for the card it most likely goes on.
const LORA_TAGS = { character: /^(?:character|clothing|celebrity)$/i, style: /^style$/i, scene: /^(?:background|buildings?|vehicle|objects?)$/i };

const guessLora = (model) => {
    const tags = model?.metadata?.civitai_tags || [];
    return PARTS.find(kind => tags.some(tag => LORA_TAGS[kind].test(tag))) || '';
};

/** Something of the picture to take or leave: `pick.on` says which, by itself until the user presses it. */
function choice(guess) {
    let said = null;
    return { get: about => said ?? (about === 'other' || guess(about)), set(on) { said = on; } };
}

/** The models of the picture as rows to tick: the main one it was drawn with, and its LoRAs. */
function modelRow({ label, path, folder, model, strength, pick, redraw }) {
    const row = el('label', `amb-card-model${model ? '' : ' is-missing'}`);
    const box = el('input');
    box.type = 'checkbox';
    box.disabled = !model;
    box.onchange = () => {
        pick.set(box.checked);
        redraw();
    };
    const cover = el('span', 'amb-card-model-cover');
    fillCover(cover, model?.preview_url || '', shortType(folder));
    const copy = el('span', 'amb-card-model-copy');
    copy.append(ingredientName(path, folder, model?.metadata, 'amb-card-model-name'),
        el('span', 'amb-card-model-fact', [label, strength != null && t('deckStrength', { value: strength }), !model && t('readingModelMissing')].filter(Boolean).join(' · ')));
    row.append(box, cover, copy);
    return { row, mark: about => { box.checked = Boolean(model) && pick.get(about); } };
}

/** Opens the window for output picture `image` ({ filename, subfolder }); `about`: what the card is of at first. */
export async function openCardFromPicture(owner, image, { about = PARTS[0] } = {}) {
    const source = { type: 'output', filename: image.filename, subfolder: image.subfolder || '' };
    let read, mains, loras;
    try {
        read = await readImage(source);
        const { baseModel, loras: used } = read.metadata;
        [mains, loras] = await Promise.all([localModels(baseModel ? [baseModel] : [], MAIN_TYPES), localModels([...new Set(used.map(lora => lora.name).filter(Boolean))], ['loras'])]);
    } catch (error) {
        console.error('[AMB] Could not read the picture for a card:', error);
        await anomalousAlert(t(error?.message === NO_WORKFLOW ? 'keepNoWorkflow' : 'keepFailed'));
        return;
    }
    const { metadata } = read;
    if (![...metadata.promptPositive, metadata.baseModel, ...metadata.loras].some(Boolean)) return void anomalousAlert(t('keepNoPrompt'));
    const { pieces, sentences } = piecesOf(metadata.promptPositive.join('\n'));
    const negative = metadata.promptNegative.join('\n').trim();
    const abort = new AbortController();
    let kind = about;

    const words = pieces.map((piece) => {
        const guess = guessAbout(piece);
        const pick = choice(now => now === guess);
        const chip = button(`amb-card-word${sentences ? ' is-sentence' : ''}`, '', () => {
            pick.set(!pick.get(kind));
            mark();
        });
        const meaning = el('small');
        chip.append(el('span', '', piece), meaning);
        return { piece, pick, chip, meaning };
    });
    const main = metadata.baseModel && { model: mains[metadata.baseModel], pick: choice(() => true) };
    if (main) Object.assign(main, modelRow({ label: t('mainModel'), path: metadata.baseModel, folder: main.model?.type || 'checkpoints', model: main.model, pick: main.pick, redraw: () => mark() }));
    const used = metadata.loras.filter((lora, at, all) => lora.name && all.findIndex(other => other.name === lora.name) === at).map((lora) => {
        const model = loras[lora.name];
        const guess = guessLora(model);
        const pick = choice(now => now === guess);
        return { lora, model, pick, ...modelRow({ label: 'LoRA', path: lora.name, folder: 'loras', model, strength: lora.strength_model, pick, redraw: () => mark() }) };
    });
    const against = negative && { pick: choice(now => now === 'style') };

    const body = el('div', 'amb-card-make');
    const picture = el('img', 'amb-card-make-picture');
    picture.alt = '';
    showPicture(picture, source);
    const side = el('div', 'amb-card-make-side');
    const form = el('div', 'amb-card-make-form');
    const kinds = el('div', 'amb-combo-about-kinds');
    kinds.setAttribute('role', 'radiogroup');
    kinds.setAttribute('aria-label', t('deckThisIs'));
    const kindButtons = ABOUTS.map((value) => {
        const item = button('amb-combo-about-kind', t(`comboKind_${value}`), () => {
            kind = value;
            mark();
        });
        item.setAttribute('role', 'radio');
        item.dataset.about = value;
        return item;
    });
    kinds.append(el('span', 'amb-combo-about-label', t('deckThisIs')), ...kindButtons);
    const name = el('input', 'amb-card-name');
    name.type = 'text';
    name.maxLength = 100;
    name.setAttribute('aria-label', t('deckName'));
    name.onkeydown = (event) => {
        if (event.key !== 'Escape') event.stopPropagation(); // the page's number keys
        if (event.key === 'Enter' && !event.isComposing) save.click();
    };
    form.append(kinds, name);

    const wordHead = el('div', 'amb-card-head');
    const wordCount = el('span', 'amb-card-hint');
    const everyWord = on => () => {
        words.forEach(({ pick }) => pick.set(on));
        mark();
    };
    wordHead.append(el('h3', 'amb-combo-part-title', t('deckWords')), wordCount,
        button('anomalous-draw-small', t('deckAll'), everyWord(true)), button('anomalous-draw-small', t('deckNone'), everyWord(false)));
    const wordList = el('div', 'amb-card-words');
    wordList.append(...words.map(({ chip }) => chip));
    if (words.length) form.append(wordHead, wordList);
    if (against) {
        const row = el('label', 'amb-card-against');
        against.box = el('input');
        against.box.type = 'checkbox';
        against.box.onchange = () => against.pick.set(against.box.checked);
        const text = el('span', '', t('deckNegative', { words: negative.replace(/\s+/g, ' ') }));
        text.title = negative;
        row.append(against.box, text);
        form.append(row);
    }
    const models = [main, ...used].filter(Boolean);
    if (models.length) {
        const list = el('div', 'amb-card-models');
        list.append(...models.map(({ row }) => row));
        form.append(el('h3', 'amb-combo-part-title', t('comboGroupModels')), list);
    }
    const save = button('anomalous-draw-go', t('deckSave'), () => void keep());
    const foot = el('div', 'amb-card-make-foot');
    const said = el('span', 'amb-card-hint');
    foot.append(said, save);
    side.append(form, foot);
    body.append(picture, side);

    const picked = () => words.filter(({ pick }) => pick.get(kind)).map(({ piece }) => piece);
    const suggested = () => comboTitle({ prompt: picked().join(', '), loras: used.filter(({ model, pick }) => model && pick.get(kind)).map(({ model }) => model), fallback: read.name });
    function mark() {
        for (const item of kindButtons) item.setAttribute('aria-checked', String(item.dataset.about === kind));
        for (const { pick, chip } of words) chip.setAttribute('aria-pressed', String(pick.get(kind)));
        for (const item of models) item.mark(kind);
        if (against) against.box.checked = against.pick.get(kind);
        wordCount.textContent = t('deckWordsPicked', { count: picked().length, all: words.length });
        name.placeholder = t('deckNameHint', { name: suggested() });
        const empty = !picked().length && !models.some(({ model, pick }) => model && pick.get(kind));
        save.disabled = empty;
        said.textContent = empty ? t('deckNothing') : '';
    }

    async function keep() {
        const mainModel = main?.model && main.pick.get(kind) ? main.model : null;
        const data = {
            about: kind,
            cover_image: source,
            baseModel: mainModel ? String(mainModel.metadata?.baseModel || '').trim() || UNLABELED_BASE_MODEL : '',
            mainModel,
            loras: used.filter(({ model, pick }) => model && pick.get(kind)).map(({ model, lora }) => withStrength(model, lora)),
            promptEn: joinWords(picked()),
            promptZh: '',
            ...(against?.pick.get(kind) && { promptNegative: negative }),
        };
        body.inert = true;
        try {
            const kept = await saveNewCombo(name.value.trim() || suggested(), data);
            close();
            showWorkbenchToast(t('deckKept', { name: kept.name }), { label: t('keepOpen'), run: () => owner.openComboByFilename(kept.filename) });
            await owner.refreshNotebooks?.();
        } catch (error) {
            console.error('[AMB] Could not save the card:', error);
            body.inert = false;
            await anomalousAlert(t('keepFailed'));
        }
    }

    const close = aiWindow(t('deckMakeTitle'), body, () => abort.abort());
    body.closest('.anomalous-ai-connect-dialog').classList.add('is-card-make');
    mark();
    const wanted = loadPromptPrefs().glossLang;
    const lang = wanted || pageGlossLang();
    if (!lang || !words.length) return;
    const explain = () => words.forEach(({ piece, meaning }) => { meaning.textContent = glossOf(piece, lang) || ''; });
    explain(); // those known already
    if (pieces.every(piece => glossOf(piece, lang) !== undefined)) return;
    const ask = button('anomalous-draw-small', t('aiTagsMeaning'), async () => {
        ask.disabled = true;
        ask.textContent = t('aiTagsMeaningLoading');
        const ok = await fetchGlosses(pieces, lang, abort.signal);
        if (abort.signal.aborted) return;
        explain();
        ask.disabled = false;
        ask.textContent = t('aiTagsMeaningFailed');
        ask.hidden = ok;
    }, t('aiTagsMeaningHint'));
    wordCount.after(ask);
    if (wanted) ask.click(); // the user has meanings shown on the prompts
}

/** From the Combos page: a picture of the gallery is picked first, then its card. */
export function cardFromGallery(owner, about) {
    const body = el('div', 'anomalous-cover-pick');
    const scroller = el('div', 'anomalous-cover-pick-scroll');
    const pictures = pictureGrid({ picked: () => false, scroller, pick({ image }) {
        close();
        void openCardFromPicture(owner, image, { about });
    } });
    scroller.append(pictures.grid);
    body.append(el('p', 'anomalous-cover-pick-lead', t('deckPickPicture')), pictures.search, scroller);
    const close = aiWindow(t('deckFromPicture'), body, pictures.stop);
    body.closest('.anomalous-ai-connect-dialog').classList.add('is-cover-pick');
}

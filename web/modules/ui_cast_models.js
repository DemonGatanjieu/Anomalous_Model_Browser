/**
 * The models that go with a card of the Characters page, or with one outfit, pose or style of a character: a small card each with
 * cover, name, base model, how strong a LoRA goes in, the words it knows, and what the user noted on it, always in sight.
 * A node group's are nodes: those are shown as they are and changed in its editor, only the notes on them are written here.
 */

import { NOTE_CHARS, noteAt, noteOf, setNote, setNoteAt } from './cast_cards.js';
import { MAIN_FOLDERS, modelRefs, partsOf, piecesOf } from './combo_cards.js';
import { translate as t } from './locales.js';
import { entryFamily } from './model_bases.js';
import { modelIndex, modelInFolder, modelName } from './model_names.js';
import { UNLABELED_BASE_MODEL } from './notebook_canvas.js';
import { packsOf, readModels } from './prompt_model_packs.js';
import { tagWeight } from './prompt_tags.js';
import { castTag, noteStrip, writtenIn } from './ui_cast_tiles.js';
import { keptModel, strengthFields } from './ui_combo_card.js';
import { pickComboModel } from './ui_combo_dialog.js';
import { fillCover, ingredientName, modelPath, samePath, shortType } from './ui_combo_recipe.js';
import { button, el, namedButton } from './ui_dom.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PACKS_SHOWN = 3; // sets of words offered for one model
const same = (one, two) => one?.type === two?.type && samePath(modelPath(one), modelPath(two));

/** The card of the model at `path` in `folder`: `facts` under its name, `rest` below. What AMB knows of it is filled in once read. */
function modelCard({ folder, path, meta, cover = '', facts, rest = [], out = null }) {
    const node = el('div', 'amb-cast-model');
    const picture = el('div', 'amb-cast-model-cover');
    fillCover(picture, cover, shortType(folder));
    const tag = castTag('');
    tag.hidden = true;
    const missing = el('span', 'amb-combo-item-missing', t('readingModelMissing'));
    missing.hidden = true;
    modelIndex().then((index) => {
        const entry = modelInFolder(index, path, folder), family = entryFamily(entry);
        missing.hidden = Boolean(entry);
        tag.textContent = family;
        tag.hidden = !family;
        if (!cover && entry?.preview_url) fillCover(picture, entry.preview_url, shortType(folder));
    }, () => { /* the list could not be read: nothing is said of it */ });
    const name = el('div', 'amb-cast-model-head');
    name.append(ingredientName(path, folder, meta, 'amb-cast-model-name'), tag, ...(out ? [namedButton('amb-cast-out', '×', out, t('castModelsOut'))] : []));
    const line = el('div', 'amb-cast-model-facts');
    line.append(...facts);
    const copy = el('div', 'amb-cast-model-copy');
    copy.append(name, line, missing);
    const top = el('div', 'amb-cast-model-top');
    top.append(picture, copy);
    node.append(top, ...rest);
    return { node, copy };
}

/** The strip for the user's note on a model; `typed(text)` hears every change. */
const modelNote = (value, main, typed) => noteStrip({ value, most: NOTE_CHARS, label: t('castNoteLabel'), hint: t(main ? 'castNoteHintMain' : 'castNoteHint'), typed });

/** The models of node group `data` as they are, each with the user's note on it; `changed()` after every change of one. */
export function fixedModels(data, changed) {
    const root = el('div', 'amb-cast-models');
    const { main, loras } = partsOf(data), [mainRef] = main ? modelRefs(data) : [];
    const card = (folder, path, said) => modelCard({ folder, path, facts: [said], rest: [modelNote(noteAt(data, path), folder !== 'loras', (text) => {
        setNoteAt(data, path, text);
        changed();
    })] }).node;
    root.append(...(mainRef ? [card(...mainRef, t('mainModel'))] : []), ...loras.map(lora => card('loras', lora.path, `${t('comboFixedStrength')} ${lora.strength ?? 1}`)));
    return root;
}

/**
 * The models of `holder` ({ loras, mainModel }), changed in place. `main`: one that draws can be among them; `base()`: the base
 * model the picker begins with; `changed(typing)`: after every change; `words`: { text(), add(text) }, where the words a model
 * knows go; `none`: said while there are none. Returns { element, add: the button for one more, draw(), look(): reads anew which
 * words are in already, take(loras): puts these in }.
 */
export function castModels(holder, { main = false, base = () => '', changed = () => {}, words, none = '' }) {
    const root = el('div', 'amb-cast-models');
    let offers = []; // [{ node, model }], the place of each model's words
    const known = new Map(); // a model's path → its sets of words, once read
    const loras = () => holder.loras || [];
    const all = () => [...(main && holder.mainModel ? [holder.mainModel] : []), ...loras()];
    const startBase = () => String(holder.mainModel?.metadata?.baseModel || base() || '').replace(UNLABELED_BASE_MODEL, '');

    function change(work) {
        work();
        changed();
        draw();
    }

    function setMain(model) {
        holder.mainModel = model;
        if ('baseModel' in holder) holder.baseModel = model ? String(model.metadata?.baseModel || '').trim() || UNLABELED_BASE_MODEL : '';
    }

    async function pickMain() {
        const model = await pickComboModel({ title: t('comboPickTitle', { slot: t('mainModel') }), folders: MAIN_FOLDERS.slice(0, 2),
            current: holder.mainModel ? modelPath(holder.mainModel) : '', base: startBase() });
        if (model && root.isConnected) change(() => setMain(keptModel(model)));
    }

    function pickLoras() {
        void pickComboModel({
            title: t('comboAddLora'), folders: ['loras'], base: startBase(),
            has: model => loras().some(lora => same(lora, model)),
            toggle: model => change(() => {
                const at = loras().findIndex(lora => same(lora, model));
                holder.loras = at < 0 ? [...loras(), keptModel(model)] : loras().filter((_, index) => index !== at);
            }),
        });
    }

    function takeOut(model) {
        const mainBefore = holder.mainModel, had = loras();
        change(() => {
            if (model === holder.mainModel) setMain(null);
            else holder.loras = loras().filter(lora => lora !== model);
        });
        showWorkbenchToast(t('comboLoraOut', { name: modelName(model.metadata, model.filename) }), { label: t('activityUndo'), run: () => change(() => {
            if (model === mainBefore) setMain(mainBefore);
            else holder.loras = had;
        }) });
    }

    function card(model) {
        const draws = model === holder.mainModel;
        const offer = el('div', 'amb-cast-offered');
        const facts = draws ? [t('mainModel')] : strengthFields(model, () => changed(true));
        const { node, copy } = modelCard({ folder: model.type, path: modelPath(model), meta: model.metadata, cover: model.preview_url, facts, out: () => takeOut(model), rest: [modelNote(noteOf(model), draws, (text) => {
            setNote(model, text);
            changed(true);
        })] });
        node.querySelectorAll('.amb-cast-model-facts input').forEach(writtenIn);
        offers.push({ node: offer, model });
        copy.append(offer);
        return node;
    }

    /** Offers the words a model knows that are not in yet; of a set of which any one will do, each by itself. */
    function look() {
        const has = new Set(piecesOf(words.text()).pieces.map(piece => tagWeight(piece).core.toLowerCase()));
        const inside = word => has.has(tagWeight(word).core.toLowerCase());
        for (const { node, model } of offers) {
            const sets = (known.get(modelPath(model)) || []).filter(set => (set.loose ? !set.words.some(inside) : !set.words.every(inside)));
            const choices = sets.flatMap(set => (set.loose ? set.words : [set.words.filter(word => !inside(word)).join(', ')])).slice(0, PACKS_SHOWN);
            node.replaceChildren(...choices.map(text => button('amb-cast-offer', `＋ ${text}`, () => {
                words.add(text);
                look();
            }, t('castModelsWords'))));
        }
    }

    async function readWords() {
        const asked = all().map(model => ({ name: modelPath(model), main: model === holder.mainModel })).filter(({ name }) => !known.has(name));
        if (asked.length) {
            const read = await readModels(asked).catch(() => []); // the words are only an offer
            read.forEach(model => known.set(model.name, packsOf(model)));
        }
        look();
    }

    const add = button('amb-cast-tool', `＋ ${t(main ? 'castModelsAdd' : 'castModelsAddLora')}`, () => {
        if (!main) return pickLoras();
        openPopupMenu(add, [{ label: t('castModelsLora'), title: t('castModelsLoraHint'), run: pickLoras }, { label: t(holder.mainModel ? 'castModelsMainChange' : 'castModelsMainPick'), title: t('castModelsMainHint'), run: () => void pickMain() }]);
    }, t('castModelsHint'));

    function draw() {
        offers = [];
        root.replaceChildren(...all().map(card), ...(none && !all().length ? [el('p', 'amb-cast-quiet', none)] : []));
        void readWords();
    }
    draw();
    return { element: root, add, draw, look, take: more => change(() => { holder.loras = [...loras(), ...more]; }) };
}

/**
 * The models that go with a card of the Characters page, or with one outfit, pose or style of a character: a small card each with
 * cover, name, base model, how strong a LoRA goes in, the words it knows, and what the user noted on it, always in sight. Another one
 * goes in its place by a press. A node group's are nodes: which model one loads is changed here, its numbers and wires stay as they are.
 */

import { NOTE_CHARS, noteAt, noteOf, setNote, setNoteAt } from './cast_cards.js';
import { MAIN_FOLDERS, modelSlots, piecesOf } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { translate as t } from './locales.js';
import { entryFamily } from './model_bases.js';
import { modelIndex, modelInFolder, modelName } from './model_names.js';
import { typeLabel } from './model_type_labels.js';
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

/**
 * The models of `holder` ({ loras, mainModel }, or a node group), changed in place. `main`: one that draws can be among them; `base()`:
 * the base model the picker begins with; `changed(typing)`: after every change; `words`: { text(), add(text) }, where the words a model
 * knows go; `none`: said while there are none. Returns { element, add: the button for one more (null in a node group), draw(), look():
 * reads anew which words are in already, take(loras): puts these in }.
 */
export function castModels(holder, { main = false, base = () => '', changed = () => {}, words, none = '' }) {
    const root = el('div', 'amb-cast-models');
    let offers = []; // [{ node, model }], the place of each model's words
    const known = new Map(); // a model's path → its sets of words, once read
    const group = holder.kind === STRUCTURED;
    const loras = () => holder.loras || [];
    const all = () => (group ? modelSlots(holder) : [...(main && holder.mainModel ? [holder.mainModel] : []), ...loras()]);
    const draws = model => (group ? MAIN_FOLDERS.includes(model.type) : model === holder.mainModel);
    const kindOf = model => (group || draws(model) ? model.type : 'loras'); // a LoRA of an older combo may not say that it is one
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
            base: startBase() });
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

    /** Puts `picked` where `model` is, as strong as that went in; returns what puts it back. */
    function replace(model, picked) {
        if (group) {
            const { slot } = model, put = (path, cover) => {
                holder.values[slot] = path;
                holder.covers = { ...holder.covers, [slot]: cover };
            };
            const path = holder.values[slot], cover = holder.covers?.[slot] || '';
            put(modelPath(picked), picked.preview_url || '');
            return () => put(path, cover);
        }
        if (draws(model)) {
            setMain(keptModel(picked));
            return () => setMain(model);
        }
        const had = loras(), { strength, clip } = model;
        const lora = { ...keptModel(picked), ...(strength !== undefined && { strength }), ...(clip !== undefined && { clip }) };
        holder.loras = had.filter(other => other === model || !same(other, picked)).map(other => (other === model ? lora : other));
        return () => { holder.loras = had; };
    }

    async function swap(model) {
        const picked = await pickComboModel({ title: t('comboPickTitle', { slot: draws(model) ? t('mainModel') : typeLabel({ type: kindOf(model) }) }), folders: draws(model) && !group ? MAIN_FOLDERS.slice(0, 2) : [kindOf(model)],
            current: modelPath(model), base: startBase() });
        if (!picked || !root.isConnected || samePath(modelPath(picked), modelPath(model))) return;
        let back;
        change(() => { back = replace(model, picked); });
        showWorkbenchToast(t('castModelsNow', { name: modelName(picked.metadata, picked.filename) }), { label: t('activityUndo'), run: () => change(back) });
    }

    function card(model) {
        const folder = kindOf(model), isLora = folder === 'loras', path = modelPath(model);
        const offer = el('div', 'amb-cast-offered');
        const facts = draws(model) ? [t('mainModel')] : !isLora ? [typeLabel(model)] : group ? [`${t('comboFixedStrength')} ${model.strength}`] : strengthFields(model, () => changed(true));
        const note = modelNote(group ? noteAt(holder, path) : noteOf(model), draws(model), (text) => {
            if (group) setNoteAt(holder, path, text);
            else setNote(model, text);
            changed(true);
        });
        const { node, copy } = modelCard({ folder, path, meta: model.metadata, cover: model.preview_url,
            facts: [...facts, button('amb-cast-link', t('comboPick'), () => void swap(model))], out: group ? null : () => takeOut(model), rest: draws(model) || isLora ? [note] : [] });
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
        const asked = all().filter(model => draws(model) || kindOf(model) === 'loras').map(model => ({ name: modelPath(model), main: draws(model) })).filter(({ name }) => !known.has(name));
        if (asked.length) {
            const read = await readModels(asked).catch(() => []); // the words are only an offer
            read.forEach(model => known.set(model.name, packsOf(model)));
        }
        look();
    }

    const add = group ? null : button('amb-cast-tool', '', () => {
        if (!main || holder.mainModel) return pickLoras();
        openPopupMenu(add, [{ label: t('castModelsLora'), title: t('castModelsLoraHint'), run: pickLoras }, { label: t('castModelsMainPick'), title: t('castModelsMainHint'), run: () => void pickMain() }]);
    }, t('castModelsHint'));

    function draw() {
        offers = [];
        if (add) add.textContent = `＋ ${t(main && !holder.mainModel ? 'castModelsAdd' : 'castModelsAddLora')}`;
        root.replaceChildren(...all().map(card), ...(none && !all().length ? [el('p', 'amb-cast-quiet', none)] : []));
        void readWords();
    }
    draw();
    return { element: root, add, draw, look, take: more => change(() => { holder.loras = [...loras(), ...more]; }) };
}

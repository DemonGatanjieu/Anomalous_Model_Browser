/**
 * The models that go with a card of the Characters page, or with one outfit, pose or style of a character: a small card each with
 * cover, name, how strong a LoRA goes in, the words it knows, and what the user noted on it, always in sight; its base model where it
 * is not the card's. The buttons that put another in its place or take it off show while it is pointed at. A node group's are nodes:
 * which model one loads is changed here, its numbers and wires stay as they are.
 */

import { holdsWords, noteAt, noteOf, setNote, setNoteAt } from './cast_cards.js';
import { MAIN_FOLDERS, modelSlots } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { translate as t } from './locales.js';
import { entryFamily } from './model_bases.js';
import { modelIndex, modelInFolder, modelName } from './model_names.js';
import { typeLabel } from './model_type_labels.js';
import { UNLABELED_BASE_MODEL } from './notebook_canvas.js';
import { packsOf, readModels } from './prompt_model_packs.js';
import { icon } from './ui_ai_icons.js';
import { castTag, noteStrip, writtenIn } from './ui_cast_tiles.js';
import { keptModel, strengthFields } from './ui_combo_card.js';
import { pickComboModel } from './ui_combo_dialog.js';
import { fillCover, ingredientName, modelPath, samePath, shortType } from './ui_combo_recipe.js';
import { button, el, namedButton } from './ui_dom.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PACKS_SHOWN = 3; // sets of words shown for one model, beside those that are in
const same = (one, two) => one?.type === two?.type && samePath(modelPath(one), modelPath(two));

/**
 * The card of the model at `path` in `folder`: `facts` at its foot, `rest` between them and its name; `base()`: the base model of what it
 * goes with; `swap`: another in its place, `out`: takes it off. What AMB knows of it is filled in once read.
 */
function modelCard({ folder, path, meta, cover = '', base, facts, rest, swap, out = null }) {
    const node = el('div', 'amb-cast-model');
    const picture = el('div', 'amb-cast-model-cover');
    const show = (url) => {
        picture.replaceChildren();
        fillCover(picture, url, shortType(folder));
    };
    show(cover);
    const tag = castTag('', 'warn'), missing = el('span', 'amb-combo-item-missing', t('readingModelMissing'));
    tag.hidden = missing.hidden = true;
    modelIndex().then((index) => {
        const entry = modelInFolder(index, path, folder), family = entryFamily(entry), wanted = base();
        missing.hidden = Boolean(entry);
        node.classList.toggle('is-missing', !entry);
        tag.textContent = family;
        tag.hidden = !family || !wanted || family === wanted;
        tag.title = t('castModelsOther', { base: family, family: wanted });
        if (!cover && entry?.preview_url) show(entry.preview_url);
    }, () => { /* the list could not be read: nothing is said of it */ });
    const name = el('div', 'amb-cast-model-head');
    name.append(ingredientName(path, folder, meta, 'amb-cast-model-name'), ...(out ? [namedButton('amb-cast-out', '×', out, t('castModelsOut'))] : []));
    const change = button('amb-cast-model-change', '', swap);
    change.append(icon('swap', 13), el('span', '', t('castModelsChange')));
    const line = el('div', 'amb-cast-model-facts');
    line.append(...facts, change);
    const copy = el('div', 'amb-cast-model-copy');
    copy.append(name, tag, missing, ...rest, line);
    node.append(picture, copy);
    return node;
}

/** `words` a model knows, `set` of which they are (packsOf); ticked while they are `inside` the prompt. */
function wordChip(set, words, inside, press) {
    const text = words.join(', ');
    const chip = button('amb-cast-word', '', press, `${text}\n${t(inside ? 'castWordOut' : 'castWordIn')}`);
    chip.setAttribute('aria-pressed', String(inside));
    chip.append(icon(inside ? 'check' : 'plus', 12), el('small', '', set.own ? t('castWordsOwn') : set.label), el('span', '', text));
    return chip;
}

/** The strip for the user's note on a model; `typed(text)` hears every change. */
const modelNote = (value, main, typed) => noteStrip({ value, hint: t(main ? 'castNoteHintMain' : 'castNoteHint'), typed });

/**
 * The models of `holder` ({ loras, mainModel }, or a node group), changed in place. `main`: one that draws can be among them; `base()`:
 * the base model of what they go with, the picker begins with it; `changed(typing)`: after every change; `words`: { text(), add(text), drop(words) }, where the words a model
 * knows go; `none`: said while there are none. Returns { element, add: the button for one more (null in a node group), draw(), look():
 * reads anew which words are in, take(loras): puts these in }.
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
        const told = draws(model) || isLora; // an encoder or a VAE is of whatever base it was made for, that says nothing here
        const node = modelCard({ folder, path, meta: model.metadata, cover: model.preview_url, base: told ? base : () => '', facts, rest: [...(told ? [note] : []), offer],
            swap: () => void swap(model), out: group ? null : () => takeOut(model) });
        node.querySelectorAll('.amb-cast-model-facts input').forEach(writtenIn);
        offers.push({ node: offer, model });
        return node;
    }

    /** Shows the words each model knows, of a set of which any one will do each by itself; a press puts them in, or takes them out again. */
    function look() {
        const inside = holdsWords(words.text());
        for (const { node, model } of offers) {
            const choices = (known.get(modelPath(model)) || []).flatMap(set => (set.loose ? set.words.map(word => ({ set, all: [word] })) : [{ set, all: set.words }]))
                .filter(({ all }, index) => index < PACKS_SHOWN || all.every(inside));
            const at = [...node.children].indexOf(document.activeElement); // the one pressed keeps the keyboard
            node.replaceChildren(...choices.map(({ set, all }) => {
                const missing = all.filter(word => !inside(word));
                return wordChip(set, all, !missing.length, () => {
                    if (missing.length) words.add(missing.join(', '));
                    else words.drop(all);
                    look();
                });
            }));
            node.children[at]?.focus({ preventScroll: true });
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

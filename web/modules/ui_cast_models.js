/**
 * The models that go with a card of the Characters page, or with one outfit, pose or style of a character: a line each with
 * cover, name, how strong a LoRA goes in and the words it knows, and one quiet button to add more. A card's own are folded
 * away behind how many there are: its page is about who it is of.
 */

import { MAIN_FOLDERS, piecesOf } from './combo_cards.js';
import { translate as t } from './locales.js';
import { modelIndex, modelInFolder, modelName } from './model_names.js';
import { UNLABELED_BASE_MODEL } from './notebook_canvas.js';
import { packsOf, readModels } from './prompt_model_packs.js';
import { tagWeight } from './prompt_tags.js';
import { keptModel, strengthFields } from './ui_combo_card.js';
import { pickComboModel } from './ui_combo_dialog.js';
import { fillCover, ingredientName, modelPath, samePath, shortType } from './ui_combo_recipe.js';
import { button, el, namedButton } from './ui_dom.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PACKS_SHOWN = 2; // sets of words offered for one model
const same = (one, two) => one?.type === two?.type && samePath(modelPath(one), modelPath(two));

/**
 * The models of `holder` ({ loras, mainModel }), changed in place. `main`: one that draws can be among them; `base()`: the base
 * model the picker begins with; `changed(typing)`: after every change; `words`: { text(), add(text) }, where the words a model
 * knows go; `folded`: shown as a count until it is pressed, a model taken out can be put back. Returns { element, look(): reads
 * anew which words are in already, take(loras): puts these in }.
 */
export function castModels(holder, { main = false, base = () => '', changed = () => {}, words, folded = false }) {
    const root = el('div', 'amb-cast-models');
    let open = !folded;
    let offers = []; // [{ node, model }], the place of each model's words
    let known = new Map(); // a model's path → its sets of words, once read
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
        const main = holder.mainModel, had = loras();
        change(() => {
            if (model === holder.mainModel) setMain(null);
            else holder.loras = loras().filter(lora => lora !== model);
        });
        if (folded) showWorkbenchToast(t('comboLoraOut', { name: modelName(model.metadata, model.filename) }), { label: t('activityUndo'), run: () => change(() => {
            if (model === main) setMain(main);
            else holder.loras = had;
        }) });
    }

    function line(model) {
        const node = el('div', 'amb-cast-model');
        const cover = el('div', 'amb-cast-model-cover');
        fillCover(cover, model.preview_url, shortType(model.type));
        const facts = el('span', 'amb-cast-model-facts');
        if (model === holder.mainModel) facts.append(t('mainModel'));
        else facts.append(...strengthFields(model, () => changed(true)));
        const missing = el('span', 'amb-combo-item-missing', t('readingModelMissing'));
        missing.hidden = true;
        modelIndex().then((index) => { missing.hidden = Boolean(modelInFolder(index, modelPath(model), model.type)); }, () => {});
        const copy = el('div', 'amb-cast-model-copy');
        const offer = el('div', 'amb-cast-offered');
        offers.push({ node: offer, model });
        copy.append(ingredientName(modelPath(model), model.type, model.metadata, 'amb-cast-model-name'), facts, missing, offer);
        node.append(cover, copy, namedButton('amb-cast-trait-out', '×', () => takeOut(model), t('castModelsOut')));
        return node;
    }

    /** Offers the words a model knows that are not in yet; of a set of which any one will do, each by itself. */
    function look() {
        const has = new Set(piecesOf(words.text()).pieces.map(piece => tagWeight(piece).core.toLowerCase()));
        const inside = word => has.has(tagWeight(word).core.toLowerCase());
        for (const { node, model } of offers) {
            const sets = (known.get(modelPath(model)) || []).filter(set => (set.loose ? !set.words.some(inside) : !set.words.every(inside)));
            const choices = sets.flatMap(set => (set.loose ? set.words : [set.words.filter(word => !inside(word)).join(', ')])).slice(0, PACKS_SHOWN);
            node.replaceChildren(...(choices.length ? [el('span', '', t('castModelsWords')), ...choices.map(text => button('amb-cast-offer', `＋ ${text}`, () => {
                words.add(text);
                look();
            }))] : []));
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

    function draw() {
        offers = [];
        const count = all().length;
        root.classList.toggle('is-open', open && count > 0);
        if (!open && count) {
            return root.replaceChildren(button('amb-cast-add is-there', t('castModelsCount', { count }), () => {
                open = true;
                draw();
            }, t('castModelsHint')));
        }
        const more = button('amb-cast-add', `＋ ${t(main ? 'castModelsAdd' : 'castModelsAddLora')}`, () => {
            open = true;
            if (!main) return pickLoras();
            openPopupMenu(more, [{ label: t('castModelsLora'), title: t('castModelsLoraHint'), run: pickLoras }, { label: t(holder.mainModel ? 'castModelsMainChange' : 'castModelsMainPick'), title: t('castModelsMainHint'), run: () => void pickMain() }]);
        }, t('castModelsHint'));
        root.replaceChildren(...all().map(line), more);
        void readWords();
    }
    draw();
    return { element: root, look, take: more => change(() => { holder.loras = [...loras(), ...more]; }) };
}

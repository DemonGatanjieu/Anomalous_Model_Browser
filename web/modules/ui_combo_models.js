/**
 * The models of a default combo in its editor (ui_notebook_editor.js): a card each for the main model and the LoRAs with
 * their strengths (ui_combo_card.js), and one to add another; Change and Add open the picker (ui_combo_dialog.js) at the
 * main model's base. A choice saves at once; a LoRA taken out can be put back from the toast.
 */

import { translate as t } from './locales.js';
import { baseFamily } from './model_bases.js';
import { UNLABELED_BASE_MODEL } from './notebook_canvas.js';
import { addCard, comboPart, modelCard } from './ui_combo_card.js';
import { pickComboModel } from './ui_combo_dialog.js';
import { modelPath, samePath } from './ui_combo_recipe.js';
import { modelName } from './model_names.js';
import { createLoraNodeChoice } from './ui_lora_node_choice.js';
import { scheduleComboSave } from './ui_notebooks.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { el } from './ui_dom.js';

const MAIN_FOLDERS = ['checkpoints', 'diffusion_models'];

/** What a combo keeps of a model picked from a list (not where its file lies on this disk). */
const kept = ({ type, path_idx, subfolder, filename, size_mb, size_bytes, preview_url, metadata }) =>
    ({ type, path_idx, subfolder, filename, size_mb, size_bytes, preview_url, metadata });
const same = (one, two) => one?.type === two?.type && samePath(modelPath(one), modelPath(two));

/** The models part for `note`; `words` (ui_combo_words.js) puts each model's packs on its card. */
export function createComboModels(ctx, note, words) {
    const data = note.data;
    data.loras ||= [];
    const grid = el('div', 'amb-combo-items');
    const part = el('div', 'amb-combo-column');

    const changed = () => {
        void ctx.saveCurrentNotebook(note);
        draw();
    };
    const base = () => (data.baseModel === UNLABELED_BASE_MODEL ? '' : data.baseModel || '');

    async function pickMain() {
        const model = await pickComboModel({ title: t('comboPickTitle', { slot: t('mainModel') }), folders: MAIN_FOLDERS,
            current: data.mainModel ? modelPath(data.mainModel) : '', base: base() });
        if (!model || !grid.isConnected) return;
        data.mainModel = kept(model);
        data.baseModel = String(model.metadata?.baseModel || '').trim() || UNLABELED_BASE_MODEL;
        changed();
    }

    async function changeLora(lora) {
        const model = await pickComboModel({ title: t('comboPickTitle', { slot: 'LoRA' }), folders: ['loras'], current: modelPath(lora), base: base() });
        const at = data.loras.indexOf(lora);
        if (!model || at < 0 || !grid.isConnected || data.loras.some(other => same(other, model))) return;
        data.loras[at] = kept(model);
        changed();
    }

    function addLoras() {
        void pickComboModel({
            title: t('comboAddLora'), folders: ['loras'], base: base(),
            has: model => data.loras.some(lora => same(lora, model)),
            toggle(model) {
                const at = data.loras.findIndex(lora => same(lora, model));
                if (at < 0) data.loras.push(kept(model));
                else data.loras.splice(at, 1);
                changed();
            },
        });
    }

    function takeOut(lora) {
        const at = data.loras.indexOf(lora);
        data.loras.splice(at, 1);
        changed();
        showWorkbenchToast(t('comboLoraOut', { name: modelName(lora.metadata, lora.filename) }), { label: t('activityUndo'), run: () => {
            if (data.loras.some(other => same(other, lora))) return;
            data.loras.splice(at, 0, lora);
            if (grid.isConnected) changed();
            else void ctx.saveCurrentNotebook(note);
        } });
    }

    /** The base model of `model`; a LoRA of another one than the main model's says so. */
    function baseLine(model) {
        const [own, main] = [baseFamily(model), baseFamily(data.mainModel)];
        const other = model !== data.mainModel && own && main && own !== main;
        const line = el('span', `amb-combo-item-fact${other ? ' is-other' : ''}`, other ? t('comboBaseDiffers', { base: model.metadata.baseModel }) : model.metadata?.baseModel || '');
        if (other) line.title = t('comboBaseDiffersHint');
        return line;
    }

    /** How strong LoRA `lora` goes in; its clip has a number of its own only where it was kept with another one. */
    function strengthLine(lora) {
        const line = el('span', 'amb-combo-strength');
        const field = (label, key) => {
            const input = el('input');
            input.type = 'number';
            input.step = '0.05';
            input.value = String(lora[key] ?? 1);
            input.oninput = () => {
                if (!Number.isFinite(input.valueAsNumber)) return;
                if (key === 'strength' && lora.clip === lora.strength) delete lora.clip;
                lora[key] = input.valueAsNumber;
                scheduleComboSave(ctx, note);
            };
            const box = el('label', '', label);
            box.append(input);
            line.append(box);
        };
        field(t('comboFixedStrength'), 'strength');
        if (typeof lora.clip === 'number' && lora.clip !== (lora.strength ?? 1)) field(t('comboFixedClipStrength'), 'clip');
        return line;
    }

    const cardOf = (model, label, ...actions) => modelCard({ label, value: modelPath(model), folder: model.type, meta: model.metadata, cover: model.preview_url,
        lines: [baseLine(model), ...(model === data.mainModel ? [] : [strengthLine(model)]), words.line(modelPath(model), model === data.mainModel)], actions });

    function draw() {
        const { mainModel, loras } = data;
        grid.replaceChildren(
            mainModel ? cardOf(mainModel, t('mainModel'), { label: t('comboChange'), run: () => void pickMain() }) : addCard(t('comboChooseMain'), () => void pickMain()),
            ...loras.map((lora, index) => cardOf(lora, loras.length > 1 ? `LoRA ${index + 1}` : 'LoRA',
                { label: t('comboChange'), run: () => void changeLora(lora) },
                { label: t('comboRemove'), title: t('comboRemoveLora'), run: () => takeOut(lora) })),
            addCard(t('comboAddLora'), addLoras),
        );
        const node = loras.length ? createLoraNodeChoice(data, () => void ctx.saveCurrentNotebook(note)) : null;
        part.replaceChildren(comboPart('is-models', t('comboGroupModels'), loras.length + Number(Boolean(mainModel)), node ? [node] : [], grid));
        void words.look();
    }
    draw();
    return part;
}

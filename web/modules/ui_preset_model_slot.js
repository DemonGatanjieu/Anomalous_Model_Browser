/**
 * A model value of a new preset (ui_preset_editor.js) as a card to press instead of a path to type: the chosen
 * model's cover and AMB name (model_names.js, following "Show file names"), "本机没有" when ComfyUI does not
 * list it; a press opens AMB's model picker (ui_ai_model_pick.js) with this computer's models of the slot's
 * kind (recipe_identity.js modelSlotFolders: a checkpoint, UNET, LoRA, Power Lora Loader row, VAE, CLIP,
 * ControlNet, model patch… loader's folders), and the pick comes back as the value ComfyUI lists.
 */

import { translate as t } from './locales.js';
import { modelIndex, modelInFolder, valueLabel } from './model_names.js';
import { modelSlotFolders } from './recipe_identity.js';
import { fileName, localModels } from './workflow_model_fix.js';
import { openModelPicker } from './ui_ai_model_pick.js';
import { icon } from './ui_ai_icons.js';
import { paintModelName } from './ui_model_name_switch.js';
import { appendText } from './ui_recipe_detail_dom.js';

const KEEP_MS = 30000;
const slashes = value => String(value || '').replace(/\\/g, '/');
const listings = new Map(); // folders → { at, list }: ComfyUI's lists, read again after a while

function listed(folders) {
    const key = folders.join(',');
    const kept = listings.get(key);
    if (kept && Date.now() - kept.at < KEEP_MS) return kept.list;
    const list = localModels(folders);
    listings.set(key, { at: Date.now(), list });
    list.catch(() => listings.delete(key));
    return list;
}

/** The folders a preset's value at node `node`'s `index` is picked from; null when it is no model value. */
export function slotFolders(node, index, value) {
    if (value && typeof value === 'object' && typeof value.lora === 'string') return ['loras'];
    if (typeof value !== 'string') return null;
    const folders = modelSlotFolders(node, index);
    return folders?.length ? folders : null;
}

/** This computer's models in `folders` as the picker reads them, each with the value ComfyUI lists for it. */
async function pickerModels(folders) {
    const [files, found] = await Promise.all([listed(folders), modelIndex().catch(() => null)]);
    return files.map(({ value, folder }) => {
        const model = modelInFolder(found, value, folder);
        return {
            id: `${folder}:${slashes(value)}`, value, name: valueLabel(found, value), filename: fileName(value), type: folder,
            folder: slashes(value).split('/').slice(0, -1).join('/'), preview_url: model?.preview_url || '', base: model?.base || '',
            metadata: { ...(model?.scan || {}), version_name: model?.version_name || '', baseModel: model?.base || '', base_guess: model?.base_guess || '' },
        };
    });
}

function paintCover(cover, value, folders) {
    cover.replaceChildren(icon('models', 20));
    modelIndex().then((found) => {
        const url = folders.map(folder => modelInFolder(found, value, folder)).find(Boolean)?.preview_url;
        if (!url || /\.(mp4|webm)(?:$|[?&#])/i.test(url)) return;
        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        image.loading = 'lazy';
        image.onload = () => cover.replaceChildren(image);
    }, () => {});
}

/**
 * Draws the slot into `parent` for `value` (a file, or a Power Lora Loader row's lora); `label` names it in
 * the picker's title, `original` is the workflow's own value (a different pick is marked), `onPick(file)`
 * hears the new file. Returns the card.
 */
export function renderModelSlot(parent, { value, folders, label, original, onPick }) {
    const slot = document.createElement('button');
    slot.type = 'button';
    slot.className = 'anomalous-preset-slot';
    parent.appendChild(slot);
    const cover = appendText(slot, 'span', '', 'anomalous-preset-slot-cover');
    const copy = appendText(slot, 'span', '', 'anomalous-preset-slot-copy');
    const name = appendText(copy, 'strong', '', 'anomalous-preset-slot-name');
    const file = appendText(copy, 'small', '', 'anomalous-preset-slot-file');
    const state = appendText(copy, 'small', '', 'anomalous-preset-slot-state');
    appendText(slot, 'span', t('presetSlotChange'), 'anomalous-preset-slot-change');
    let current = value;
    const draw = () => {
        const empty = !current || !String(current).trim();
        name.textContent = empty ? t('presetSlotEmpty') : fileName(current);
        if (!empty) paintModelName(name, current);
        file.textContent = empty ? '' : fileName(current);
        file.hidden = true;
        modelIndex().then(() => { file.hidden = empty || name.textContent.trim() === file.textContent; }, () => {});
        state.hidden = true;
        if (!empty) {
            listed(folders).then((files) => {
                state.hidden = files.some(item => slashes(item.value) === slashes(current));
                state.textContent = t('readingModelMissing');
            }, () => {});
        }
        slot.classList.toggle('is-changed', original !== undefined && slashes(current) !== slashes(original));
        slot.title = current || '';
        paintCover(cover, current || '', folders);
    };
    slot.onclick = async () => {
        slot.disabled = true;
        try {
            const models = await pickerModels(folders);
            const picked = models.find(model => slashes(model.value) === slashes(current));
            openModelPicker({
                title: t('presetSlotPickTitle', { slot: label }), models, picked: picked ? [picked.id] : [], max: 1, min: 1, from: slot,
                note: models.length ? '' : t('presetSlotNone'),
                onDone: (ids) => {
                    const chosen = models.find(model => model.id === ids[0]);
                    if (!chosen || chosen.value === current) return;
                    current = chosen.value;
                    onPick(chosen.value);
                    draw();
                },
            });
        } catch (error) {
            console.error('Could not list the models for a preset:', error);
            state.hidden = false;
            state.textContent = t('presetSlotListFailed');
        } finally {
            slot.disabled = false;
        }
    };
    draw();
    return slot;
}

/**
 * Another model for a value on a workflow's page (ui_value_edit.js 换一个): AMB's model picker (ui_ai_model_pick.js) with
 * this computer's models of the value's kind (recipe_identity.js modelSlotFolders: a checkpoint, UNET, LoRA, Power Lora
 * Loader row, VAE, CLIP, ControlNet, model patch… loader's folders), the other versions of the one there first, and
 * the pick given back as the value ComfyUI lists.
 */

import { translate as t } from './locales.js';
import { modelIndex, modelInFolder, valueLabel } from './model_names.js';
import { modelSlotFolders } from './recipe_identity.js';
import { fileName, localModels } from './workflow_model_fix.js';
import { openModelPicker } from './ui_ai_model_pick.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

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

/** The folders the value at node `node`'s `index` is picked from; null when it is no model value. */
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
            id: `${folder}:${slashes(value)}`, value, page: model?.page || 0, version: model?.version || 0,
            name: valueLabel(found, value), filename: fileName(value), type: folder,
            folder: slashes(value).split('/').slice(0, -1).join('/'), preview_url: model?.preview_url || '', base: model?.base || '',
            metadata: { ...(model?.scan || {}), model_id: model?.page || 0, version_id: model?.version || 0,
                version_name: model?.version_name || '', baseModel: model?.base || '', base_guess: model?.base_guess || '' },
        };
    });
}

/** Lets one pick another model than `value` from `folders`; `label` names the box in the title, `from` is what was pressed. `onPick(value)` hears a different one. */
export async function pickModel({ from, value, folders, label, onPick }) {
    from.disabled = true;
    try {
        const models = await pickerModels(folders);
        const now = models.find(model => slashes(model.value) === slashes(value));
        const near = model => Number(Boolean(now?.page) && model.page === now.page);
        models.sort((a, b) => near(b) - near(a) || (near(a) ? b.version - a.version : 0));
        openModelPicker({
            title: t('valueModelTitle', { slot: label }), models, picked: now ? [now.id] : [], max: 1, min: 1, from, pickCloses: true,
            note: models.length ? '' : t('valueModelNone'),
            onDone: ([id]) => {
                const chosen = models.find(model => model.id === id);
                if (chosen && chosen !== now) onPick(chosen.value);
            },
        });
    } catch (error) {
        console.error('Could not list the models for a value:', error);
        showWorkbenchToast(t('valueModelListFailed'));
    } finally {
        from.disabled = false;
    }
}

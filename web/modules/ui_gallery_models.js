/** Use the AMB library's local catalog and shared card picker without leaving the Gallery filters;
 * `onChange` hears each pick or drop. */
import { translate as t } from './locales_gallery.js';
import { modelIndex, modelName } from './model_names.js';
import { text } from './ui_dom.js';

const BASE = new Set(['checkpoints', 'diffusion_models', 'unet', 'unet_gguf', 'diffusion_models_gguf']);

export function pickerCatalog(index, lora) {
    const models = new Map();
    for (const row of index.byFolder.values()) {
        if (lora ? row.type !== 'loras' : !BASE.has(row.type)) continue;
        const id = [row.subfolder, row.filename].filter(Boolean).join('/').replace(/\\/g, '/').replace(/^\/+/, '');
        // A PNG node names its relative file, without a root index.
        if (!id || models.has(id)) continue;
        const metadata = { ...row.scan, model_id: row.page, version_name: row.version_name,
            baseModel: row.base, base_guess: row.base_guess, custom_name: row.name, name: row.civitai_name };
        const name = modelName(metadata, row.filename);
        models.set(id, { ...row, id, name, metadata: { ...metadata, custom_name: name } });
    }
    return models;
}

// A regular overlay would sit behind the native filter dialog. Keep Esc and focus in the top sheet.
function pickerWindow(sheet, parent) {
    return (title, content, onClose) => {
        const { dialog, body, foot, signal } = sheet(title);
        dialog.classList.add('anomalous-ai-connect-dialog', 'amb-gf-picker');
        body.replaceWith(content);
        foot.remove();
        const close = () => dialog.close();
        parent.addEventListener('abort', close, { once: true, signal });
        signal.addEventListener('abort', onClose, { once: true });
        dialog.showModal();
        return close;
    };
}

export function galleryModelButtons(parent, values, sheet, { signal, error, onChange }, fallback) {
    const draft = {};
    const row = text(parent, 'div', '', 'amb-gf-fields amb-gf-models');
    let loading = false;
    for (const key of ['modelFiles', 'loraFiles']) {
        const lora = key === 'loraFiles';
        const title = t(lora ? 'gfPickLoras' : 'gfPickModels');
        const column = text(row, 'div', '', 'amb-gf-slot');
        const open = text(column, 'button', '', 'amb-gf-btn amb-gf-pick');
        open.type = 'button';
        open.dataset.pick = key;
        open.setAttribute('aria-haspopup', 'dialog');
        const caption = text(open, 'span', title);
        const plus = text(open, 'span', '+');
        plus.setAttribute('aria-hidden', 'true');
        const chips = text(column, 'div', '', 'amb-gf-picked');
        function update(selected, quiet = false) {
            if (selected.length) draft[key] = selected;
            else delete draft[key];
            plus.textContent = selected.length || '+';
            open.setAttribute('aria-label', selected.length ? title + ' · ' + t('markCount', { n: selected.length }) : title);
            chips.replaceChildren();
            for (const item of selected) {
                const drop = text(chips, 'button', '', 'amb-gf-btn');
                drop.type = 'button';
                drop.title = item.path;
                drop.setAttribute('aria-label', t('aiPickPickedDrop', { name: item.name }));
                text(drop, 'span', item.name);
                text(drop, 'span', '×');
                drop.onclick = () => update(selected.filter(other => other !== item));
            }
            if (!quiet) onChange?.();
        }
        update(values[key] || [], true);
        open.onclick = async () => {
            if (loading) return;
            error.textContent = '';
            loading = true;
            caption.textContent = t('gfReading');
            try {
                const [index, { openModelPicker }] = await Promise.all([modelIndex(signal), import('./ui_ai_model_pick.js')]);
                if (signal.aborted || !open.closest('dialog')?.open) return;
                const models = pickerCatalog(index, lora);
                if (!models.size) return fallback(lora, 'gfNoModels');
                openModelPicker({
                    title, models: [...models.values()], from: open, max: 32, hint: t('gfPickHint'),
                    focusSearch: !window.matchMedia('(pointer: coarse)').matches,
                    picked: (draft[key] || []).map(item => item.path), openWindow: pickerWindow(sheet, signal),
                    onDone: ids => update(ids.map(path => ({ path, name: models.get(path).name }))),
                });
            } catch {
                if (!signal.aborted) fallback(lora, 'gfReadFailed');
            } finally {
                caption.textContent = title;
                loading = false;
            }
        };
    }
    return draft;
}

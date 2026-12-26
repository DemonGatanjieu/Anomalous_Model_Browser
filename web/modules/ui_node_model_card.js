/**
 * Current node's card of a model the node loads (ui_node_assistant.js): its cover, AMB's name for it, what it is, and
 * what can be done with it (change it, open its page, a LoRA beside it); under them its word packs
 * (ui_lora_words_card.js) or trigger words, the user's note and the pictures made with it (ui_model_history.js).
 */

import { translate as t } from './locales.js';
import { formatModelTypeLabel, inferPickerModelType } from './model_picker.js';
import { modelName, followModelNames } from './model_names.js';
import { modelNameSwitch } from './ui_model_name_switch.js';
import { renderLoraWordsCard } from './ui_lora_words_card.js';
import { markModelVeil } from './media_veils.js';
import { isVideoCover, mountCover } from './ui_model_cover.js';
import { button, el } from './ui_dom.js';

const WORD_PACK_TYPES = new Set(['loras', 'checkpoints', 'unet', 'diffusion_models', 'unet_gguf']);

/** The cover; a video plays as Settings → Video covers says, with a play / pause button. */
function drawCover(owner, cover, model) {
    if (!model?.preview_url) {
        cover.textContent = t('doctorNoPreview');
        return;
    }
    markModelVeil(cover, model); // set to 「不显示」 or hidden by hand: only its name shows
    if (isVideoCover(model.preview_url)) {
        cover.replaceChildren();
        mountCover(cover, model.preview_url, { player: owner.energySaving ? 'hover' : 'on',
            fallback: () => { cover.textContent = t('assistantPreviewFailed'); } });
        return;
    }
    const picture = el('img');
    picture.alt = '';
    picture.src = model.preview_url;
    cover.replaceChildren(picture);
}

/** Trigger words of a model without word packs (an embedding): a press copies one. */
function triggerWords(words) {
    const box = el('div', 'anomalous-node-model-triggers');
    const said = (node, text) => navigator.clipboard.writeText(text).then(() => {
        const before = node.textContent;
        node.textContent = t('copied');
        setTimeout(() => { node.textContent = before; }, 1000);
    });
    box.append(el('h3', '', t('doctorTriggerWords')), ...words.map(word => button('anomalous-node-btn', word, event => said(event.currentTarget, word), t('doctorClickCopy'))));
    if (words.length > 1) box.append(button('anomalous-node-btn', t('doctorCopyAll'), event => said(event.currentTarget, words.join(', '))));
    return box;
}

function openModelPage(owner, found) {
    owner.assistantPanel.style.display = 'none';
    owner.currentType = found.type;
    owner.currentPathIdx = found.path_idx;
    owner.currentSubfolder = found.subfolder;
    owner.historyStack = owner.historyStack || [];
    owner.historyStack.push({ type: 'assistant' });
    owner.showDetail(found.model);
    if (owner.foldersData) owner.renderSidebar();
}

/** Appends the card of the model `widget` of `node` holds to `container`; `extra`: more buttons for it. */
export async function renderModelCard(owner, node, widget, container, extra = []) {
    const value = widget.value;
    const filename = value.split(/[\\/]/).pop();
    const kind = inferPickerModelType(node, widget);
    const signal = owner.assistantHistoryRequest?.signal || null;

    const card = el('section', 'anomalous-node-model');
    const cover = el('div', 'anomalous-node-model-cover', t('doctorLoadingPreview'));
    const side = el('div', 'anomalous-node-model-side');
    const name = el('strong', 'anomalous-node-model-name');
    name.title = value;
    let meta = null; // AMB's name and version once find_model answers; the file's own name until then
    const paintName = () => { name.textContent = modelName(meta, filename); };
    paintName();
    followModelNames(name, paintName);
    const what = el('span', 'anomalous-node-model-what', kind.label);
    const acts = el('div', 'anomalous-node-model-acts');
    acts.append(button('anomalous-node-btn is-main', t('assistantChangeCurrent'), () => owner._openGalleryReplacer(node, widget)), ...extra);
    side.append(name, what, acts, modelNameSwitch('anomalous-node-model-names'));
    const more = el('div', 'anomalous-node-model-more');
    card.append(cover, side, more);
    container.append(card);

    let found = null;
    try {
        const response = await fetch(`/anomalous/find_model?search=${encodeURIComponent(value.replace(/\\/g, '/'))}&folder_types=${kind.folderTypes.join(',')}`, { signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        found = await response.json();
    } catch {
        if (signal?.aborted) return;
        cover.textContent = t('assistantPreviewFailed');
    }
    if (signal?.aborted) return;
    const model = found?.status === 'success' ? found.model : null;
    if (found) drawCover(owner, cover, model);
    if (model) acts.firstChild.after(button('anomalous-node-btn', t('doctorProfile'), () => openModelPage(owner, found)));
    meta = model?.metadata || null;
    if (meta) {
        paintName();
        what.textContent = [found.type ? formatModelTypeLabel(found.type, kind.label) : kind.label, meta.baseModel].filter(Boolean).join(' · ');
        // LoRAs and base models (Checkpoint / UNet / GGUF) have word packs; other models trigger words.
        const place = { type: found.type, path_idx: found.path_idx ?? 0, subfolder: found.subfolder ?? '/', filename: model.filename };
        const packs = WORD_PACK_TYPES.has(found.type) && renderLoraWordsCard(more, {
            node, name: value, modelTitle: modelName(meta, filename), meta, place, allowWeight: found.type === 'loras', signal,
        });
        const words = packs ? [] : [meta.trainedWords || meta.trigger_words || meta.trained_words || []].flat();
        if (words.length) more.append(triggerWords(words));
        const note = meta.custom_notes || meta.notes;
        if (note) {
            const box = el('div', 'anomalous-node-model-note');
            box.append(el('h3', '', t('doctorNotes')), el('p', '', note));
            more.append(box);
        }
    }
    owner._loadAssistantHistory(model?.filename || filename, more, model);
}

/** The visual ingredients shared by combo cards, the slot editor and the legacy prompt editor. */
import { translate as t } from './locales.js';
import { copyText } from './ui_dialog.js';
import { mountCover } from './ui_model_cover.js';
import { paintModelName } from './ui_model_name_switch.js';
import { modelIndex, modelInFolder, valueLabel } from './model_names.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { nodeLabel } from './node_labels.js';

export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function button(className, label, action) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = action;
    return node;
}

export const modelPath = model => [String(model?.subfolder || '').replace(/^[/\\]+|[/\\]+$/g, ''), model?.filename].filter(Boolean).join('/');
export function ingredientName(value, folder, meta, className) {
    const plain = valueLabel(null, value);
    return paintModelName(el('span', className, plain), value, plain, { folder, meta });
}

/** A still or a hover-playable model preview. Output images use the gallery's thumbnail route. */
export function fillCover(box, url, image, fallback = '') {
    const src = image?.filename ? outputThumbnail(image) : url;
    mountCover(box, src, { imageUrl: image?.filename ? src : undefined, fallback: () => {
        box.replaceChildren();
        if (fallback) box.append(el('span', 'amb-combo-placeholder', fallback));
    } });
}

export function localState(value, folder) {
    const state = el('span', 'amb-combo-local', t('readingModelUnchecked'));
    modelIndex().then(index => {
        const model = modelInFolder(index, value, folder);
        state.textContent = t(model ? 'readingModelHere' : 'readingModelMissing');
        state.classList.toggle('is-missing', !model);
    }, () => {});
    return state;
}

export function copyPrompt(read, label) {
    const copy = button('amb-combo-copy', t('comboTranslationCopy'), async event => {
        event.stopPropagation();
        try {
            copy.textContent = t(await copyText(read()) ? 'comboTranslationCopied' : 'materialCopyFailed');
        } catch {
            copy.textContent = t('materialCopyFailed');
        }
    });
    copy.setAttribute('aria-label', [t('comboTranslationCopy'), label].join(' · '));
    copy.onblur = copy.onmouseleave = () => { copy.textContent = t('comboTranslationCopy'); };
    return copy;
}

export function structureFacts(structure) {
    const names = new Set(structure.nodes.map(item => nodeLabel(item.type)).filter(Boolean));
    return [t('aiMapNodes', { count: structure.nodes.length }), [...names].slice(0, 5).join(' · ')].filter(Boolean).join('　');
}

export function inputRole(input) {
    const roles = { MODEL: 'comboSlotModel', CLIP: 'comboSlotTextEncoder', IMAGE: 'nodeName_LoadImage',
        positive: 'comboSlotPositive', negative: 'comboSlotNegative' };
    const key = roles[input.name] || roles[input.type];
    return key ? t(key) : input.type || input.name;
}

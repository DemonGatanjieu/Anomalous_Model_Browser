/** What combo cards, the editor and the model picker show of a combo's ingredients: names, covers, short kinds. */
import { translate as t } from './locales.js';
import { mountCover } from './ui_model_cover.js';
import { paintModelName } from './ui_model_name_switch.js';
import { valueLabel } from './model_names.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { el } from './ui_dom.js';

export const modelPath = model => [String(model?.subfolder || '').replace(/^[/\\]+|[/\\]+$/g, ''), model?.filename].filter(Boolean).join('/');
export const samePath = (a, b) => String(a || '').replace(/\\/g, '/') === String(b || '').replace(/\\/g, '/');

// A model without a cover shows its kind in the empty frame.
const SHORT_TYPES = { loras: 'LoRA', vae: 'VAE', text_encoders: 'CLIP', clip: 'CLIP', clip_vision: 'CLIP-V', diffusion_models: 'UNet',
    unet: 'UNet', checkpoints: 'CKPT', controlnet: 'CN', upscale_models: 'UP' };
export const shortType = folder => SHORT_TYPES[folder] || '';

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

export function inputRole(input) {
    const roles = { MODEL: 'comboSlotModel', CLIP: 'comboSlotTextEncoder', IMAGE: 'nodeName_LoadImage',
        positive: 'comboSlotPositive', negative: 'comboSlotNegative' };
    const key = roles[input.name] || roles[input.type];
    return key ? t(key) : input.type || input.name;
}

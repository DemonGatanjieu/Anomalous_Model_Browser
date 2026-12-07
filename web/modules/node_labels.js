/**
 * Plain names for common ComfyUI nodes (a colour match, a sampler, a model loader), said in the page's
 * language (locales.js nodeName_*), for the workflow flow's finishing boxes, its summary and the
 * titles of the node values; a node not in the list, or one its user titled, keeps its own name.
 * Where a plain name is shown, the node's type stays in reach (its tooltip or a pale note after it).
 */

import { translate as t } from './locales.js';

const KEYS = {
    ColorMatch: 'ColorMatch', ImageSharpen: 'Sharpen', ImageBlur: 'Blur', ImageInvert: 'Invert',
    ImageUpscaleWithModel: 'UpscaleModel', ImageScale: 'Resize', ImageScaleBy: 'Resize', ImageScaleToTotalPixels: 'Resize',
    JoinImageWithAlpha: 'Alpha', AdjustBrightness: 'Brightness', AdjustContrast: 'Contrast', ImageCrop: 'Crop',
    ImageCompositeMasked: 'Composite', ControlNetApply: 'ControlApply', ControlNetApplyAdvanced: 'ControlApply',
    ControlNetApplySD3: 'ControlApply', ControlNetLoader: 'ControlLoader', CheckpointLoaderSimple: 'Checkpoint',
    UNETLoader: 'Unet', DualCLIPLoader: 'DualClip', CLIPLoader: 'Clip', VAELoader: 'Vae', LoraLoader: 'Lora',
    LoraLoaderModelOnly: 'Lora', 'Power Lora Loader (rgthree)': 'LoraStack', CLIPTextEncode: 'Prompt',
    KSampler: 'Sampler', KSamplerAdvanced: 'SamplerSplit', SamplerCustomAdvanced: 'SamplerCustom', KSamplerSelect: 'SamplerPick',
    BasicScheduler: 'Scheduler', ManualSigmas: 'Sigmas', SplitSigmas: 'SplitSigmas', CFGGuider: 'CfgGuider', BasicGuider: 'Guider',
    FluxGuidance: 'FluxGuidance', RandomNoise: 'Noise', EmptyLatentImage: 'Empty', EmptySD3LatentImage: 'Empty',
    EmptyFlux2LatentImage: 'Empty', LatentUpscaleBy: 'LatentUpscale', VAEDecode: 'Decode', VAEEncode: 'Encode',
    LoadImage: 'LoadImage', SaveImage: 'SaveImage', PreviewImage: 'Preview', SaveVideo: 'SaveVideo', CreateVideo: 'CreateVideo',
    ModelSamplingAuraFlow: 'Shift', ModelSamplingSD3: 'Shift', ModelSamplingFlux: 'Shift',
};

/** The plain name of node type `type`, or '' when it has none. */
export const nodeLabel = type => (KEYS[type] ? t(`nodeName_${KEYS[type]}`) : '');

/** How a node is called: its plain name when it is not titled by its user (its title, else its type, otherwise). */
export function nodeName(node) {
    const own = node?.title && node.title !== node.type ? node.title : '';
    return own || nodeLabel(node?.type) || node?.type || '';
}

/** A part of `flow` by name: a finishing node not titled by its user by its plain name, anything else by its own. */
export function partName(part, flow) {
    const type = part.kind === 'post' ? flow?.nodes?.get(part.ids[0])?.type : '';
    return type && part.name === type ? nodeLabel(type) || part.name : part.name;
}

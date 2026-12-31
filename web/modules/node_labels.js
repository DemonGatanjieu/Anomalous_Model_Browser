/**
 * Plain names for common ComfyUI nodes (a colour match, a sampler, a model loader), and for those Tab offers that
 * ComfyUI leaves in English, said in the page's language (locales.js nodeName_*), for the workflow flow's finishing
 * boxes, its summary, the titles of the node values and the Tab list; a node not in the list, or one its user titled, keeps its own name.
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
    // ComfyUI has no Chinese name for these.
    ColorTransfer: 'ColorTransfer', Painter: 'Painter', SDPoseKeypointExtractor: 'PoseFind', SDPoseDrawKeypoints: 'PoseDraw',
    QwenImageDiffsynthControlnet: 'QwenControl', EasyCache: 'EasyCache', CFGZeroStar: 'CfgZeroStar', SamplerLCM: 'SamplerLcm',
    MiniMaxH3SigmaShift: 'MiniMaxShift', TextGenerateLTX2Prompt: 'Ltx2Prompt', TextEncodeFibo2: 'Fibo2Prompt',
    TextEncodeMageFlowEdit: 'MageFlowEdit', TextEncodeBooguEdit: 'BooguEdit', TextEncodeJoyImageEdit: 'JoyImageEdit',
    'TextEncodeAceStepAudio1.5': 'AceStepPrompt', 'EmptyAceStep1.5LatentAudio': 'AceStepEmpty', ARVideoI2V: 'ArVideo',
    BerniniConditioning: 'Bernini', WanSCAILToVideo: 'WanScail', WanAnimate2ToVideo: 'WanAnimate', WanAnimate2Cache: 'WanAnimateCache',
    WanDancerVideo: 'WanDancer', WanDancerEncodeAudio: 'WanDancerAudio', WanDancerPadKeyframesList: 'WanDancerFrames',
    WanInfiniteTalkToVideo: 'WanTalk', VOIDInpaintConditioning: 'VoidInpaint', VOIDWarpedNoise: 'VoidNoise',
    VOIDWarpedNoiseSource: 'VoidNoiseSource', VOIDSampler: 'VoidSampler',
    // Nor have the packs many people use.
    FaceDetailer: 'FaceDetailer', UltralyticsDetectorProvider: 'Detector', SAMLoader: 'Sam', UltimateSDUpscale: 'TiledUpscale',
    UnetLoaderGGUF: 'UnetGguf', CLIPLoaderGGUF: 'ClipGguf', DualCLIPLoaderGGUF: 'DualClipGguf', AnimaLLLiteApply_sdscripts: 'AnimaControl',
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

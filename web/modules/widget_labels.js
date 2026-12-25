/**
 * Plain names for the values ComfyUI's common nodes hold (steps, a model's name, a size), said in the
 * page's language, for a workflow's details: its key values, what a preset changes and every node's
 * values. A value not in the list keeps its own name; where a plain name shows, the own one stays in reach
 * (its tooltip).
 */

import { translate as t } from './locales.js';
import { FRAME_WIDGETS, RATE_WIDGETS } from './video_length.js';

const KEYS = {
    steps: 'recipeDetailSteps', cfg: 'recipeDetailCFG', sampler_name: 'recipeDetailSampler', scheduler: 'recipeDetailScheduler',
    denoise: 'recipeDetailDenoise', guidance: 'readingGuidance', scale_by: 'readingScale',
    width: 'widgetName_width', height: 'widgetName_height', batch_size: 'widgetName_batch',
    seed: 'widgetName_seed', noise_seed: 'widgetName_seed', control_after_generate: 'widgetName_afterRun',
    ckpt_name: 'recipeDetailModel', unet_name: 'recipeDetailModel', model_name: 'recipeDetailModel',
    clip_name: 'widgetName_clip', clip_name1: 'widgetName_clip', clip_name2: 'widgetName_clip', vae_name: 'widgetName_vae',
    lora_name: 'widgetName_lora', control_net_name: 'readingKindControl',
    strength: 'widgetName_strength', strength_model: 'widgetName_strength', strength_clip: 'widgetName_strengthClip',
    weight_dtype: 'widgetName_dtype', device: 'widgetName_device', type: 'widgetName_type',
    upscale_method: 'widgetName_upscaleMethod', filename_prefix: 'widgetName_filePrefix', text: 'recipeDetailPrompts',
    add_noise: 'widgetName_addNoise', return_with_leftover_noise: 'widgetName_leftNoise',
    tile_size: 'widgetName_tile', overlap: 'widgetName_overlap', temporal_size: 'widgetName_tileFrames', temporal_overlap: 'widgetName_overlapFrames',
    start_at_step: 'widgetName_fromStep', end_at_step: 'widgetName_toStep',
    ...Object.fromEntries(FRAME_WIDGETS.map(name => [name, 'readingFrames'])),
    ...Object.fromEntries(RATE_WIDGETS.map(name => [name, 'readingFps'])),
};

/** ComfyUI's own name of the button that uploads a picture; a workflow saves its caption ("image") like a value, but there is nothing to read or set. */
export const UPLOAD_BUTTON = 'upload';

/** The plain name of widget `name`, or '' when it has none. */
export const widgetLabel = name => (Object.hasOwn(KEYS, name) ? t(KEYS[name]) : '');

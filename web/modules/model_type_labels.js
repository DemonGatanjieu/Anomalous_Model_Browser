/**
 * Single pure-JS source of truth for model-group naming, default priority order, and group
 * matching shared by the Models page (ui_model_types.js), folder column (ui_folder_list.js),
 * folder settings (ui_folder_manager.js), AI Workbench materials picker (ai_toolbox_data.js,
 * ui_ai_toolbox_sources.js), and reusable model picker (ai_model_pick.js, ui_ai_model_pick.js).
 * No DOM, no network, no ComfyUI app imports.
 */

export const TYPE_NAMES = Object.freeze({
    checkpoints: 'Checkpoint', loras: 'LoRA', vae: 'VAE', controlnet: 'ControlNet',
    unet: 'UNet', diffusion_models: 'Diffusion', clip: 'CLIP', text_encoders: 'Text Encoder',
    clip_vision: 'CLIP Vision', embeddings: 'Embedding', upscale_models: 'Upscale',
    hypernetworks: 'Hypernetwork', style_models: 'Style', gligen: 'GLIGEN', photomaker: 'PhotoMaker',
});

export const DEFAULT_TYPE_ORDER = Object.freeze([
    'checkpoints', 'diffusion_models', 'unet', 'loras', 'vae', 'controlnet',
    'text_encoders', 'clip', 'clip_vision', 'embeddings', 'upscale_models',
    'hypernetworks', 'style_models', 'gligen', 'photomaker',
]);

export function typeOrderRank(type) {
    const at = DEFAULT_TYPE_ORDER.indexOf(String(type || ''));
    return at >= 0 ? at : DEFAULT_TYPE_ORDER.length;
}

// The types people browse by picture; the others (VAE, CLIP, upscalers...) are parts other models need.
const BROWSED_TYPES = new Set(['checkpoints', 'diffusion_models', 'unet', 'loras', 'controlnet', 'embeddings']);

/** Whether the models page gives this type a chip of its own rather than a line under 「其他」. */
export const isBrowsedType = group => BROWSED_TYPES.has(String(group?.type || ''));

export function typeLabel(group) {
    const raw = group?.label || group?.group_id || group?.type || '';
    const [, base, suffix = ''] = String(raw).match(/^(.*?)( \(\d+\))?$/);
    return (TYPE_NAMES[base] || base) + suffix;
}

export function isCommonModelType(type) {
    return Object.hasOwn(TYPE_NAMES, type);
}

const folderTreeCount = folders => Object.values(folders || {}).reduce((sum, folder) => sum + (folder.model_count || 0), 0);

export function groupModelCount(group) {
    if (!group) return 0;
    if (typeof group.model_count === 'number') return group.model_count;
    if (Array.isArray(group.roots) && group.roots.length) {
        return group.roots.reduce((sum, root) => sum + (typeof root.model_count === 'number' ? root.model_count : folderTreeCount(root.folders)), 0);
    }
    return folderTreeCount(group.folders);
}

export function sameGroup(group, scope) {
    if (!group || !scope) return false;
    if (group.group_id && scope.group_id) return group.group_id === scope.group_id;
    if (Array.isArray(group.roots) && group.roots.length) {
        return group.roots.some(root => root.type === scope.type && root.path_idx === scope.path_idx);
    }
    return group.type === scope.type && group.path_idx === scope.path_idx;
}

export function findModelGroup(groups, type, pathIdx) {
    return (groups || []).find((group) => {
        if (Array.isArray(group.roots) && group.roots.length) {
            return group.roots.some(root => root.type === type && root.path_idx === pathIdx);
        }
        return group.type === type && group.path_idx === pathIdx;
    }) || null;
}

export function modelGroupKey(item) {
    return String(item?.group || item?.type || '').trim();
}

export function modelGroupOrder(item) {
    const order = item?.group_order;
    return typeof order === 'number' && Number.isFinite(order) ? order : typeOrderRank(modelGroupKey(item));
}

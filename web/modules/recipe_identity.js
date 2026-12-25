/**
 * Pure helpers for recipe model references and provenance labels. One list of a saved workflow's models
 * (deriveRecipeModelReferences) serves its whole details page: the state in its bar, the model list of
 * its values and the reading view; it holds the references saved with it, then every other model file
 * a node of the workflow (subgraphs opened) names, by the folder rule Model Check uses (model_policies.js).
 */

import { inferModelFolderTypes } from './model_policies.js';
import { TYPE_NAMES } from './model_type_labels.js';

const MODEL_FILE_PATTERN = /\.(?:safetensors|ckpt|pt|pth|bin|sft|gguf)$/i;
const VERIFIABLE_RECIPE_MODEL_CATEGORIES = new Set([
    'checkpoint',
    'lora',
    'unet',
    'controlnet',
    'vae',
    'text_encoder',
    'clip_vision',
    'model_patch',
    'upscale_model',
    'style_model',
]);
/** The folders of each category, and back: a reference is looked up in its category's folders. */
const CATEGORY_FOLDERS = {
    checkpoint: ['checkpoints'],
    unet: ['unet', 'diffusion_models'],
    lora: ['loras'],
    vae: ['vae'],
    text_encoder: ['text_encoders', 'clip'],
    clip_vision: ['clip_vision'],
    controlnet: ['controlnet'],
    model_patch: ['model_patches'],
    upscale_model: ['upscale_models'],
    style_model: ['style_models'],
};
const FOLDER_CATEGORY = Object.fromEntries(Object.entries(CATEGORY_FOLDERS).flatMap(([category, folders]) => folders.map(folder => [folder, category])));
/** Single-file loaders of other folders. Must stay in sync with LOADER_SPECS in api/recipe_schema.py. */
const LOADER_SPECS = {
    modelpatchloader: [0, 'model_patch', 'name'],
    upscalemodelloader: [0, 'upscale_model', 'model_name'],
    stylemodelloader: [0, 'style_model', 'style_model_name'],
    animallliteapply_sdscripts: [0, 'controlnet', 'lllite_name'],
};

function nodeType(node) {
    return String(node?.type || node?.class_type || '').trim();
}

function nodeTitle(node) {
    return String(node?._meta?.title || node?.title || nodeType(node) || 'Unknown node').trim();
}

/**
 * All-in-one loaders with a verified serialized widget layout. Must stay in sync
 * with ALL_IN_ONE_LOADER_SPECS in api/recipe_schema.py. Arbitrary third-party
 * widgets stay parameters: guessing categories from file names mislabels models.
 */
export const ALL_IN_ONE_LOADER_SPECS = Object.freeze({
    // ComfyUI-Easy-Use: ckpt_name, vae_name, clip_skip, lora_name, ...
    'easy a1111loader': [[0, 'checkpoint', 'ckpt_name'], [1, 'vae', 'vae_name'], [3, 'lora', 'lora_name']],
    // ComfyUI-Easy-Use: ckpt_name, config_name, vae_name, clip_skip, lora_name, ...
    'easy fullloader': [[0, 'checkpoint', 'ckpt_name'], [2, 'vae', 'vae_name'], [4, 'lora', 'lora_name']],
    // efficiency-nodes-comfyui: ckpt_name, vae_name, clip_skip, lora_name, ...
    'efficient loader': [[0, 'checkpoint', 'ckpt_name'], [1, 'vae', 'vae_name'], [3, 'lora', 'lora_name']],
});

/** Loader values that mean "no file selected". */
const PLACEHOLDER_MODEL_VALUES = new Set(['none', 'baked vae']);

export function isAllInOneLoaderType(type) {
    return Object.prototype.hasOwnProperty.call(ALL_IN_ONE_LOADER_SPECS, String(type || '').trim().toLowerCase());
}

export function isPlaceholderModelValue(value) {
    return PLACEHOLDER_MODEL_VALUES.has(String(value ?? '').trim().toLowerCase());
}

/** [widgetIndex, category, widgetName] triples for known loader nodes (by type). */
export function deriveNodeModelSpecs(nodeOrType) {
    const type = typeof nodeOrType === 'string' ? nodeOrType : nodeType(nodeOrType);
    const lowered = type.trim().toLowerCase();
    if (isAllInOneLoaderType(lowered)) return ALL_IN_ONE_LOADER_SPECS[lowered].map((spec) => [...spec]);
    if (/checkpointloader(simple)?$/.test(lowered)) return [[0, 'checkpoint', 'checkpoint']];
    if (lowered.endsWith('unetloader')) return [[0, 'unet', 'unet']];
    if (/loraloader/.test(lowered)) return [[0, 'lora', 'lora']];
    if (lowered.endsWith('vaeloader')) return [[0, 'vae', 'vae']];
    if (lowered.endsWith('clipvisionloader')) return [[0, 'clip_vision', 'clip_vision']];
    if (lowered.endsWith('controlnetloader')) return [[0, 'controlnet', 'controlnet']];
    if (Object.hasOwn(LOADER_SPECS, lowered)) return [[...LOADER_SPECS[lowered]]];
    if (/(^|[^a-z])(?:dual|triple)?cliploader$/.test(lowered)) {
        const specs = [[0, 'text_encoder', 'clip']];
        if (lowered.includes('dualclip') || lowered.includes('tripleclip')) specs.push([1, 'text_encoder', 'clip']);
        if (lowered.includes('tripleclip')) specs.push([2, 'text_encoder', 'clip']);
        return specs;
    }
    return [];
}

const POWER_LORA_TYPE = 'power lora loader (rgthree)';
const EASY_LORA_STACK_TYPE = 'easy lorastack';
const EASY_STACK_ROWS = 10;

/**
 * Every model a saved node names: [widgetIndex, category, widgetName, value]. Known loaders by
 * position (deriveNodeModelSpecs); two stack nodes by their rows: rgthree's Power Lora Loader (a
 * row is an object { on, lora, strength }; switched-off rows load nothing) and Easy-Use's LoRA
 * stack (lora_N_name at 3 + 4·(N−1), up to num_loras). Must stay in sync with
 * _model_reference_values in api/recipe_schema.py.
 */
export function nodeModelValues(node) {
    const values = Array.isArray(node?.widgets_values) ? node.widgets_values : [];
    const lowered = nodeType(node).toLowerCase();
    if (lowered === POWER_LORA_TYPE) {
        const rows = values.flatMap((value, index) => (value && typeof value === 'object' && 'lora' in value ? [[index, value]] : []));
        return rows.flatMap(([index, value], row) => (value.on === false ? [] : [[index, 'lora', `lora_${row + 1}`, value.lora]]));
    }
    if (lowered === EASY_LORA_STACK_TYPE) {
        const count = Math.min(Math.max(Math.trunc(Number(values[2])) || 0, 0), EASY_STACK_ROWS);
        return Array.from({ length: count }, (_, row) => [3 + 4 * row, 'lora', `lora_${row + 1}_name`, values[3 + 4 * row]]);
    }
    return deriveNodeModelSpecs(node).map(([index, category, name]) => [index, category, name, values[index]]);
}

function statusFor(identity) {
    const status = identity?.status;
    return ['verified', 'unverified', 'unavailable'].includes(status) ? status : 'unavailable';
}

export function normaliseIdentity(identity) {
    const result = { ...(identity || {}) };
    result.status = statusFor(identity);
    if (typeof result.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(result.sha256)) delete result.sha256;
    if (!Number.isFinite(Number(result.size))) delete result.size;
    return result;
}

function workflowIdentity(workflow, nodeId, savedValue) {
    const hashes = workflow?.extra?.anomalous_hashes;
    if (!hashes || typeof savedValue !== 'string') return null;
    const normalized = savedValue.replace(/\\/g, '/');
    const windowsPath = savedValue.replace(/\//g, '\\');
    const record = hashes[`${nodeId}_${savedValue}`]
        || hashes[`${nodeId}_${normalized}`]
        || hashes[`${nodeId}_${windowsPath}`]
        || hashes[savedValue]
        || hashes[normalized]
        || hashes[windowsPath];
    const sha256 = typeof record === 'string' ? record : record?.hash;
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) return null;
    const identity = {
        status: 'verified',
        sha256: sha256.toLowerCase(),
        provenance: 'workflow snapshot',
    };
    if (record?.size !== null && record?.size !== '' && Number.isFinite(Number(record?.size))) {
        identity.size = Number(record.size);
    }
    return identity;
}

/** The hash `data` (a card, a preset or a kept version) recorded for the model file `value` of node `nodeId`, or ''. */
export function recordedHash(data, nodeId, value) {
    const saved = (data?.params?.model_references || []).find(reference => reference?.saved_value === value && reference.identity?.sha256);
    return (workflowIdentity(data?.workflow, nodeId, value)?.sha256 || normaliseIdentity(saved?.identity).sha256 || '').toLowerCase();
}

/** What kind of model the box `widgetName` of a node of `type` holds ("ControlNet"), or '' when that is not known. */
export function modelKind(type, widgetName) {
    const spec = deriveNodeModelSpecs(type).find(([, , name]) => name === widgetName);
    const folders = spec ? CATEGORY_FOLDERS[spec[1]] : inferModelFolderTypes({ type }, { name: widgetName });
    return TYPE_NAMES[folders[0]] || '';
}

export function canVerifyRecipeModelReference(reference) {
    return VERIFIABLE_RECIPE_MODEL_CATEGORIES.has(String(reference?.category || '').toLowerCase());
}

/** The folders a reference is looked up in: its own, else its category's; null (every folder) when neither is known. */
export function referenceFolderTypes(reference) {
    if (Array.isArray(reference?.folder_types) && reference.folder_types.length) return reference.folder_types;
    return CATEGORY_FOLDERS[String(reference?.category || '').toLowerCase()] || null;
}

const namesCache = new Map();
/** A node type's widget names in order, as ComfyUI makes it ([] off ComfyUI or for a type it cannot make). */
function widgetNames(type) {
    if (!namesCache.has(type)) {
        let names = [];
        try {
            names = (globalThis.LiteGraph?.createNode?.(type)?.widgets || []).map(widget => widget.name || '');
        } catch (_) { /* a type that cannot be made off the canvas: its values stay unnamed */ }
        namesCache.set(type, names);
    }
    return namesCache.get(type);
}

/** [widgetIndex, category, widgetName, value, folders] of every model file `node` names: a known loader's, else any value naming a model file (Model Check's rule). */
function anyModelValues(node) {
    const known = nodeModelValues(node);
    if (known.length) return known.map(entry => [...entry, CATEGORY_FOLDERS[entry[1]] || null]);
    const values = Array.isArray(node?.widgets_values) ? node.widgets_values : [];
    const names = widgetNames(nodeType(node));
    return values.flatMap((value, index) => {
        if (typeof value !== 'string' || !MODEL_FILE_PATTERN.test(value)) return [];
        const folders = inferModelFolderTypes({ type: nodeType(node) }, { name: names[index] || '' });
        return [[index, FOLDER_CATEGORY[folders[0]] || '', names[index] || '', value, folders.length ? folders : null]];
    });
}

/** The folders the model value at `index` of `node` is picked from (as anyModelValues reads it); null when it is no model value it knows. */
export function modelSlotFolders(node, index) {
    const entry = anyModelValues(node).find(([widgetIndex]) => widgetIndex === index);
    return entry ? entry[4] : null;
}

/** References for the model files `nodes` (the workflow with its subgraphs opened, recipe_flow's flow.nodes) name that `references` lacks. */
function moreReferences(recipe, references, nodes) {
    const more = [];
    for (const node of nodes || []) {
        for (const [widgetIndex, category, widgetName, value, folders] of anyModelValues(node)) {
            if (typeof value !== 'string' || !value.trim() || isPlaceholderModelValue(value)) continue;
            if ([...references, ...more].some(reference => reference.saved_value === value)) continue;
            more.push({
                node_id: node?.id ?? null, node_type: nodeType(node) || 'Unknown', node_title: nodeTitle(node),
                widget_index: widgetIndex, widget_name: widgetName, saved_value: value, category, folder_types: folders,
                base_model: recipe?.params?.baseModel || null,
                identity: workflowIdentity(recipe?.workflow, node?.id, value) || { status: 'unverified' },
            });
        }
    }
    return more;
}

/** Every model of a saved workflow: its saved references (or ones read from its nodes), then any other model file `nodes` name. */
export function deriveRecipeModelReferences(recipe, nodes = null) {
    const references = savedReferences(recipe);
    return [...references, ...moreReferences(recipe, references, nodes)];
}

function savedReferences(recipe) {
    const stored = recipe?.params?.model_references;
    if (Array.isArray(stored) && stored.length) {
        return stored.map((reference) => ({
            ...reference,
            identity: normaliseIdentity(reference.identity),
        }));
    }

    const references = [];
    for (const node of recipe?.workflow?.nodes || []) {
        const type = nodeType(node);
        for (const [widgetIndex, category, widgetName, savedValue] of nodeModelValues(node)) {
            if (typeof savedValue !== 'string' || !savedValue.trim() || isPlaceholderModelValue(savedValue)) continue;
            const identity = workflowIdentity(recipe?.workflow, node?.id, savedValue)
                || { status: 'unverified' };
            references.push({
                node_id: node?.id ?? null,
                node_type: type || 'Unknown',
                node_title: nodeTitle(node),
                widget_index: widgetIndex,
                widget_name: widgetName,
                saved_value: savedValue,
                category,
                base_model: recipe?.params?.baseModel || null,
                identity,
            });
        }
    }
    return references;
}

export function shortHash(value) {
    if (typeof value !== 'string' || !value) return '';
    return value.length > 16 ? `${value.slice(0, 12)}...${value.slice(-4)}` : value;
}

export function recipeReferenceKey(reference) {
    return [
        reference?.node_id ?? '',
        reference?.widget_index ?? '',
        reference?.category ?? '',
        reference?.saved_value ?? '',
    ].join('\u001f');
}

export function formatIdentitySize(value) {
    const size = Number(value);
    if (!Number.isFinite(size) || size < 0) return '';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

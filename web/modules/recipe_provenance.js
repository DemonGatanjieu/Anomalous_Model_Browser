/** UI-neutral helpers for Workflow Recipe model provenance records. */

import { nodeModelValues } from './recipe_identity.js';

const MODEL_FILE_PATTERN = /\.(?:safetensors|ckpt|pt|bin|sft|gguf)$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;

function cloneJson(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
}

function pathVariants(value) {
    if (typeof value !== 'string') return [];
    return [...new Set([
        value,
        value.replace(/\\/g, '/'),
        value.replace(/\//g, '\\'),
    ])];
}

function nodeHashKeys(nodeId, value) {
    return pathVariants(value).map((variant) => `${nodeId}_${variant}`);
}

function provenanceMap(workflow) {
    const hashes = workflow?.extra?.anomalous_hashes;
    return hashes && typeof hashes === 'object' && !Array.isArray(hashes) ? hashes : null;
}

export function findWorkflowHashRecord(workflow, nodeId, value) {
    const hashes = provenanceMap(workflow);
    if (!hashes) return null;
    const keys = [
        ...nodeHashKeys(nodeId, value),
        ...pathVariants(value),
    ];
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(hashes, key)) return cloneJson(hashes[key]);
    }
    return null;
}

function writeNodeHashRecord(hashes, nodeId, value, record) {
    for (const key of nodeHashKeys(nodeId, value)) hashes[key] = cloneJson(record);
}

/** A recipe copy of this picture. Address loader slots exactly, including rgthree row objects. */
export function workflowWithOutputModels(source, picks, widgetName) {
    const workflow = structuredClone(source);
    const nodes = new Map(workflow.nodes.map(node => [String(node.id), node]));
    const hashes = provenanceMap(workflow);
    for (const pick of picks) {
        const node = nodes.get(String(pick.node_id));
        const slot = node && nodeModelValues(node).find(([i]) => i === pick.widget_index);
        const record = findWorkflowHashRecord(source, pick.node_id, pick.original);
        const hash = typeof record === 'string' ? record : record?.hash;
        if (!slot || slot[3] !== pick.original || typeof hash !== 'string' || hash.trim().toLowerCase() !== pick.sha256.toLowerCase()) {
            throw new Error('output_selection_changed');
        }
        const replacePath = value => {
            if (value === pick.original) return pick.widget_value;
            if (value?.lora === pick.original) return { ...value, lora: pick.widget_value };
            throw new Error('output_selection_changed');
        };
        node.widgets_values[pick.widget_index] = replacePath(node.widgets_values[pick.widget_index]);
        if (node.widgets_values_named && Object.keys(node.widgets_values_named).length) {
            const name = widgetName(node.id, pick.widget_index);
            if (!name) throw new Error('output_selection_changed');
            if (Object.hasOwn(node.widgets_values_named, name)) {
                node.widgets_values_named[name] = replacePath(node.widgets_values_named[name]);
            }
        }
        const occupied = findWorkflowHashRecord(source, node.id, pick.widget_value);
        const previous = typeof occupied === 'string' ? occupied : occupied?.hash;
        if (typeof previous === 'string' && previous.trim().toLowerCase() !== pick.sha256.toLowerCase()) {
            throw new Error('output_selection_changed');
        }
        writeNodeHashRecord(hashes, node.id, pick.widget_value, record);
    }
    return workflow;
}

/** Build node-ID-remapped provenance for appending a partial recipe. */
export function remapWorkflowHashRecords(workflow, idMap) {
    const remapped = {};
    if (!(idMap instanceof Map) || !provenanceMap(workflow)) return remapped;
    for (const node of workflow?.nodes || []) {
        const newId = idMap.get(String(node?.id));
        if (newId === undefined || !Array.isArray(node?.widgets_values)) continue;
        const values = new Set([...node.widgets_values, ...nodeModelValues(node).map(slot => slot[3])]);
        for (const value of values) {
            if (typeof value !== 'string' || !MODEL_FILE_PATTERN.test(value)) continue;
            const record = findWorkflowHashRecord(workflow, node.id, value);
            if (record !== null) writeNodeHashRecord(remapped, newId, value, record);
        }
    }
    return remapped;
}

/** Merge remapped recipe provenance into the live graph without deleting host data. */
export function mergeRecipeHashRecords(graph, workflow, idMap) {
    const additions = remapWorkflowHashRecords(workflow, idMap);
    const keys = Object.keys(additions);
    if (!keys.length) return 0;
    if (!graph.extra || typeof graph.extra !== 'object') graph.extra = {};
    if (!graph.extra.anomalous_hashes || typeof graph.extra.anomalous_hashes !== 'object') {
        graph.extra.anomalous_hashes = {};
    }
    Object.assign(graph.extra.anomalous_hashes, additions);
    return keys.length;
}


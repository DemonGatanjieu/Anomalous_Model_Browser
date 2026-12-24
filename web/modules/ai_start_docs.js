/**
 * Notes brought to a new AI task from the computer (ui_copilot_home_attach.js): a ComfyUI workflow
 * (.json) or plain words (.txt, .md), read in the page as data only and handed to the AI as a
 * message of text. Nothing in them runs: a workflow is parsed with JSON.parse and only described
 * (its node types, how many, the model files it names); words are cut to fit a message. Sizes are
 * checked before anything is read. No DOM.
 */

export const MAX_TEXT_BYTES = 64 * 1024;
export const MAX_WORKFLOW_BYTES = 4 * 1024 * 1024;
export const MAX_NOTE_CHARS = 1800; // a message holds 2000 (api/ai_panels.py MAX_MESSAGE), its heading included
const MODEL_FILE = /\.(safetensors|sft|gguf|ckpt|pt|pth|bin)$/i;
const TYPES_NAMED = 8;
const MODELS_NAMED = 6;

/** 'workflow' | 'text' by the file's name; null for anything else. */
export function docKind(file) {
    const name = String(file?.name || '').toLowerCase();
    if (name.endsWith('.json')) return 'workflow';
    if (name.endsWith('.txt') || name.endsWith('.md')) return 'text';
    return null;
}

/** The nodes of a workflow, either way ComfyUI writes one: [{ type, values }]; null when it is none. */
export function workflowNodes(data) {
    if (data && Array.isArray(data.nodes)) {
        return data.nodes.filter(node => node && typeof node.type === 'string')
            .map(node => ({ type: node.type, values: Array.isArray(node.widgets_values) ? node.widgets_values : [] }));
    }
    if (data && typeof data === 'object' && !Array.isArray(data)) { // the API form: { "3": { class_type, inputs } }
        const nodes = Object.values(data).filter(node => node && typeof node.class_type === 'string');
        if (nodes.length) return nodes.map(node => ({ type: node.class_type, values: Object.values(node.inputs || {}) }));
    }
    return null;
}

/**
 * What a workflow holds, for the AI: { count, types: [[type, how many]] (most first), models: [file] }.
 * Null when `data` is no workflow.
 */
export function describeWorkflow(data) {
    const nodes = workflowNodes(data);
    if (!nodes?.length) return null;
    const counted = new Map();
    const models = new Set();
    for (const node of nodes) {
        counted.set(node.type, (counted.get(node.type) || 0) + 1);
        for (const value of node.values) {
            if (typeof value === 'string' && MODEL_FILE.test(value.trim())) models.add(value.trim().split(/[\\/]/).pop());
        }
    }
    return { count: nodes.length, types: [...counted].sort((a, b) => b[1] - a[1]), models: [...models] };
}

const cut = (text, most, more) => (text.length > most ? `${text.slice(0, most)}${more}` : text);

/**
 * Reads `file` (a File, or anything with name, size and text()) into the message the AI gets:
 * { name, kind, text }. Throws an Error whose message is a locale key ('aiStartDocUnsupported',
 * 'aiStartDocTooBig', 'aiStartDocNotWorkflow'); `t` writes the words.
 */
export async function readDoc(file, t) {
    const kind = docKind(file);
    if (!kind) throw new Error('aiStartDocUnsupported');
    if (!(file.size >= 0) || file.size > (kind === 'text' ? MAX_TEXT_BYTES : MAX_WORKFLOW_BYTES)) throw new Error('aiStartDocTooBig');
    const name = String(file.name);
    const raw = await file.text();
    if (kind === 'text') {
        const words = raw.replace(/\r\n?/g, '\n').trim();
        return { name, kind, text: t('aiStartDocNote', { name, text: cut(words, MAX_NOTE_CHARS, t('aiStartDocCut')) }) };
    }
    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        throw new Error('aiStartDocNotWorkflow');
    }
    const found = describeWorkflow(data);
    if (!found) throw new Error('aiStartDocNotWorkflow');
    const sep = t('listSeparator');
    const types = found.types.slice(0, TYPES_NAMED).map(([type, count]) => (count > 1 ? `${type} ×${count}` : type)).join(sep);
    const models = found.models.length ? t('aiStartWorkflowModels', { list: found.models.slice(0, MODELS_NAMED).join(sep) }) : '';
    const text = t('aiStartWorkflowNote', { name, count: found.count, types: found.types.length > TYPES_NAMED ? `${types}${sep}…` : types, models });
    return { name, kind, text: cut(text, MAX_NOTE_CHARS, t('aiStartDocCut')) };
}

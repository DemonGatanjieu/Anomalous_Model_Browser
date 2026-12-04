/**
 * ComfyUI's own workflow templates, read only (api/official_templates.py): the list and one template's
 * details for the template browser (ui_official_templates.js, ui_official_template_detail.js), Model Check's
 * download dialog for the models a template lacks, and opening one in a canvas tab of its own. No DOM.
 */

import { app } from '../../../scripts/app.js';
import { fetchDownloadSettings, hfMirrorOn } from './model_download.js';

export const TEMPLATE_PAGE = 30;
export const TEMPLATE_STATUSES = Object.freeze(['ready', 'missing_models', 'missing_nodes', 'paid_api']);

async function json(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data.error || `HTTP ${response.status}`);
        error.status = response.status;
        throw error;
    }
    return data;
}

/**
 * One page of templates: {available, total, categories, items, skipped}. `ask`: {q, category, lang,
 * onlyRunnable, hidePaid, offset}.
 */
export function listTemplates(ask, signal) {
    const query = new URLSearchParams({
        lang: ask.lang === 'zh' ? 'zh' : 'en', hide_paid: ask.hidePaid ? '1' : '0', only_runnable: ask.onlyRunnable ? '1' : '0',
        offset: String(ask.offset || 0), limit: String(TEMPLATE_PAGE),
    });
    if (ask.q) query.set('q', ask.q);
    if (ask.category) query.set('category', ask.category);
    return json(`/anomalous/official_templates?${query}`, { signal });
}

/** A template's list fields with its `workflow`, `missing_nodes` and `missing_models` ({filename, directory, url}). */
export const templateDetail = (name, signal) => json(`/anomalous/official_templates/detail?name=${encodeURIComponent(name)}`, { signal });

/**
 * Where the models a template lacks can be downloaded from, as Model Check asks it (POST /anomalous/download/lookup):
 * {items: [{entry, info}] for its download dialog, unfound: [{filename, reason}], settings}. The files go where the
 * template names them (the top of their model folder), so the template finds them; the dialog can change that.
 */
export async function lookupTemplateModels(models) {
    const saved = await fetchDownloadSettings().catch(() => ({ place: 'workflow', folder: '', hf_mirror: null }));
    const items = models.map((model, index) => ({ key: `m${index}`, value: model.filename, types: [model.directory], url: model.url || '' }));
    const data = await json('/anomalous/download/lookup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items, hf_mirror: hfMirrorOn(saved) }),
    });
    const found = [];
    const unfound = [];
    for (const result of data.results || []) {
        const model = models[Number(String(result.key).slice(1))];
        if (!model) continue;
        if (!result.found || !result.type) {
            unfound.push({ filename: model.filename, reason: result.type ? result.reason || 'not_found' : 'no_folder' });
            continue;
        }
        found.push({ entry: { value: model.filename, record: { hash: '' } }, info: { ...result, roots: data.roots?.[result.type] || [] } });
    }
    return { items: found, unfound, settings: { ...saved, place: 'workflow', folder: '' } };
}

/** The template's canvas in a new tab named after it (a "/" in a tab's name is a folder to ComfyUI). */
export async function openTemplate(detail, title) {
    if (!detail?.workflow) throw new Error('This template has no canvas to open.');
    const tab = String(title || detail.name).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || detail.name;
    await app.loadGraphData(structuredClone(detail.workflow), true, true, tab);
}

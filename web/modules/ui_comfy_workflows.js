/**
 * "Saved in ComfyUI" on the Workflows page: ComfyUI's own workflows under AMB's cards (comfy_workflows.js), a row
 * each with a sketch of its nodes, since most have no picture and a name like "Unsaved Workflow (3)": its name,
 * steps, LoRAs, nodes, day and model. A press opens that very file; "Keep in AMB" makes a card of a copy. The
 * newest few show, the rest on a press; the page's search goes through them too. Also the other way, for the ⋯ of
 * AMB's cards: a copy into ComfyUI's list, but not from the sandbox, which could not take it back.
 */

import { translate as t } from './locales.js';
import { copyToComfy, listComfyWorkflows, openComfyWorkflow, readComfyWorkflow } from './comfy_workflows.js';
import { modelFileStem } from './model_picker.js';
import { inSandbox } from './sandbox_mode.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { paintModelName } from './ui_model_name_switch.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { keepWorkflowText } from './ui_recipe_drop.js';

const SVG = 'http://www.w3.org/2000/svg';
const FIRST = 9;

function sketchOf(sketch) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('anomalous-comfy-sketch');
    const [width, height] = sketch?.size || [100, 60];
    svg.setAttribute('viewBox', `0 0 ${Math.max(1, width)} ${Math.max(1, height)}`);
    for (const [x, y, w, h] of sketch?.boxes || []) {
        const box = document.createElementNS(SVG, 'rect');
        for (const [name, value] of Object.entries({ x, y, width: w, height: h, rx: 1 })) box.setAttribute(name, value);
        svg.append(box);
    }
    return svg;
}

function metaOf(row) {
    const day = new Date(row.modified * 1000);
    const year = day.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
    return [
        row.folder,
        row.media === 'video' ? t('galleryFilterVideos') : '',
        row.steps ? t('workflowsSteps', { count: row.steps }) : '',
        row.loras ? `${row.loras} LoRA` : '',
        row.nodes ? t('comfyFlowNodes', { count: row.nodes }) : '',
        day.toLocaleDateString([], { ...year, month: 'numeric', day: 'numeric' }),
    ].filter(Boolean).join(' · ');
}

/** `action` while `press` is held back, `failed` said when it goes wrong. */
async function run(press, failed, action) {
    if (press.disabled) return;
    press.disabled = true;
    try {
        await action();
    } catch (error) {
        console.error('[AMB] ComfyUI workflow:', error);
        await anomalousAlert(t(failed));
    } finally {
        press.disabled = false;
    }
}

function flowRow(owner, row) {
    const card = el('article', 'anomalous-comfy-flow');
    const words = el('div', 'anomalous-comfy-words');
    const open = button('anomalous-comfy-open', '', () => run(open, 'comfyFlowOpenError', async () => {
        await openComfyWorkflow(row.path);
        owner.close?.();
    }), row.path);
    const name = el('strong', '', row.name);
    const meta = el('small', '', metaOf(row));
    words.append(name, meta);
    if (row.model) words.append(paintModelName(el('small', 'anomalous-comfy-model', modelFileStem(row.model)), row.model));
    open.append(sketchOf(row.sketch), words);
    const kept = owner.comfyKept ??= new Set(); // a second press would make a second card
    const key = `${row.path}:${row.modified}`;
    const keep = button('anomalous-asset-use', t(kept.has(key) ? 'comfyFlowKept' : 'comfyFlowKeep'), () => run(keep, 'recipeSaveError', async () => {
        const file = await readComfyWorkflow(row.path);
        kept.add(key); // before the page is drawn anew
        if (!await keepWorkflowText(owner, file, row.name)) kept.delete(key);
    }), t('comfyFlowKeepTip'));
    keep.disabled = kept.has(key);
    card.append(open, keep);
    return card;
}

/** The rows that go with the page's search and filter; tags and 功能模块 are AMB's own. */
function matching(owner) {
    if (owner.recipeSelectedTags?.size || owner.recipeScopeFilter === 'partial') return [];
    const terms = String(owner.recipeSearchQuery || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return (owner.comfyFlows || []).filter((row) => {
        const text = `${row.path} ${row.model || ''}`.toLocaleLowerCase();
        return terms.every(term => text.includes(term));
    });
}

/** The section for the page as it is searched now, or null when there is nothing to show in it. */
export function comfySection(owner) {
    const rows = matching(owner);
    if (!rows.length) return null;
    const section = el('section', 'anomalous-comfy-flows');
    const head = el('header');
    head.append(el('h3', '', t('comfyFlowsTitle')), el('span', 'anomalous-comfy-count', rows.length), el('small', '', t('comfyFlowsHint')));
    const list = el('div', 'anomalous-comfy-list');
    const show = (count) => {
        list.replaceChildren(...rows.slice(0, count).map(row => flowRow(owner, row)));
        if (count < rows.length) list.append(button('anomalous-comfy-all', t('comfyFlowsAll', { count: rows.length }), () => { owner.comfyFlowsAll = true; show(rows.length); }));
    };
    show(owner.comfyFlowsAll ? rows.length : FIRST);
    section.append(head, list);
    return section;
}

const stamp = rows => (rows || []).map(row => `${row.path}:${row.modified}:${row.size}`).join();

/** Reads ComfyUI's list anew; `changed()` when it is another than the one shown. */
export async function refreshComfyFlows(owner, changed) {
    try {
        const { workflows } = await listComfyWorkflows();
        const other = stamp(workflows) !== stamp(owner.comfyFlows);
        owner.comfyFlows = workflows;
        if (other) changed();
    } catch (error) {
        console.warn('[AMB] ComfyUI\'s workflows could not be listed:', error); // AMB's own stay
    }
}

/** Puts a copy of AMB's workflow in ComfyUI's list, and says under which name. */
export async function offerToComfy(owner, name, workflow) {
    if (inSandbox()) return showWorkbenchToast(t('comfyCopySandbox'), { label: t('dialogOk'), run: () => {} });
    try {
        const made = await copyToComfy(workflow, name);
        showWorkbenchToast(t(made.there ? 'comfyCopyThere' : 'comfyCopied', { name: made.name }));
        if (!made.there) await refreshComfyFlows(owner, () => !owner.recipeDetailView && owner.renderRecipeList(owner.recipeRecords || []));
    } catch (error) {
        console.error('[AMB] Could not put a copy in ComfyUI:', error);
        await anomalousAlert(t('comfyCopyError'));
    }
}

/**
 * A workflow's details: the bar (Back, its name edited in place, the models' state, Open and ⋯),
 * then the flat 阅读 | 参数 switch (ui_reading_view.js: 阅读 is the reading view, on first when one is
 * saved) and, on 参数, one column: its flow (ui_recipe_flow.js, with the preset shown), the row of tabs under it
 * (its own values, each preset, all its pictures, its versions; ui_recipe_sets.js, staying in view
 * while the rest scrolls) and the tab chosen in a panel under them (ui_recipe_set_view.js, or the
 * pictures or versions). Opening on the canvas, editing and model detail end the session. One list of the
 * workflow's models (recipe_identity.js, subgraphs opened) serves the bar, the reading view and the values;
 * a missing one with a file here found in its place (workflow_model_fix.js) or not opens ui_model_fix_panel.js,
 * and a fix saved there draws the details again from the saved card, where they were.
 */

import { app } from '../../../scripts/app.js';
import { translate } from './locales.js';
import { deriveRecipeModelReferences } from './recipe_identity.js';
import { flattenWorkflow } from './workflow_graph.js';
import { findCandidates } from './workflow_model_fix.js';
import { openModelFix } from './ui_model_fix_panel.js';
import { markCanvas, markedWithCard } from './model_check_sync.js';
import { appendRecipeToCanvas } from './recipe_actions.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { renderVersions } from './ui_recipe_versions.js';
import { renderRecipeGallery } from './ui_recipe_gallery.js';
import { recipeCanvasActionLabel, renderInlineTitle, renderReadiness } from './ui_recipe_info.js';
import { renderPresetTabs, listedSets } from './ui_recipe_sets.js';
import { renderSetView } from './ui_recipe_set_view.js';
import { renderFlow } from './ui_recipe_flow.js';
import { exportRecipePackage } from './ui_recipe_package.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { loadCurrentPreviews, openLocalModel } from './ui_recipe_models.js';
import { anomalousAlert } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { createReading, renderReading, renderReadingSwitch } from './ui_reading_view.js';
import { checkStalePresets, renderStaleBar } from './ui_preset_stale.js';

const t = (key, params) => translate(key, params);

/** Hides the browser over the canvas; the Workflows page stays, so opening it again shows the list. */
function closeRecipeWorkspace(owner) {
    owner?.close?.();
}

/** Opens (or appends, a partial one) `recipe` on the canvas; a whole one is marked as card `filename`'s, for Model Check's sync. */
export async function applyRecipeToCanvas(owner, recipe, filename = null) {
    try {
        if (recipe?.workflow_scope === 'partial') {
            appendRecipeToCanvas(recipe);
        } else {
            if (!recipe?.workflow || typeof app.loadGraphData !== 'function') throw new Error('recipe_open_unavailable');
            await app.loadGraphData(markedWithCard(recipe.workflow, filename));
            markCanvas(filename);
            app.canvas?.setDirty?.(true, true);
        }
        closeRecipeWorkspace(owner);
        return true;
    } catch (error) {
        const partial = recipe?.workflow_scope === 'partial';
        console.error(`Could not ${partial ? 'append' : 'open'} Workflow Recipe:`, error);
        await anomalousAlert(partial && error.code === 'recipe_append_missing_node'
            ? `${t('recipeAppendError')}\n${error.message}`
            : t(partial ? 'recipeAppendError' : 'recipeOpenError'));
        return false;
    }
}

/** Opens a recipe model's detail; Back there returns to this recipe where it was. */
function openRecipeModel(owner, reference, finish) {
    const payload = owner.recipeDetailPayload;
    const view = owner.recipeDetailView;
    owner.recipeReturnState = {
        activeTab: owner.recipeDetailActiveTab || 'set',
        filename: owner.recipeDetailSelectedSet || null,
        scrollTop: view?.querySelector('.anomalous-wfd-main')?.scrollTop || 0,
    };
    owner.recipeModelReturn = () => {
        owner.modal?.classList.add('visible');
        if (owner.nbPanel) owner.nbPanel.style.display = 'flex';
        if (owner.notebookBody) owner.notebookBody.style.display = 'none';
        if (owner.recipeContainer) owner.recipeContainer.style.display = 'flex';
        owner.notebookNotesTab?.classList.remove('active');
        owner.notebookRecipesTab?.classList.add('active');
        if (owner.detailPanel) {
            owner.detailPanel.style.display = 'none';
            owner.stopMediaInContainer?.(owner.detailPanel);
            owner.detailPanel.replaceChildren();
        }
        if (owner.recipeView) owner.recipeView.style.display = 'flex';
        if (payload) showRecipeDetail(owner, payload);
    };
    if (openLocalModel(owner, reference.localModel)) finish('model');
    else owner.recipeModelReturn = null;
}

/** The workflow's nodes with its subgraphs opened (as its flow reads them); its own nodes if it cannot be opened. */
function workflowNodes(recipe) {
    try {
        return flattenWorkflow(recipe.workflow)?.nodes || [];
    } catch (error) {
        console.warn('Could not open the subgraphs of the workflow:', error);
        return recipe?.workflow?.nodes || [];
    }
}

/** Reads card `filename` again and shows its details as `returnState` says (the tab, the preset, 阅读 or 参数, where it was scrolled). */
async function reopenDetail(owner, filename, returnState) {
    const query = encodeURIComponent(filename);
    const [full, history] = await Promise.all([`/anomalous/recipe_full?filename=${query}`, `/anomalous/recipe_history?filename=${query}`]
        .map(url => fetch(url, { cache: 'no-store' }).then(response => response.json())));
    if (full?.status !== 'success' || !full.data?.workflow) throw new Error('recipe missing workflow');
    const record = (owner.recipeRecords || []).find(item => item?.filename === filename);
    if (record?.data) Object.assign(record.data, { params: full.data.params, reading_view: full.data.reading_view });
    if (owner.recipeDetailFilename !== filename || !owner.recipeDetailView) return;
    owner.recipeReturnState = returnState;
    const earlier = owner.recipeDetailResolve; // whoever awaits the session drawn first hears how this one ends
    showRecipeDetail(owner, { recipe: full.data, filename, history: history?.versions || [] }).then(result => earlier?.(result));
}

function syncRecipeReferencesToCatalog(owner, filename, references) {
    if (!owner || !filename || !Array.isArray(references)) return;
    const record = (owner.recipeRecords || []).find((r) => r?.filename === filename);
    if (record?.data?.params) {
        record.data.params.model_references = references.map((r) => ({
            ...r,
            currentAvailability: r.currentAvailability || (r.localModel ? 'available' : undefined),
        }));
    }
}

/** Loads one JSON list into `state` ({ status, images, scanned }); null when the request failed. */
async function loadPictures(url, state) {
    const response = await fetch(url, { cache: 'no-store' });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || (payload.status && payload.status !== 'success')) throw new Error('recipe pictures request failed');
    state.images = Array.isArray(payload.images) ? payload.images : [];
    state.scanned = Number(payload.scanned) || 0;
    state.status = 'ready';
}

/** The bar over the details: Back, the name, the models' state, Open, ⋯ (edit, export). */
function detailBar(owner, recipe, references, finish) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-wfd-bar';
    const back = button(bar, t('recipeDetailBack'), 'anomalous-wfd-back');
    back.onclick = () => finish('back');
    const title = document.createElement('div');
    title.className = 'anomalous-wfd-title';
    renderInlineTitle(title, owner, recipe);
    if (recipe.workflow_scope === 'partial') appendText(title, 'span', t('recipeScopePill_partial'), 'anomalous-wfd-kind');
    const status = document.createElement('div');
    status.className = 'anomalous-wfd-bar-status';
    renderReadiness(status, recipe, references);
    const open = button(bar, `▶ ${recipeCanvasActionLabel(recipe)}`, 'anomalous-wfd-primary');
    open.onclick = async () => {
        open.disabled = true;
        if (await applyRecipeToCanvas(owner, recipe, owner.recipeDetailFilename)) finish('canvas');
        open.disabled = false;
    };
    const more = button(bar, '⋯', 'anomalous-wf-icon-btn');
    more.title = t('notebookMore');
    more.onclick = () => openPopupMenu(more, [
        { label: t('recipeEdit'), run: () => finish('edit') },
        { label: t('recipeExport'), run: () => exportRecipePackage({ filename: owner.recipeDetailFilename, data: recipe }) },
    ]);
    bar.insertBefore(title, open);
    bar.insertBefore(status, open);
    return { bar, status };
}

export function showRecipeDetail(owner, { recipe, filename, history = [] }) {
    const returnState = owner.recipeReturnState || null;
    owner.recipeReturnState = null;
    owner.recipeDetailPayload = { recipe, filename, history };
    owner.recipeDetailFilename = filename;
    owner.recipeListContainer.style.display = 'none';
    const topbars = owner.recipeView ? Array.from(owner.recipeView.querySelectorAll('.anomalous-wf-bar')) : [];
    topbars.forEach(bar => { bar.style.display = 'none'; });
    if (owner.recipeDetailView) owner.recipeDetailView.remove();

    const view = document.createElement('div');
    view.className = 'anomalous-recipe-detail-view';
    owner.recipeDetailView = view;
    const references = deriveRecipeModelReferences(recipe, workflowNodes(recipe));
    let resolveAction;
    let settled = false;
    const result = new Promise((resolve) => { resolveAction = resolve; });
    owner.recipeDetailResolve = resolveAction;
    const finish = (mode) => {
        if (settled) return;
        settled = true;
        view.remove();
        owner.recipeDetailView = null;
        syncRecipeReferencesToCatalog(owner, filename, references);
        if (mode !== 'model') {
            owner.recipeListContainer.style.display = '';
            topbars.forEach(bar => { bar.style.display = ''; });
            owner.renderRecipeList?.(owner.recipeRecords || []);
        }
        if (owner.recipeDetailFinish === finish) owner.recipeDetailFinish = null;
        if (mode !== 'model') delete owner.recipeDetailPayload;
        resolveAction({ mode });
    };
    owner.recipeDetailFinish = finish;

    const gallery = { status: 'idle', images: [], scanned: 0 };
    const parameterGallery = { status: 'idle', images: [], scanned: 0, requestId: 0 };
    // flowPick: the node picked in the flow (ui_recipe_flow.js), kept across presets until the details close
    // stale: presets still on a file this workflow was fixed away from (ui_preset_stale.js)
    const parameterState = { status: 'idle', notebooks: [], selectedFilename: null, editor: null, refresh: null, flowPick: null, stale: [] };
    // The view: { kind: 'set' | 'gallery' | 'versions', filename } (a set's file, null for the workflow's own).
    const legacyTabs = { overview: 'set', parameters: 'set' };
    const viewState = {
        kind: legacyTabs[returnState?.activeTab] || returnState?.activeTab || 'set',
        filename: returnState?.filename || null,
        firstSet: Boolean(returnState?.firstSet),
    };

    const { bar, status } = detailBar(owner, recipe, references, finish);
    const body = document.createElement('div');
    body.className = 'anomalous-wfd-body';
    const main = document.createElement('div');
    main.className = 'anomalous-wfd-main';
    body.append(main);

    const openModel = (reference) => openRecipeModel(owner, reference, finish);
    // a missing model: what was saved, a file here in its place; a fix saved draws the details again where they were
    const fixModel = (reference) => openModelFix({
        filename, reference,
        onFixed: (fixed) => {
            showWorkbenchToast(translate(fixed?.presets ? 'mfixDonePresets' : 'mfixDone', { count: fixed?.presets || 0 }));
            reopenDetail(owner, filename, {
                activeTab: viewState.kind, filename: viewState.filename, readingMode: ctx.reading.mode,
                scrollTop: main.scrollTop,
            }).catch(error => console.error('Could not reload the workflow after a model fix:', error));
        },
    });
    // a version restored (its presets with it), or repeated versions merged: the details again from the saved card, on its versions
    const onRestored = (restored) => {
        const said = restored?.tidied !== undefined ? 'versionTidied' : restored?.presets ? 'versionRestoredPresets' : 'versionRestored';
        showWorkbenchToast(translate(said, { count: restored?.tidied ?? restored?.presets ?? 0 }));
        reopenDetail(owner, filename, { activeTab: 'versions', filename: null, readingMode: 'params' })
            .catch(error => console.error('Could not reload the workflow after a restore:', error));
    };
    const ctx = {
        owner, recipe, parameterState, parameterGallery, gallery, history, references, openModel, fixModel,
        get view() { return viewState; },
        get notebook() { return parameterState.notebooks.find(item => item.filename === viewState.filename) || null; },
        select: (kind, file = viewState.filename) => select(kind, file),
        rerender: () => render(),
        reading: { ...createReading(recipe), ...(returnState?.readingMode ? { mode: returnState.readingMode } : {}) },
    };
    const render = () => {
        if (owner.recipeDetailView !== view) return;
        owner.recipeDetailActiveTab = viewState.kind;
        owner.recipeDetailSelectedSet = viewState.filename;
        main.replaceChildren();
        const panel = document.createElement('div');
        panel.className = 'anomalous-wfd-panel';
        try {
            renderReadingSwitch(main, ctx);
            if (ctx.reading.mode === 'read') {
                renderReading(main, ctx);
                return;
            }
            const flow = renderFlow(ctx, viewState.kind === 'set' && !parameterState.editor ? ctx.notebook : null);
            if (flow) main.appendChild(flow);
            renderPresetTabs(appendText(main, 'div', '', 'anomalous-wfd-tabrow'), ctx);
            if (viewState.kind === 'set') renderStaleBar(main, ctx);
            main.appendChild(panel);
            if (viewState.kind === 'gallery') renderRecipeGallery(panel, owner, recipe, gallery, refreshGallery);
            else if (viewState.kind === 'versions') renderVersions(panel, owner, recipe, history, onRestored);
            else renderSetView(panel, ctx);
        } catch (error) {
            console.error('Could not draw the workflow details:', error);
            appendText(main, 'p', `${t('recipeLoadError')} ${error?.message || ''}`, 'anomalous-recipe-dialog-error');
        }
    };
    const refreshGallery = async (force = false) => {
        if (gallery.status === 'loading' || (!force && gallery.status === 'ready')) return;
        gallery.status = 'loading';
        render();
        try {
            await loadPictures(`/anomalous/recipe_gallery?filename=${encodeURIComponent(filename)}`, gallery);
        } catch (error) {
            console.error('Could not load recipe gallery:', error);
            gallery.status = 'error';
        }
        render();
    };
    const refreshParameterGallery = async () => {
        const requestId = ++parameterGallery.requestId;
        const selected = viewState.filename;
        parameterGallery.status = 'loading';
        const url = selected
            ? `/anomalous/parameter_gallery?filename=${encodeURIComponent(selected)}`
            : `/anomalous/recipe_parameter_gallery?filename=${encodeURIComponent(filename)}`;
        try {
            const state = { status: 'idle' };
            await loadPictures(url, state);
            if (requestId !== parameterGallery.requestId) return;
            Object.assign(parameterGallery, { images: state.images, scanned: state.scanned, status: 'ready' });
        } catch (error) {
            if (requestId !== parameterGallery.requestId) return;
            console.error('Could not load the parameter set pictures:', error);
            parameterGallery.status = 'error';
        }
        if (viewState.kind === 'set') render();
    };
    parameterState.refresh = async () => {
        parameterState.status = 'loading';
        render();
        try {
            const response = await fetch(`/anomalous/parameters?recipe_filename=${encodeURIComponent(filename)}`, { cache: 'no-store' });
            if (!response.ok) throw new Error('recipe parameter notebook request failed');
            const payload = await response.json();
            parameterState.notebooks = Array.isArray(payload.notebooks) ? payload.notebooks : [];
            parameterState.status = 'ready';
        } catch (error) {
            console.error('Could not load recipe parameter notebooks:', error);
            parameterState.status = 'error';
        }
        const listed = listedSets(recipe, parameterState.notebooks);
        if (viewState.firstSet && listed.length) viewState.filename = listed[0].filename;
        viewState.firstSet = false;
        if (!parameterState.notebooks.some(item => item.filename === viewState.filename)) viewState.filename = null;
        render();
        void refreshParameterGallery();
    };
    const select = (kind, file) => {
        const setChanged = kind === 'set' && file !== viewState.filename;
        viewState.kind = kind;
        if (kind === 'set') viewState.filename = file || null;
        if (setChanged) {
            parameterGallery.status = 'idle';
            void refreshParameterGallery();
        }
        if (kind === 'gallery') void refreshGallery();
        render();
        // scrolled past the new panel's top: back to it, under the tabs that stay in view; else the flow stays where it was
        const panel = main.querySelector('.anomalous-wfd-panel');
        const tabs = main.querySelector('.anomalous-wfd-tabrow');
        if (panel && tabs) main.scrollTop = Math.min(main.scrollTop, panel.offsetTop - tabs.offsetHeight);
    };

    view.append(bar, body);
    owner.recipeView.appendChild(view);
    render();
    void parameterState.refresh();
    void checkStalePresets(filename, parameterState, render);
    void refreshGallery();
    void loadCurrentPreviews(owner, references)
        .then(() => findCandidates(references))
        .catch((error) => console.warn('Could not load recipe model previews:', error))
        .finally(() => {
            syncRecipeReferencesToCatalog(owner, filename, references);
            if (owner.recipeDetailView !== view) return;
            status.replaceChildren();
            renderReadiness(status, recipe, references);
            if (ctx.reading.mode === 'read' ? !ctx.reading.edit : viewState.kind === 'set' && !viewState.filename) render();
        });
    if (returnState?.scrollTop) requestAnimationFrame(() => { main.scrollTop = returnState.scrollTop; });
    return result;
}
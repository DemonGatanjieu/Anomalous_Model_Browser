/**
 * A workflow's details: the bar (Back, its name edited in place, the models' state, Open and ⋯),
 * then a row of pages (ui_reading_view.js renderDetailTabs): 阅读, its reading view; 参数, its values
 * (ui_recipe_set_view.js); all its pictures; its versions (ui_recipe_versions.js), all but the pictures
 * beside those of the values shown (ui_recipe_side.js). A value or a model changed there waits in the bar at the bottom
 * (ui_page_save_back.js) until it is saved. Open puts the preset shown on the canvas with the
 * workflow, or the version shown as it was. Opening on the
 * canvas, editing and model detail end the session. One list of the
 * workflow's models (recipe_identity.js, subgraphs opened) serves the bar, the reading view and the values;
 * a missing one with a file here found in its place (workflow_model_fix.js) or not opens ui_model_fix_panel.js,
 * and a fix saved there draws the details again from the saved card, where they were.
 * ComfyUI's own workflows show here as well, read straight from their file (comfy_card.js): without versions, opened as
 * that very file, and a card only once something is saved with it (cardFile).
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { deriveRecipeModelReferences } from './recipe_identity.js';
import { flattenWorkflow } from './workflow_graph.js';
import { findCandidates } from './workflow_model_fix.js';
import { openModelFix, useFoundModel } from './ui_model_fix_panel.js';
import { cardSaved, markedWithCard } from './canvas_source.js';
import { canvasHolds, readPresets } from './save_back.js';
import { appendRecipeToCanvas, applyRecipeParametersToCanvas } from './recipe_actions.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { renderVersions, shownVersion } from './ui_recipe_versions.js';
import { signatureOf } from './ui_preset_cards.js';
import { modelIndex } from './model_names.js';
import { comfyPath, pageToCard } from './comfy_card.js';
import { ownPictures } from './ui_recipe_cover.js';
import { editCard } from './ui_recipe_edit.js';
import { renderRecipeGallery } from './ui_recipe_gallery.js';
import { isAppended, recipeCanvasActionLabel, renderInlineTitle, renderReadiness } from './ui_recipe_info.js';
import { listedSets } from './ui_recipe_sets.js';
import { renderSetView } from './ui_recipe_set_view.js';
import { renderFrame } from './ui_recipe_side.js';
import { offerToComfy, openFromComfy } from './ui_comfy_workflows.js';
import { exportRecipePackage } from './ui_recipe_package.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { loadCurrentPreviews, openLocalModel } from './ui_recipe_models.js';
import { anomalousAlert } from './ui_dialog.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { createReading, renderDetailTabs, renderReading } from './ui_reading_view.js';
import { checkStalePresets } from './ui_preset_stale.js';
import { pageValues, putEdits } from './page_edits.js';
import { createPageBar } from './ui_page_save_back.js';
import { renderCompare } from './ui_workflow_compare.js';


/** Hides the browser over the canvas; the Workflows page stays, so opening it again shows the list. */
function closeRecipeWorkspace(owner) {
    owner?.close?.();
}

/** Opens (or appends, isAppended) `recipe` on the canvas; an opened one is marked as card `filename`'s, for Model Check's sync. */
export async function applyRecipeToCanvas(owner, recipe, filename = null) {
    const partial = isAppended(recipe);
    try {
        if (partial) {
            appendRecipeToCanvas(recipe);
        } else {
            if (!recipe?.workflow || typeof app.loadGraphData !== 'function') throw new Error('recipe_open_unavailable');
            await app.loadGraphData(markedWithCard(recipe.workflow, filename));
            canvasHolds(app.rootGraph || app.graph, filename);
            app.canvas?.setDirty?.(true, true);
        }
        closeRecipeWorkspace(owner);
        return true;
    } catch (error) {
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
    cardSaved();
    void owner.refreshRecipes?.(); // the list says a card's values too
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

/** Fills preset `notebook`'s values into the workflow of card `filename` just opened, then what was changed on the page and is not saved, which the canvas shows as changed too; says so when that fails (it is open with its own). */
async function fillPreset(notebook, filename) {
    const saved = notebook.draft ? notebook.saved : notebook;
    try {
        if (saved) {
            applyRecipeParametersToCanvas(saved.data);
            canvasHolds(app.rootGraph || app.graph, filename, saved.filename);
        }
        if (notebook.draft) applyRecipeParametersToCanvas(notebook.data);
    } catch (error) {
        console.error('Could not fill the preset into the opened workflow:', error);
        await anomalousAlert(t('workflowOpenPresetError', { name: notebook.name || t('recipeParameterUntitled') }));
    }
}

/** Whose workflow the bar's page is, when it is a part of one, ComfyUI's, or a card just made of ComfyUI's. */
function paintKind(kind, recipe, page) {
    const [words, hint] = page.loose ? ['comfyPageKind', 'comfyPageKindHint'] : page.kept ? ['comfyFlowKept', 'comfyCardKept'] : recipe.workflow_scope === 'partial' ? ['recipeScopePill_partial', ''] : ['', ''];
    kind.hidden = !words;
    kind.classList.toggle('is-place', page.loose || page.kept);
    kind.textContent = words && t(words);
    kind.title = hint && t(hint);
}

/** The bar over the details: Back, the name, the models' state, Open (with the preset `shownPreset()`), ⋯ (name and cover, a copy to ComfyUI, export). */
/** `shown()`: { preset } or { version }, what the page shows ({ name, data }) instead of the workflow's own values, if anything. `page`: whose it is ({ filename, loose, kept, cardFile }). */
function detailBar(owner, recipe, references, finish, shown, page) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-wfd-bar';
    const back = button(bar, t('recipeDetailBack'), 'anomalous-wfd-back');
    back.onclick = () => finish('back');
    const title = document.createElement('div');
    title.className = 'anomalous-wfd-title';
    renderInlineTitle(title, owner, recipe);
    const kind = appendText(bar, 'span', '', 'anomalous-wfd-kind');
    const status = document.createElement('div');
    status.className = 'anomalous-wfd-bar-status';
    renderReadiness(status, recipe, references);
    const open = button(bar, '', 'anomalous-wfd-primary');
    const nameOpen = () => {
        const { preset, version } = shown();
        const one = preset || version;
        const name = one?.name || t('recipeParameterUntitled');
        if (one?.draft && !one.saved) return void (open.textContent = `▶ ${recipeCanvasActionLabel(recipe)}`);
        const whole = !isAppended(recipe);
        open.textContent = `▶ ${version && whole ? t('versionOpen') : one && whole ? t('workflowOpenPreset', { name }) : recipeCanvasActionLabel(recipe) + (one ? ` · ${name}` : '')}`;
    };
    open.onclick = async () => {
        const { preset, version } = shown();
        open.disabled = true;
        const opened = page.loose ? openFromComfy(owner, comfyPath(page.filename)) : applyRecipeToCanvas(owner, version ? { ...recipe, workflow: version.data.workflow } : recipe, page.filename);
        if (await opened) {
            if (preset) await fillPreset(preset, page.filename);
            finish('canvas');
        }
        open.disabled = false;
    };
    const more = button(bar, '⋯', 'anomalous-wf-icon-btn');
    more.title = t('notebookMore');
    const keep = () => page.cardFile().catch((error) => {
        console.error('Could not keep ComfyUI\'s workflow as a card:', error);
        return anomalousAlert(t('recipeSaveError'));
    });
    const edit = { label: t('recipeEdit'), title: t('recipeEditTip'), run: async () => {
        const saved = await editCard(owner, { recipe, filename: page.loose ? null : page.filename, card: page.cardFile, fresh: page.loose,
            own: ownPictures(page.loose ? { fingerprint: recipe.node_signature } : { filename: page.filename }) });
        if (!saved) return;
        renderInlineTitle(title, owner, recipe);
        page.redraw();
    } };
    more.onclick = () => openPopupMenu(more, [edit, ...(page.loose ? [{ label: t('comfyFlowKeep'), title: t('comfyFlowKeepTip'), run: () => void keep() }] : [
        ...(isAppended(recipe) ? [] : [{ label: t('comfyCopy'), title: t('comfyCopyTip'), run: () => void offerToComfy(owner, recipe.name, recipe.workflow) }]),
        { label: t('recipeExport'), title: t('recipeExportTip'), run: () => exportRecipePackage({ filename: page.filename, data: recipe }) },
    ])]);
    bar.insertBefore(title, open);
    bar.insertBefore(kind, open);
    bar.insertBefore(status, open);
    return { bar, status, nameOpen, nameKind: () => paintKind(kind, recipe, page) };
}

/** The details of `recipe`, card `filename`'s or ComfyUI's own (comfy_card.js readComfyPage); how they end: { mode, filename }. */
export function showRecipeDetail(owner, { recipe, filename, history = [] }) {
    const returnState = owner.recipeReturnState || null;
    owner.recipeReturnState = null;
    const payload = owner.recipeDetailPayload = { recipe, filename, history };
    owner.recipeDetailFilename = comfyPath(filename) ? null : filename;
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
        saveBar.gone();
        owner.recipeDetailView = null;
        syncRecipeReferencesToCatalog(owner, filename, references);
        if (mode !== 'model') {
            owner.recipeListContainer.style.display = '';
            topbars.forEach(bar => { bar.style.display = ''; });
            owner.renderRecipeList?.(owner.recipeRecords || []);
        }
        if (owner.recipeDetailFinish === finish) owner.recipeDetailFinish = null;
        if (mode !== 'model') {
            delete owner.recipeDetailPayload;
            owner.recipeDetailKept = null;
        }
        resolveAction({ mode, filename });
    };
    owner.recipeDetailFinish = finish;

    const gallery = { status: 'idle', images: [], scanned: 0 };
    const parameterGallery = { status: 'idle', images: [], scanned: 0, requestId: 0 };
    // flowPick: the node picked in the flow (ui_recipe_flow.js), kept across presets until the details close
    // stale: presets still on a file this workflow was fixed away from (ui_preset_stale.js)
    const parameterState = { status: 'idle', notebooks: [], selectedFilename: null, refresh: null, flowPick: null, stale: [] };
    // The view: { kind: 'set' | 'gallery' | 'versions' | 'compare', filename, version } (a set's file, null for the workflow's own; a kept version's, null for now).
    const legacyTabs = { overview: 'set', parameters: 'set' };
    const viewState = {
        kind: legacyTabs[returnState?.activeTab] || returnState?.activeTab || 'set',
        filename: returnState?.filename || null,
        firstSet: Boolean(returnState?.firstSet),
        version: null,
    };

    let making = null; // the card being made of ComfyUI's workflow: two things saved at once want one
    const cardFile = owner.recipeDetailCard = async () => {
        if (!ctx.loose) return filename;
        making ||= pageToCard(filename, recipe, parameterGallery.images[0]).then((card) => {
            payload.filename = filename = card;
            if (owner.recipeDetailView === view) owner.recipeDetailFilename = owner.recipeDetailKept = card;
            showWorkbenchToast(t('comfyCardKept'));
            nameKind();
            void owner.refreshRecipes?.();
        }).finally(() => { making = null; });
        await making;
        return filename;
    };
    const page = { get filename() { return filename; }, get loose() { return ctx.loose; }, get kept() { return owner.recipeDetailKept === filename; }, cardFile, redraw: () => ctx.rerender() };
    // a partial workflow is appended as it was saved: a preset's values fill a whole one
    const { bar, status, nameOpen, nameKind } = detailBar(owner, recipe, references, finish, () => (viewState.kind === 'versions' ? { version: ctx.shown } : { preset: recipe.workflow_scope === 'partial' ? null : ctx?.notebook }), page);
    const body = document.createElement('div');
    body.className = 'anomalous-wfd-body';
    const main = document.createElement('div');
    main.className = 'anomalous-wfd-main';
    body.append(main);

    const openModel = (reference) => openRecipeModel(owner, reference, finish);
    // a missing model: what was saved, a file here in its place; a fix saved draws the details again where they were
    const fixModel = (reference, atOnce = false) => (atOnce ? useFoundModel : openModelFix)({
        card: cardFile, reference,
        onFixed: (fixed) => {
            showWorkbenchToast(t(fixed?.presets ? 'mfixDonePresets' : 'mfixDone', { count: fixed?.presets || 0 }));
            ctx.reopen().catch(error => console.error('Could not reload the workflow after a model fix:', error));
        },
    });
    // a version restored (its presets with it), or repeated versions merged: the details again from the saved card, on its versions
    const onRestored = (restored) => {
        const said = restored?.tidied !== undefined ? 'versionTidied' : restored?.presets ? 'versionRestoredPresets' : 'versionRestored';
        showWorkbenchToast(t(said, { count: restored?.tidied ?? restored?.presets ?? 0 }));
        reopenDetail(owner, filename, { activeTab: 'versions', filename: null, readingMode: 'params' })
            .catch(error => console.error('Could not reload the workflow after a restore:', error));
    };
    // a kept version's models, looked for here once it is chosen, so the bar and its card say what it would lack
    const versionModels = new WeakMap();
    const modelsOf = (data) => {
        if (!versionModels.has(data)) {
            const list = deriveRecipeModelReferences(data, workflowNodes(data));
            versionModels.set(data, list);
            loadCurrentPreviews(owner, list).then(() => render(), error => console.warn('Could not look for the models of a version:', error));
        }
        return versionModels.get(data);
    };
    // allPictures: every picture of the values shown in the side column, not its first row (ui_recipe_side.js)
    const ctx = {
        allPictures: false, typing: false, redrawWaits: false,
        owner, recipe, parameterState, parameterGallery, gallery, history, references, openModel, fixModel, modelsOf, cardFile,
        get filename() { return filename; },
        // ComfyUI's own workflow, not a card (yet)
        get loose() { return Boolean(comfyPath(filename)); },
        get view() { return viewState; },
        // the preset chosen, or null for the workflow's own values; either with what was changed on the page over it
        get notebook() { return pageValues(ctx, parameterState.notebooks.find(item => item.filename === viewState.filename) || null); },
        edit: edits => putEdits(filename, viewState.filename, edits),
        // a value was changed: the page and its bar again, the box one stands on found again
        edited: () => {
            const at = document.activeElement?.dataset?.ambEdit;
            const top = main.scrollTop;
            render();
            main.scrollTop = top;
            if (at) main.querySelector(`[data-amb-edit="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
        },
        reopen: (kind = viewState.kind) => reopenDetail(owner, filename, { activeTab: kind, filename: viewState.filename, readingMode: ctx.reading.mode, scrollTop: main.scrollTop }),
        showVersions: () => reopenDetail(owner, filename, { activeTab: 'versions', readingMode: 'params' }),
        // the preset or the version the page shows, { name, data }; null for the workflow's own values
        get shown() { return viewState.kind === 'versions' ? shownVersion(ctx) : ctx.notebook; },
        onRestored,
        showVersion: (version) => {
            if (viewState.version === version) return;
            viewState.version = version;
            ctx.allPictures = false;
            const at = main.scrollTop;
            void refreshParameterGallery();
            render();
            main.scrollTop = at;
        },
        select: (kind, file = viewState.filename) => select(kind, file),
        rerender: () => render(),
        reading: { ...createReading(recipe), ...(returnState?.readingMode ? { mode: returnState.readingMode } : {}) },
    };
    ctx.indexRead = modelIndex().then((index) => { ctx.modelIndex = index; }, error => console.warn('Could not read the model index:', error));
    const saveBar = createPageBar(ctx);
    const render = () => {
        if (owner.recipeDetailView !== view) return;
        ctx.redrawWaits = ctx.typing;
        if (ctx.typing) return; // the box one types in would be gone
        saveBar.draw();
        owner.recipeDetailActiveTab = viewState.kind;
        owner.recipeDetailSelectedSet = viewState.filename;
        main.replaceChildren();
        nameOpen();
        const version = viewState.kind === 'versions' ? ctx.shown?.data : null;
        status.replaceChildren();
        renderReadiness(status, version || recipe, version ? modelsOf(version) : references, { version: Boolean(version), show: version ? null : showMissing });
        try {
            renderDetailTabs(main, ctx);
            if (ctx.reading.mode === 'read') renderReading(main, ctx);
            else if (viewState.kind === 'set') renderSetView(renderFrame(main, ctx, recipe.reading_view), ctx);
            else if (viewState.kind === 'compare') renderCompare(appendText(main, 'div', '', 'anomalous-wfd-panel is-page'), ctx);
            else if (viewState.kind === 'versions') renderVersions(renderFrame(main, ctx, null), ctx);
            else renderRecipeGallery(appendText(main, 'div', '', 'anomalous-wfd-panel is-page'), owner, recipe, gallery, refreshGallery);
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
            await loadPictures(`/anomalous/recipe_gallery?${ctx.loose ? `fingerprint=${recipe.node_signature}` : `filename=${encodeURIComponent(filename)}`}`, gallery);
        } catch (error) {
            console.error('Could not load recipe gallery:', error);
            gallery.status = 'error';
        }
        render();
    };
    // whose pictures the side column shows: a version's, a preset's, or the workflow's own
    const galleryOf = () => (viewState.kind === 'versions' ? viewState.version : viewState.filename) || 'own';
    const refreshParameterGallery = async () => {
        const requestId = ++parameterGallery.requestId;
        const versioned = viewState.kind === 'versions' && ctx.shown;
        const preset = viewState.kind !== 'versions' && viewState.filename;
        Object.assign(parameterGallery, { status: 'loading', images: [], of: galleryOf() });
        const url = versioned || ctx.loose ? `/anomalous/parameter_gallery?fingerprint=${signatureOf(versioned ? ctx.shown.data : recipe)}`
            : preset ? `/anomalous/parameter_gallery?filename=${encodeURIComponent(preset)}`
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
        if (viewState.kind !== 'gallery') render();
    };
    parameterState.refresh = async () => {
        parameterState.status = 'loading';
        render();
        try {
            parameterState.notebooks = ctx.loose ? [] : await readPresets(filename);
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
        const now = `${ctx.reading.mode} ${kind}`;
        viewState.kind = kind;
        if (kind === 'set') viewState.filename = file || null;
        if (kind !== 'gallery' && parameterGallery.of !== galleryOf()) {
            ctx.allPictures = false;
            void refreshParameterGallery();
        }
        if (kind === 'gallery') void refreshGallery();
        const at = main.scrollTop;
        render();
        main.scrollTop = now === shownPage ? at : 0; // another page starts at its top; another preset stays where one reads
        shownPage = now;
    };
    let shownPage = `${ctx.reading.mode} ${viewState.kind}`;
    /** To a missing model: on this page when it shows one, else in the list under the workflow's own values. */
    const showMissing = () => {
        const marked = () => main.querySelector('.anomalous-rv-model.is-fixable, .anomalous-recipe-model-reference.is-fixable');
        if (!marked()) {
            if (ctx.reading.edit) return; // what is being written stays
            ctx.reading.mode = 'params';
            select('set', null);
        }
        const model = marked();
        if (!model) return;
        const fold = model.closest('details');
        if (fold) fold.open = true;
        model.scrollIntoView({ block: 'center' });
        model.classList.remove('is-pointed');
        void model.offsetWidth; // once more from the start
        model.classList.add('is-pointed');
    };

    view.append(bar, body, saveBar.bar);
    nameKind();
    owner.recipeView.appendChild(view);
    render();
    void parameterState.refresh();
    if (!ctx.loose) void checkStalePresets(filename, parameterState, render);
    void refreshGallery();
    void loadCurrentPreviews(owner, references)
        .then(() => Promise.all([findCandidates(references), ctx.indexRead]))
        .catch((error) => console.warn('Could not load recipe model previews:', error))
        .finally(() => {
            syncRecipeReferencesToCatalog(owner, filename, references);
            if (owner.recipeDetailView !== view) return;
            if (ctx.reading.mode === 'read' ? !ctx.reading.edit : viewState.kind === 'set' && !viewState.filename) return render();
            if (viewState.kind === 'versions' && ctx.shown) return;
            status.replaceChildren();
            renderReadiness(status, recipe, references, { show: showMissing });
        });
    if (returnState?.scrollTop) requestAnimationFrame(() => { main.scrollTop = returnState.scrollTop; });
    return result;
}
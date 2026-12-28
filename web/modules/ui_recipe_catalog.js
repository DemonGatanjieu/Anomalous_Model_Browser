/** The Workflows page (Workflow Recipe catalog): its bar (search, filter, view, Model Check), the list, loading. Cards: ui_recipe_cards.js; ComfyUI's own workflows among them: ui_comfy_cards.js. */

import { api } from '../../../scripts/api.js';
import { translate as t } from './locales.js';
import { appendText } from './ui_recipe_detail_dom.js';
import { exampleCard, presetCard } from './ui_recipe_examples.js';
import { comfyCard, comfyPlaces, comfyShown, fillCard, lookUpPictures, moreComfy, placeSwitch } from './ui_comfy_cards.js';
import { refreshComfyFlows } from './ui_comfy_workflows.js';
import { createRecipeCard } from './ui_recipe_cards.js';
import { canvasSource } from './canvas_source.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { moveWorkflowMaterials, workflowMaterialCount } from './recipe_save.js';
import { openShareDialog } from './ui_share.js';
import { fetchParameterSetSignatures, showParameterSetCount } from './ui_param_set_keys.js';
import { installSaves, refreshSaves, setSavesView } from './ui_saves_list.js';
import { attachRecipeDrop } from './ui_recipe_drop.js';

// Share and import: a tray with an arrow out and an arrow in.
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 11V3M5 6l3-3 3 3M16 3v8M13 8l3 3 3-3"/><path d="M4 14v6h16v-6"/></svg>';

// Model Check of the open canvas (ui_doctor.js): a stethoscope.
const CHECK_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h-1a1 1 0 0 0-1 1v4.2a4.8 4.8 0 0 0 9.6 0V4.5a1 1 0 0 0-1-1h-1"/><path d="M9.3 13.5v1.3a4.7 4.7 0 0 0 9.4 0v-2.3"/><circle cx="18.7" cy="10.2" r="2.2"/></svg>';

/**
 * A strip offering to move the whole workflows kept as materials (before stars made recipes)
 * to the recipes; it shows only while there are some.
 */
function buildMoveStrip(owner) {
    const strip = document.createElement('div');
    strip.className = 'anomalous-recipe-move-strip';
    strip.hidden = true;
    const copy = appendText(strip, 'span', '');
    const move = appendText(strip, 'button', t('recipeMoveKeptButton'), 'anomalous-btn-primary');
    move.type = 'button';
    move.onclick = async () => {
        move.disabled = true;
        const moved = await moveWorkflowMaterials((done, total) => { move.textContent = `${done} / ${total}`; });
        copy.textContent = t('recipeMovedKept', { count: moved });
        move.remove();
        await owner.refreshRecipes();
    };
    workflowMaterialCount().then((count) => {
        copy.textContent = t('recipeMoveKept', { count });
        strip.hidden = !count;
    }).catch(() => {});
    return strip;
}

/** The page's tags, for the filter menu. */
function recipeTags(owner) {
    return [...new Set((owner.recipeRecords || []).flatMap(item => item?.data?.tags || []))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
}

/** The filter button says how many filters are on. */
export function updateRecipeFilterControls(owner) {
    const button = owner.recipeFilterButton;
    if (!button) return;
    const active = (owner.recipeScopeFilter && owner.recipeScopeFilter !== 'all' ? 1 : 0) + (owner.recipeSelectedTags?.size || 0);
    button.textContent = active ? t('workflowsFilterOn', { count: active }) : t('workflowsFilter');
    button.classList.toggle('is-active', Boolean(active));
}

/** The filter menu: what kind of workflow, then one tag. */
function openFilterMenu(owner, anchor) {
    const rerender = () => owner.renderRecipeList(owner.recipeRecords || []);
    const scope = owner.recipeScopeFilter || 'all';
    const tag = [...(owner.recipeSelectedTags || [])][0] || '';
    const items = [{ heading: t('workflowsFilterKind') }];
    for (const id of ['all', 'complete', 'partial']) {
        items.push({ label: t(`recipeScopePill_${id}`), checked: scope === id, run: () => { owner.recipeScopeFilter = id; rerender(); } });
    }
    const tags = recipeTags(owner);
    if (tags.length) {
        items.push({ heading: t('workflowsFilterTag') });
        items.push({ label: t('materialAllTags'), checked: !tag, run: () => { owner.recipeSelectedTags = new Set(); rerender(); } });
        for (const name of tags) {
            items.push({ label: `#${name}`, checked: tag === name, run: () => { owner.recipeSelectedTags = new Set([name]); rerender(); } });
        }
    }
    openPopupMenu(anchor, items);
}

/** The one row over the list: search, whose workflows, filter, count, view, Model Check, share and import, save the canvas. */
function buildWorkflowBar(owner) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-wf-bar';

    const search = document.createElement('label');
    search.className = 'anomalous-wf-search';
    search.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/></svg>'; // static markup only
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.placeholder = t('recipeSearchPlaceholder');
    searchInput.value = owner.recipeSearchQuery || '';
    searchInput.oninput = () => {
        owner.recipeSearchQuery = searchInput.value;
        owner.renderRecipeList(owner.recipeRecords || []);
    };
    owner.recipeSearchInput = searchInput;
    search.append(searchInput);

    const filter = appendText(bar, 'button', '', 'anomalous-wf-filter');
    filter.type = 'button';
    filter.onclick = () => openFilterMenu(owner, filter);
    owner.recipeFilterButton = filter;
    bar.prepend(search, placeSwitch(owner));
    owner.recipeFilterSummary = appendText(bar, 'span', '0/0', 'anomalous-wf-count');

    owner.recipeViewMode = owner.recipeViewMode || 'grid';
    const view = appendText(bar, 'button', '', 'anomalous-wf-icon-btn');
    view.type = 'button';
    const showViewButton = () => {
        const list = owner.recipeViewMode === 'list';
        view.textContent = list ? '▦' : '☰';
        view.title = t(list ? 'recipeViewGrid' : 'recipeViewList');
        view.setAttribute('aria-label', view.title);
    };
    view.onclick = () => {
        owner.recipeViewMode = owner.recipeViewMode === 'list' ? 'grid' : 'list';
        owner.recipeListContainer?.classList.toggle('is-grid', owner.recipeViewMode === 'grid');
        owner.recipeListContainer?.classList.toggle('is-list', owner.recipeViewMode === 'list');
        showViewButton();
    };
    showViewButton();

    bar.append(installSaves(owner));

    const check = appendText(bar, 'button', '', 'anomalous-wf-filter anomalous-wf-share');
    check.type = 'button';
    check.innerHTML = CHECK_ICON; // static markup only
    const checkLabel = appendText(check, 'span', t('sidebarDoctor'));
    check.title = t('workflowsCheckTip');
    check.dataset.workflowsCheck = 'true';
    check.onclick = () => owner.openDoctorPage();

    // Share and import (ui_share.js): share codes, workflow files, images, backups. Said in words (only its
    // icon in a narrow window, the words then its name), not ⇅.
    const share = appendText(bar, 'button', '', 'anomalous-wf-filter anomalous-wf-share');
    share.type = 'button';
    share.innerHTML = SHARE_ICON; // static markup only
    const shareLabel = appendText(share, 'span', t('toolWorkflowTransferTitle'));
    share.setAttribute('aria-label', shareLabel.textContent);
    share.onclick = () => openShareDialog(owner);

    const save = appendText(bar, 'button', `+ ${t('recipeSaveCurrent')}`, 'anomalous-wf-save');
    save.type = 'button';
    save.dataset.recipeSaveCurrent = 'true';
    save.onclick = async () => { // a canvas that came from a saved workflow: that one again, or a new one
        if (!canvasSource().card || !(await import('./ui_canvas_save_back.js')).offerSave(save)) owner.handleSaveRecipe();
    };
    updateRecipeFilterControls(owner);
    owner.refreshRecipeBarLanguage = () => {
        searchInput.placeholder = t('recipeSearchPlaceholder');
        showViewButton();
        shareLabel.textContent = t('toolWorkflowTransferTitle');
        share.setAttribute('aria-label', shareLabel.textContent);
        save.textContent = `+ ${t('recipeSaveCurrent')}`;
        checkLabel.textContent = t('sidebarDoctor');
        check.title = t('workflowsCheckTip');
        updateRecipeFilterControls(owner);
        if (owner.nbPanel?.style.display === 'flex' && !owner.recipeDetailView) {
            void (owner.savesListOn ? refreshSaves(owner) : owner.refreshRecipes());
        }
    };
    return bar;
}
function normaliseSearchText(value) {
    const text = String(value || '').trim().toLocaleLowerCase();
    try { return text.normalize('NFKC'); } catch (error) { return text; }
}

export function recipeMatchesFilter(data, query, selectedTags, scope = 'all') {
    if (scope !== 'all' && (data?.workflow_scope || 'complete') !== scope) return false;
    const terms = normaliseSearchText(query).split(/\s+/).filter(Boolean);
    const haystack = normaliseSearchText([
        data?.name || '',
        data?.notes || '',
        ...(Array.isArray(data?.tags) ? data.tags : []),
    ].join(' '));
    if (terms.some((term) => !haystack.includes(term))) return false;
    const tags = new Set((Array.isArray(data?.tags) ? data.tags : []).map(normaliseSearchText));
    for (const tag of selectedTags || []) if (!tags.has(normaliseSearchText(tag))) return false;
    return true;
}

function renderRecipeEmptyGuide(owner) {
    const guide = appendText(owner.recipeListContainer, 'div', '', 'anomalous-recipe-empty-guide');
    appendText(guide, 'div', '⚡', 'anomalous-recipe-empty-icon');
    appendText(guide, 'h3', t('recipeEmptyGuideTitle'), 'anomalous-recipe-empty-title');
    appendText(guide, 'p', t('recipeEmptyGuideSubtitle'), 'anomalous-recipe-empty-subtitle');
    appendText(guide, 'p', t('recipeEmptyDropHint'), 'anomalous-recipe-empty-drop');

    const steps = appendText(guide, 'div', '', 'anomalous-recipe-empty-steps');

    const step1 = appendText(steps, 'div', '', 'anomalous-recipe-empty-step');
    appendText(step1, 'div', '💾', 'anomalous-recipe-step-icon');
    appendText(step1, 'strong', t('recipeEmptyStep1Title'));
    appendText(step1, 'p', t('recipeEmptyStep1Desc'));

    const step2 = appendText(steps, 'div', '', 'anomalous-recipe-empty-step');
    appendText(step2, 'div', '🎯', 'anomalous-recipe-step-icon');
    appendText(step2, 'strong', t('recipeEmptyStep2Title'));
    appendText(step2, 'p', t('recipeEmptyStep2Desc'));

    const step3 = appendText(steps, 'div', '', 'anomalous-recipe-empty-step');
    appendText(step3, 'div', '🩺', 'anomalous-recipe-step-icon');
    appendText(step3, 'strong', t('recipeEmptyStep3Title'));
    appendText(step3, 'p', t('recipeEmptyStep3Desc'));

    const actionBtn = appendText(guide, 'button', '', 'anomalous-recipe-empty-action-btn');
    actionBtn.type = 'button';
    actionBtn.innerHTML = `<svg style="width:14px;height:14px;margin-right:6px;vertical-align:-2px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>${t('recipeEmptySaveCurrentBtn')}</span>`;
    actionBtn.onclick = () => owner.handleSaveRecipe?.();
}

export function renderRecipeList(recipes, services) {
    const filtering = this.recipeSearchQuery || this.recipeSelectedTags?.size || (this.recipeScopeFilter && this.recipeScopeFilter !== 'all');
    this.recipeListContainer.replaceChildren();
    updateRecipeFilterControls(this);
    const records = Array.isArray(recipes) ? recipes : [];
    const selectedTags = this.recipeSelectedTags || new Set();
    const scopeFilter = this.recipeScopeFilter || 'all';

    const filtered = records.filter((recipe) => {
        const data = recipe?.data || {};
        return recipeMatchesFilter(
            data,
            this.recipeSearchQuery || '',
            selectedTags,
            scopeFilter,
        );
    });

    const { place, cards, flows, twins } = comfyPlaces(this, filtered);
    this.recipeFilterSummary.textContent = `${filtered.length}/${records.length}`;
    this.recipeFilterSummary.hidden = !this.recipePlaces.hidden; // the switch counts them
    const list = this.recipeListContainer;
    if (!filtering && place !== 'comfy') {
        if (!cards.length && !flows.length) renderRecipeEmptyGuide(this);
        list.append(exampleCard(this));
        if (cards.length) list.append(presetCard(this));
    } else if (!cards.length && !flows.length) appendText(list, 'p', t('recipeNoMatches'), 'anomalous-recipe-empty');
    const setSignatures = cards.length ? fetchParameterSetSignatures() : null;
    const amb = (recipe) => {
        const card = createRecipeCard(this, recipe, services);
        fillCard(this, card, recipe, twins.get(recipe));
        showParameterSetCount(this, card, recipe, setSignatures);
        return card;
    };
    const shown = flows.slice(0, comfyShown(this));
    const items = [ // newest first, whoever keeps them
        ...cards.map(recipe => ({ at: Number(recipe.data?.timestamp) || 0, name: recipe.data?.name, draw: () => amb(recipe) })),
        ...shown.map(flow => ({ at: flow.row.modified * 1000, name: flow.row.name, draw: () => comfyCard(this, flow, services) })),
    ].sort((a, b) => b.at - a.at);
    for (const { name, draw } of items) {
        try {
            list.append(draw());
        } catch (cardError) {
            console.error('Could not render a workflow card:', name, cardError);
            const notice = appendText(list, 'p', `${name || t('recipeUntitled')} — ${t('recipeLoadError')}`, 'anomalous-recipe-empty');
            notice.setAttribute('role', 'alert');
        }
    }
    const more = moreComfy(this, flows);
    if (more) list.append(more);
    void lookUpPictures(this);
}

export async function showRecipes({ saves = false } = {}) {
    if (this.notebookContainer) this.notebookContainer.style.display = 'none';
    if (this.nbPanel) this.nbPanel.style.display = 'flex';

    if (!this.recipeContainer) {
        this.recipeContainer = document.createElement('div');
        this.recipeContainer.className = 'anomalous-nb-container anomalous-recipe-container';
        this.nbPanel.appendChild(this.recipeContainer);
    }
    this.recipeContainer.style.display = 'flex';
    if (!saves && typeof this.recipeModelReturn === 'function') {
        const returnToRecipe = this.recipeModelReturn;
        this.recipeModelReturn = null;
        returnToRecipe();
        return;
    }
    this.recipeModelReturn = null;
    this.recipeDetailFinish?.('closed');
    if (this.notebookBody) this.notebookBody.style.display = 'none';

    if (this.recipeDetailView) {
        this.recipeDetailView.remove();
        this.recipeDetailView = null;
        if (this.recipeListContainer) this.recipeListContainer.style.display = '';
        const bar = this.recipeView?.querySelector('.anomalous-wf-bar');
        if (bar) bar.style.display = '';
    }
    if (this.recipeView) {
        this.recipeView.style.display = 'flex';
        if (!this.recipeDetailView) {
            if (this.recipeListContainer) this.recipeListContainer.style.display = '';
            const bar = this.recipeView?.querySelector('.anomalous-wf-bar');
            if (bar) bar.style.display = '';
            this.recipeReturnState = null;
            delete this.recipeDetailPayload;
        }
    }
    if (this.recipesInitialized) {
        setSavesView(this, Boolean(saves));
        await (saves ? refreshSaves(this) : this.refreshRecipes());
        return;
    }
    this.recipesInitialized = true;
    this.recipeSelectedTags = this.recipeSelectedTags || new Set();
    this.recipeSearchQuery = this.recipeSearchQuery || '';
    this.recipeScopeFilter = this.recipeScopeFilter || 'all';
    this.recipeViewMode = this.recipeViewMode || 'grid';
    this.recipeView = document.createElement('div');
    this.recipeView.className = 'anomalous-recipe-body';
    this.recipeView.appendChild(buildWorkflowBar(this));
    this.recipeView.appendChild(buildMoveStrip(this));

    this.recipeListContainer = document.createElement('div');
    this.recipeListContainer.className = `anomalous-wf-list ${this.recipeViewMode === 'list' ? 'is-list' : 'is-grid'}`;
    this.recipeView.appendChild(this.recipeListContainer);
    attachRecipeDrop(this, this.recipeView);
    setSavesView(this, Boolean(saves));
    this.recipeContainer.appendChild(this.recipeView);
    await (saves ? refreshSaves(this) : this.refreshRecipes());
}

export async function resolveCatalogRecipeReadiness(owner, recipes) {
    if (!owner || !Array.isArray(recipes) || !recipes.length) return;
    const refMap = new Map();
    for (const item of recipes) {
        const refs = item?.data?.params?.model_references;
        if (!Array.isArray(refs)) continue;
        for (const ref of refs) {
            if (ref?.currentAvailability) continue;
            const val = ref?.saved_value;
            if (typeof val === 'string' && val.trim()) {
                const key = `${ref.node_id}:${ref.widget_index}:${val}`;
                if (!refMap.has(key)) {
                    refMap.set(key, {
                        node_id: ref.node_id,
                        widget_index: ref.widget_index,
                        saved_value: val,
                        category: ref.category,
                    });
                }
            }
        }
    }
    if (!refMap.size) return;
    try {
        const references = [...refMap.values()].slice(0, 128);
        const response = await fetch('/anomalous/refresh_recipe_identity', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ references }),
        });
        if (!response.ok) return;
        const payload = await response.json();
        if (payload.status !== 'success' || !Array.isArray(payload.results)) return;
        const resultMap = new Map(payload.results.map((r) => [
            `${r.node_id}:${r.widget_index}:${r.saved_value}`,
            r.availability,
        ]));
        let updated = false;
        for (const item of recipes) {
            const refs = item?.data?.params?.model_references;
            if (!Array.isArray(refs)) continue;
            for (const ref of refs) {
                const key = `${ref.node_id}:${ref.widget_index}:${ref.saved_value}`;
                const avail = resultMap.get(key);
                if (avail && ref.currentAvailability !== avail) {
                    ref.currentAvailability = avail;
                    updated = true;
                }
            }
        }
        if (updated && owner.recipeListContainer && !owner.recipeDetailView) {
            owner.renderRecipeList(owner.recipeRecords || []);
        }
    } catch (err) {
        console.warn('Could not pre-resolve recipe readiness:', err);
    }
}

export async function refreshRecipes() {
    if (!this.recipeListContainer) return;
    const asked = this.recipesAsked = (this.recipesAsked || 0) + 1;
    this.comfyPictures?.asked.clear(); // others may have been made since
    void refreshComfyFlows(this, () => !this.recipeDetailView && this.recipeRecords && this.renderRecipeList(this.recipeRecords));
    try {
        const response = await fetch('/anomalous/recipes', { headers: { 'Comfy-User': api.user || '' } }); // whose ComfyUI workflows they are told from
        if (!response.ok) throw new Error('recipe list request failed');
        const payload = await response.json();
        if (asked !== this.recipesAsked) return; // asked again since: that answer is the newer one
        this.recipeRecords = payload.recipes || [];
        updateRecipeFilterControls(this);
    } catch (error) {
        console.error('Could not load Workflow Recipes from server:', error);
        this.recipeListContainer.replaceChildren();
        appendText(this.recipeListContainer, 'p', t('recipeLoadError'), 'anomalous-recipe-empty');
        return;
    }
    this.renderRecipeList(this.recipeRecords);
    void resolveCatalogRecipeReadiness(this, this.recipeRecords);
    if (this.savesListOn) void refreshSaves(this);
}

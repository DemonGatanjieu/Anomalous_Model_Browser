/**
 * ui_grid.js
 * Extracted Grid methods.
 */

import { cancelCoverRelease, coverVariant, isVideoCover, mountCover, updateCardVisibility } from './ui_model_cover.js';
import { app } from "../../../scripts/app.js";
import { translate } from './locales.js';
import { setProtectedSource, customChoice, visibility } from './ui_visibility.js';
import { showsHiddenItems } from './media_visibility.js';
import { hiddenAdjustedCount, refreshFolderHiddenCounts, renderGoneTypeChips, setModelGone } from './ui_model_gone.js';
import { focusModel, modelListUrl, renderBaseBar, renderModelTabs, renderTypeBar } from './ui_model_types.js';
import { countBases, inFamily } from './model_bases.js';
import { modelTagFilter, matchesModelTags } from './ui_model_tag_filter.js';
import { typeBarTools } from './ui_model_type_tools.js';
import { hasHiddenModels, loadVeils, markModelVeil, modelId, modelVeil, onVeils } from './media_veils.js';
import { veilItems } from './ui_veil_menu.js';
import { renderGoneBanner, setGone } from './ui_gone_view.js';
import { openActionMenu } from './action_menu.js';
import { matchesModelQuery } from './ui_model_search.js';
import { renderSourceBadge } from './model_source.js';
import { renderModelSourcesView } from './ui_model_sources.js';
import { renderModelTidyView } from './ui_model_tidy.js';
import { recordCanvasStep } from './canvas_history.js';
import { MODEL_LOADERS } from './quick_search_data.js';
import { groupByPage, pageId } from './model_versions.js';
import { chosenVersion, isOpen, moveCards, openAllSwitch, setOpen, versionLabel, versionPin, versionsTab } from './ui_model_versions.js';
import { createPageTip } from './ui_page_tip.js';
import { anomalousAlert } from './ui_dialog.js';
import { modelName, nameAndVersion, onModelNamesChange, showsFileNames } from './model_names.js';
import { modelNameChip } from './ui_model_name_switch.js';
import { activeFilterCount, clearModelFilters, filterModels, hasNonDefaultControls, sortModelEntries } from './model_filter.js';
import { ensureModelFilterState, ensureModelRatings, modelFilterButton, renderModelFilterChips } from './ui_model_filter.js';
import { hasCustomModelDisplay, modelDisplayPrefs, onModelDisplayChange } from './model_display_prefs.js';
import { applyModelDisplayAttrs, modelDisplayButton, syncModelDisplayButton } from './ui_model_display.js';

const t = (key, params) => translate(key, params);

export function cardPreviewUrl(previewUrl, thumbnailMode) {
    if (!previewUrl || thumbnailMode === 'original') return previewUrl;
    return coverVariant(previewUrl, 'card');
}

/** A video cover's still first frame (made once on the server), shown until the video plays. */
export function cardPosterUrl(previewUrl) {
    return coverVariant(previewUrl, 'poster');
}

// The first screen of cards loads first; the rest waits until scrolled near.
const EAGER_CARDS = 12;

/**
 * The card's name (model_names.js): the model's own, Civitai's or one you gave it, without the version the
 * pill above shows; the file name under it when that says more. With file names shown, the file name alone.
 */
function paintCardName(labels, model) {
    labels.querySelectorAll('.anomalous-card-title, .anomalous-card-filename').forEach(old => old.remove());
    const filename = String(model?.filename || '');
    const title = document.createElement('div');
    title.className = 'anomalous-card-title';
    title.textContent = showsFileNames() ? filename : nameAndVersion(model?.metadata || {}, filename)[0];
    title.title = [model?.root_label, filename].filter(Boolean).join(' · ');
    labels.appendChild(title);
    if (title.textContent === filename || title.textContent === filename.replace(/\.safetensors$/i, '')) return;
    const physicalName = document.createElement('div');
    physicalName.className = 'anomalous-card-filename';
    physicalName.textContent = filename;
    labels.appendChild(physicalName);
}



// The model each card shows, so that moving cards can tell one across a redraw.
const cardModels = new WeakMap();

/**
 * A model's card face: its cover (a video's still until it plays), the base or source badge, the
 * version, the name and the file name. The models page and the model picker (ui_node_model_picker.js)
 * both show it; `pin`: the version pin of an open model (ui_model_versions.js), beside its version name.
 */
export function modelCardFace(owner, model, index, pin = null) {
    const card = document.createElement('div');
    card.className = 'anomalous-card';
    markModelVeil(card, model);
    if (owner.modelGone && card.dataset.ambVeil === 'hide') card.dataset.ambVeil = 'gone'; // the 「不显示」 view (ui_gone_view.js)
    if (model.preview_url) {
        const isVideo = isVideoCover(model.preview_url);
        if (isVideo && owner.energySaving) {
            mountCover(card, model.preview_url, { fallback: () => {
                const placeholder = document.createElement('div');
                placeholder.className = 'anomalous-card-placeholder';
                placeholder.textContent = t('noPreview');
                card.querySelector('.anomalous-cover-clip')?.replaceWith(placeholder);
            } });
        } else if (isVideo) {
            const video = document.createElement('video');
            video.dataset.anomalousSrc = model.preview_url;
            video.muted = true; video.loop = true; video.playsInline = true;
            // Nothing of the video is fetched until it plays; the poster shows meanwhile.
            video.preload = 'none';
            video.poster = cardPosterUrl(model.preview_url);
            video.dataset.anomalousAutoplay = 'true';
            if (owner._modelMediaObserver) owner._modelMediaObserver.observe(video);
            else {
                video.src = model.preview_url;
                video.autoplay = true;
            }
            card.appendChild(video);
        } else {
            const img = document.createElement('img');
            const early = index < EAGER_CARDS;
            img.loading = early ? 'eager' : 'lazy';
            if (early) img.fetchPriority = 'high';
            img.decoding = 'async';
            img.className = 'anomalous-skeleton-shimmer';
            img.onload = () => { img.classList.remove('anomalous-skeleton-shimmer'); };
            img.onerror = () => { img.classList.remove('anomalous-skeleton-shimmer'); };
            setProtectedSource(img, cardPreviewUrl(model.preview_url, owner.cardThumbnailMode));
            card.appendChild(img);
        }
    } else {
        const ph = document.createElement('div');
        ph.className = 'anomalous-card-placeholder';
        ph.style.display = 'flex';
        ph.style.flexDirection = 'column';
        ph.style.alignItems = 'center';
        ph.style.justifyContent = 'center';
        ph.style.height = '100%';
        ph.style.minHeight = '180px';
        ph.style.color = 'var(--amb-lt-muted, #888)';
        ph.style.userSelect = 'none';
        ph.innerHTML = `
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.35;margin-bottom:6px;">
                <rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>
                <circle cx="9" cy="9" r="2"/>
                <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
            </svg>
            <div style="font-size:0.85em;font-weight:500;opacity:0.7;">${t('noPreview')}</div>
        `;
        card.appendChild(ph);
    }
    const badge = renderSourceBadge(model);
    if (badge) card.appendChild(badge);
    const labels = document.createElement('div');
    labels.className = 'anomalous-card-labels';
    // Civitai's version name: versions of one model often share a file name.
    if (pin || model.metadata?.version_name) {
        const row = document.createElement('div');
        row.className = 'anomalous-card-version-row';
        const version = document.createElement('span');
        version.className = 'anomalous-card-version';
        version.textContent = versionLabel(model);
        row.appendChild(version);
        if (pin) {
            row.classList.add('has-pin');
            row.appendChild(pin);
        }
        labels.appendChild(row);
    }
    paintCardName(labels, model);
    card.appendChild(labels);
    return card;
}

/** A model's card on the models page: its face, opening the details, with add, edit and scan. */
function modelCard(owner, model, index, pin = null) {
    const card = modelCardFace(owner, model, index, pin);
    cardModels.set(card, model);
    if (owner.models?.length > 80) owner._modelMediaObserver?.observe(card);
    card.onclick = () => {
        owner.recipeModelReturn = null;
        focusModel(owner, model);
        owner.historyStack = []; 
        owner.currentDetailModel = model; 
        owner.showDetail(model); 
    };

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`;
    applyBtn.className = 'anomalous-card-action-btn action-apply anomalous-tooltip-target';
    applyBtn.removeAttribute('title');
    applyBtn.setAttribute('data-amb-tooltip', t('applyToCanvas'));
    applyBtn.setAttribute('data-amb-tooltip-pos', 'bottom');
    applyBtn.onclick = (e) => {
        e.stopPropagation();
        focusModel(owner, model);
        owner.applyModelToCanvas(owner.currentType, owner.currentSubfolder, model);
    };
    card.appendChild(applyBtn);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>`;
    editBtn.className = 'anomalous-card-action-btn action-edit anomalous-tooltip-target';
    editBtn.removeAttribute('title');
    editBtn.setAttribute('data-amb-tooltip', t('cardEditTip'));
    editBtn.setAttribute('data-amb-tooltip-pos', 'bottom');
    editBtn.onclick = (e) => {
        e.stopPropagation();
        focusModel(owner, model);
        owner.showEditModal(model);
    };
    card.appendChild(editBtn);

    const singleScanBtn = document.createElement('button');
    singleScanBtn.type = 'button';
    singleScanBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block;"><circle cx="12" cy="12" r="10"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/></svg>`;
    singleScanBtn.className = 'anomalous-card-action-btn action-scan anomalous-tooltip-target';
    singleScanBtn.removeAttribute('title');
    singleScanBtn.setAttribute('data-amb-tooltip', t('cardScanTip'));
    singleScanBtn.setAttribute('data-amb-tooltip-pos', 'bottom');
    singleScanBtn.onclick = (e) => {
        e.stopPropagation();
        focusModel(owner, model);
        owner.scanSingleModel(model, singleScanBtn);
    };
    card.appendChild(singleScanBtn);
    // Right-click: blur, hide or never show this model (ui_veil_menu.js).
    card.addEventListener('contextmenu', e => {
        const items = veilItems('items', modelId(model), modelName(model.metadata, model.filename));
        if (!items.length) return;
        e.preventDefault();
        openActionMenu(e, items);
    });

    return card;
}

/**
 * The cards of one list entry (model_versions.js): a model alone; a model with other versions folded,
 * one card with a tab to open them; or open, its versions side by side, the shown one first, the
 * tab on the last to fold them. Opening, folding and pinning redraw only these cards, moving the rest.
 */
function entryCards(owner, entry, index) {
    const { versions } = entry;
    if (versions.length < 2) return [modelCard(owner, entry.model, index)];
    const page = pageId(entry.model);
    let cards = [];
    const redraw = (update, leaving = []) => moveCards(owner.grid, leaving, () => {
        update();
        const next = draw();
        cards.forEach(stopMediaInContainer);
        cards[0].replaceWith(...next);
        cards.slice(1).forEach(card => card.remove());
        cards = next;
    }, card => cardModels.get(card));
    const draw = () => {
        const open = isOpen(page);
        const shown = entry.model;
        const members = open ? [shown, ...versions.filter(model => model !== shown)] : [shown];
        return members.map((model, at) => {
            const pin = open && versionPin(model, model === shown, () => redraw(() => { entry.model = model; }));
            const card = modelCard(owner, model, index + at, pin || null);
            card.classList.add(open ? 'is-version-open' : 'is-version-folded');
            if (!open || at === members.length - 1) {
                card.classList.add('has-versions-tab');
                card.appendChild(versionsTab(open, versions.length,
                    () => redraw(() => setOpen(page, !open), open ? cards.slice(1) : [])));
            }
            return card;
        });
    };
    cards = draw();
    return cards;
}

export async function loadModels() {
        try {
            if (this._modelLoadController) this._modelLoadController.abort();
            this.modelSources?.controller?.abort();
            this.modelTidy?.controller?.abort();
            // Cards of an earlier load still being drawn in chunks stop here.
            this._modelRenderGeneration = (this._modelRenderGeneration || 0) + 1;
            if (this.modelView === 'tidy') { // the tabs, then what is in the wrong folder or twice
                this._modelFilterPop?.close();
                this._modelDisplayPop?.close();
                stopMediaInContainer(this.grid);
                this.grid.replaceChildren(renderModelTabs(this));
                renderModelTidyView(this, this.grid);
                return;
            }
            if (this.modelView === 'sources') { // the tabs, then where each model is downloaded
                this._modelFilterPop?.close();
                this._modelDisplayPop?.close();
                stopMediaInContainer(this.grid);
                this.grid.replaceChildren(renderModelTabs(this));
                renderModelSourcesView(this, this.grid);
                return;
            }
            const loadController = new AbortController();
            this._modelLoadController = loadController;
            if (visibility() === 'sfw' && this.modelGone) setModelGone(this, false);
            const veilsRead = loadVeils();
            const isGoneView = Boolean(this.modelGone);
            const res = await fetch(isGoneView ? '/anomalous/gone_models' : modelListUrl(this), { signal: loadController.signal });
            const data = await res.json();
            await veilsRead;
            if (this._modelLoadController !== loadController) return;
            const revealHidden = showsHiddenItems(visibility(), customChoice());
            let goneByGroup = {};
            let goneTotal = 0;
            if (isGoneView) {
                const allGone = visibility() === 'sfw' ? [] : (data.models || []);
                goneTotal = allGone.length;
                goneByGroup = data.by_group || {};
                this._hiddenModelsTotal = goneTotal;
                if (!goneTotal) {
                    setModelGone(this, false);
                    setGone(this, 'models', { count: 0, on: false, toggle: () => {} });
                    void this.loadModels();
                    return;
                }
                const activeGroup = this.modelGoneGroup && goneByGroup[this.modelGoneGroup] ? this.modelGoneGroup : null;
                this.modelGoneGroup = activeGroup;
                data.models = activeGroup ? allGone.filter(model => model.group_id === activeGroup) : allGone;
            } else if (data.models) {
                if (!hasHiddenModels()) this._hiddenModelsTotal = 0;
                const localGone = data.models.filter(model => modelVeil(model) === 'hide');
                goneTotal = typeof this._hiddenModelsTotal === 'number' ? Math.max(this._hiddenModelsTotal, localGone.length) : localGone.length;
                if (!revealHidden) data.models = data.models.filter(model => modelVeil(model) !== 'hide');
            }
            setGone(this, 'models', { count: goneTotal, on: Boolean(this.modelGone), toggle: () => {
                setModelGone(this, !this.modelGone);
                void this.loadModels();
            } });
            if (!this._hearsVeils) {
                this._hearsVeils = true;
                onVeils(event => {
                    if (!event?.detail?.inPlace) void refreshFolderHiddenCounts(this);
                    if (this.grid?.getClientRects().length) void this.loadModels();
                });
            }
            this._stopModelDisplay ||= onModelDisplayChange((next, prev) => {
                applyModelDisplayAttrs(this.grid, next);
                syncModelDisplayButton(this.grid, next);
                this._modelDisplayPop?.sync();
                if (next.tagBar === 'hide') this.modelTagSelection?.clear();
                if (!next.baseBar) this.modelBase = null;
                const barsChanged = next.tagBar !== prev.tagBar || next.baseBar !== prev.baseBar;
                if (barsChanged && this.grid && this.modelView !== 'tidy' && this.modelView !== 'sources') {
                    void this.loadModels();
                }
            });

            if (window.anomalous_update_hash_cache && data.models) {
                window.anomalous_update_hash_cache(data.models);
            }

            this.models = data.models || [];
            const renderGeneration = this._modelRenderGeneration;
            if (this._modelMediaObserver) this._modelMediaObserver.disconnect();
            this._modelMediaObserver = typeof IntersectionObserver === 'function'
                ? new IntersectionObserver(updateCardVisibility, { rootMargin: '400px' }) : null;
            stopMediaInContainer(this.grid);
            const displayPrefs = modelDisplayPrefs();
            applyModelDisplayAttrs(this.grid, displayPrefs);
            let types = null;
            if (this.modelGone) {
                const banner = renderGoneBanner({ scope: 'models', count: goneTotal, onBack: () => { setModelGone(this, false); void this.loadModels(); } });
                const goneChips = renderGoneTypeChips(this, goneTotal, goneByGroup);
                this.grid.replaceChildren(renderModelTabs(this), banner, ...(goneChips ? [goneChips] : []));
            } else {
                types = renderTypeBar(this, this.models.length, typeBarTools(this));
                this.grid.replaceChildren(renderModelTabs(this), types);
            }
            const selected = types ? modelTagFilter(this, types, modelListUrl(this)) : new Set();
            if (selected.size) data.models = this.models.filter(model => matchesModelTags(model, selected));

            const query = this.modelQuery || '';
            if (data.models?.length && query) data.models = data.models.filter(model => matchesModelQuery(model, query));
            if (!displayPrefs.baseBar) this.modelBase = null;
            const bases = displayPrefs.baseBar ? renderBaseBar(this, countBases(data.models)) : null;
            if (bases) {
                this.grid.appendChild(bases);
                data.models = data.models.filter(model => inFamily(model, this.modelBase));
            }
            const filterState = ensureModelFilterState(this);
            const poolBeforeFilter = data.models || [];
            let ratingMap = null;
            let ratingError = false;
            if (filterState.ratings.size) {
                const resolved = await ensureModelRatings(poolBeforeFilter, loadController.signal);
                if (this._modelLoadController !== loadController) return;
                ratingMap = resolved.map;
                ratingError = resolved.error;
            }
            data.models = filterModels(poolBeforeFilter, filterState, ratingMap);

            // One entry a model: the versions of one model page together (model_versions.js), sorted after grouping.
            const entries = sortModelEntries(groupByPage(data.models, chosenVersion), filterState.sort, { fileNames: showsFileNames() });
            const filterCtx = { pool: poolBeforeFilter, matched: data.models.length, ratingLoading: false, ratingError };
            if (this.models.length || hasNonDefaultControls(filterState) || hasCustomModelDisplay(displayPrefs)) {
                const bar = bases || this.grid.appendChild(Object.assign(document.createElement('div'), { className: 'anomalous-model-bases' }));
                bar.appendChild(modelFilterButton(this, filterCtx));
                if (entries.some(entry => entry.versions.length > 1)) bar.appendChild(openAllSwitch(() => this.loadModels()));
                bar.appendChild(modelNameChip('anomalous-model-icon-btn anomalous-model-names-chip'));
                bar.appendChild(modelDisplayButton(this));
                const activeStrip = renderModelFilterChips(this);
                if (activeStrip) this.grid.appendChild(activeStrip);
            }
            this._modelFilterPop?.sync(filterCtx);
            this._modelDisplayPop?.sync();
            this.grid.appendChild(createPageTip('models', 'grid'));
            if (!data.models || data.models.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'anomalous-grid-empty';
                if ((activeFilterCount(filterState) || query || selected.size || this.modelBase) && this.models.length) {
                    const msg = document.createElement('span');
                    msg.textContent = query ? t('modelSearchNone', { query }) : t('modelFilterNone');
                    const clear = document.createElement('button');
                    clear.type = 'button';
                    clear.className = 'amb-mfilter-empty-clear';
                    clear.textContent = t(query ? 'modelSearchClear' : 'gfClear');
                    clear.onclick = () => {
                        this.modelQuery = '';
                        if (this.modelSearchInput) this.modelSearchInput.value = '';
                        this.modelBase = null;
                        this.modelTagSelection?.clear();
                        clearModelFilters(filterState);
                        void this.loadModels();
                    };
                    empty.append(msg, clear);
                } else {
                    empty.textContent = query && this.models.length ? t('modelSearchNone', { query }) : t('noModels');
                }
                this.grid.appendChild(empty);
                return;
            }
            // The names on the cards follow "Show file names", wherever it is switched.
            this._stopModelNames ||= onModelNamesChange(() => this.grid?.querySelectorAll('.anomalous-card').forEach(card => {
                const labels = card.querySelector('.anomalous-card-labels');
                if (labels && cardModels.has(card)) paintCardName(labels, cardModels.get(card));
            }));
            let renderIndex = 0;
            let cardIndex = 0;
            const renderChunk = () => {
                if (this._modelRenderGeneration !== renderGeneration) return;
                const fragment = document.createDocumentFragment();
                const end = Math.min(renderIndex + 40, entries.length);
                for (; renderIndex < end; renderIndex++) {
                    const cards = entryCards(this, entries[renderIndex], cardIndex);
                    cardIndex += cards.length;
                    fragment.append(...cards);
                }
                this.grid.appendChild(fragment);
                if (renderIndex < entries.length) requestAnimationFrame(renderChunk);
            };
            requestAnimationFrame(renderChunk);
        } catch (e) {
            if (e && e.name !== 'AbortError') console.error('[Anomalous] Failed to load models', e);
        }
    }




export function applyModelToCanvas(type, subfolder, model) {
        const nodeType = MODEL_LOADERS[type];
        if (!nodeType) {
            void anomalousAlert(t('canvasNoLoader'));
            return;
        }

        const node = LiteGraph.createNode(nodeType);
        if (!node) {
            void anomalousAlert(t('canvasNodeFailed', { node: nodeType }));
            return;
        }

        if (app.canvas && app.canvas.graph_mouse) {
            node.pos = [
                app.canvas.graph_mouse[0] || (window.innerWidth / 2),
                app.canvas.graph_mouse[1] || (window.innerHeight / 2)
            ];
        } else {
            node.pos = [window.innerWidth / 2, window.innerHeight / 2];
        }

        app.graph.add(node);

        const sub = (subfolder || '').replace(/^\/+/, '').replace(/\/+$/, '');
        const relPath = sub ? `${sub}/${model.filename}` : model.filename;

        this.setWidgetValuePath(node, relPath);
        recordCanvasStep(app);

        const isDocked = this.container?.classList.contains('anomalous-docked');
        if (!isDocked) {
            this.close();
        }

        // 粘到鼠标上的逻辑
        let isSticking = true;
        const stickHandler = (e) => {
            if (!isSticking || !app.canvas) return;
            const canvas = app.canvas;

            // LiteGraph内置了坐标转换，它会完美处理缩放和偏移带来的坐标偏移问题
            let canvasX, canvasY;
            if (canvas.convertEventToCanvasOffset) {
                const pos = canvas.convertEventToCanvasOffset(e);
                canvasX = pos[0];
                canvasY = pos[1];
            } else {
                // 如果API不可用，使用标准降级计算
                const rect = canvas.canvas.getBoundingClientRect();
                canvasX = (e.clientX - rect.left - canvas.ds.offset[0]) / canvas.ds.scale;
                canvasY = (e.clientY - rect.top - canvas.ds.offset[1]) / canvas.ds.scale;
            }

            const w = (node.size && node.size[0]) ? node.size[0] : 200;
            node.pos = [canvasX - w / 2, canvasY - 20];
            canvas.setDirty(true, true);
        };
        const dropHandler = (e) => {
            if (!isSticking) return;
            isSticking = false;
            window.removeEventListener('mousemove', stickHandler, true);
            window.removeEventListener('pointerdown', dropHandler, true);
            window.removeEventListener('mousedown', dropHandler, true);
            window.removeEventListener('click', dropHandler, true);
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener('mousemove', stickHandler, true);
        setTimeout(() => {
            window.addEventListener('pointerdown', dropHandler, true);
            window.addEventListener('mousedown', dropHandler, true);
            window.addEventListener('click', dropHandler, true);
        }, 100);
    }




export function stopMediaInContainer(container) {
        if (!container) return;
        const mediaElements = container.querySelectorAll('video, audio');
        mediaElements.forEach(media => {
            cancelCoverRelease(media);
            media.pause();
            media.removeAttribute('src');
            media.load();
        });
    }

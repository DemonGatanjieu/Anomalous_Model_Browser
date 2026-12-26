/**
 * ui_detail.js
 * Extracted Detail Panel methods.
 */

import { app } from "../../../scripts/app.js";
import { resolveLocale, translate as t } from './locales.js';
import { lockReveals, setProtectedSource } from './ui_visibility.js';
import { introFolded, introLanguage, keepIntroFolded, paragraphsOf } from './detail_intro.js';
import { applyDetailVideoPrefs } from './detail_video_prefs.js';
import { playWhileSeen } from './ui_video_rest.js';
import { escapeHtml, setSafeRichHtml } from './safe_dom.js';
import { renderInferredNote } from './model_source.js';
import { createModelFileFoot, modelPlace, refreshModelDetail } from './model_location.js';
import { openLinkFetch } from './ui_link_fetch.js';
import { createDetailHead } from './model_detail_head.js';
import { nameAndVersion } from './model_names.js';
import { civitaiVersionsBox } from './ui_civitai_versions.js';
import { createModelGuide } from './ui_model_guide.js';
import { markModelVeil, modelVeil } from './media_veils.js';

const ENGINES = { deepl: 'DeepL', google: 'Google', mymemory: 'MyMemory' };
const engineNames = list => String(list).split(/,\s*/).map(name => ENGINES[name] || name).join(', ');
const isCompVideoUrl = url => typeof url === 'string' && /\.mp4(?:&|$)|\.webm(?:&|$)/i.test(url);

export function cleanupDetailListeners(owner) {
    if (!owner) return;
    if (owner.currentDetailObserver) {
        owner.currentDetailObserver.disconnect();
        owner.currentDetailObserver = null;
    }
    if (owner.detailMouseMoveHandler) {
        window.removeEventListener('mousemove', owner.detailMouseMoveHandler);
        owner.detailMouseMoveHandler = null;
    }
    if (owner.detailMouseUpHandler) {
        window.removeEventListener('mouseup', owner.detailMouseUpHandler);
        owner.detailMouseUpHandler = null;
    }
    if (owner.compatibleModelsAbort) {
        owner.compatibleModelsAbort.abort();
        owner.compatibleModelsAbort = null;
    }
}

export function showDetail(model) {
        this.currentDetailModel = model;
        cleanupDetailListeners(this);
        if (!this.recipeModelReturn && this.grid && this.grid.style.display !== 'none') {
            this.gridReturnState = {
                type: this.currentType,
                pathIdx: this.currentPathIdx,
                subfolder: this.currentSubfolder,
                scrollTop: this.grid.scrollTop,
                scrollLeft: this.grid.scrollLeft,
            };
        }
        this.grid.style.display = 'none';
        this.detailPanel.style.display = 'flex';
        this.stopMediaInContainer(this.detailPanel); this.detailPanel.innerHTML = '';

        let isResizing = false;
        const goBack = () => {
            lockReveals();
            if (isResizing) {
                isResizing = false;
                document.body.style.cursor = '';
            }
            cleanupDetailListeners(this);
            if (typeof this.recipeModelReturn === 'function') {
                const returnToRecipe = this.recipeModelReturn;
                this.recipeModelReturn = null;
                returnToRecipe();
                return;
            }
            if (this.historyStack.length > 0) {
                const prev = this.historyStack.pop();
                if (prev.type === 'assistant') {
                    this.detailPanel.style.display = 'none';
                    this.stopMediaInContainer(this.detailPanel); this.detailPanel.innerHTML = '';
                    this.assistantPanel.style.display = 'flex';
                    const container = document.getElementById('anomalous-container');
                    if (container) container.classList.add('anomalous-sidebar-closed');
                    return;
                }
                this.currentType = prev.type;
                this.currentPathIdx = prev.pathIdx;
                this.currentSubfolder = prev.subfolder;
                this.currentDetailModel = prev.model;
                this.renderSidebar();
                this.showDetail(prev.model);
            } else {
                this.detailPanel.style.display = 'none';
                this.stopMediaInContainer(this.detailPanel); this.detailPanel.innerHTML = '';
                this.grid.style.display = 'grid';
                const gridReturnState = this.gridReturnState;
                this.gridReturnState = null;
                if (gridReturnState
                    && gridReturnState.type === this.currentType
                    && gridReturnState.pathIdx === this.currentPathIdx
                    && gridReturnState.subfolder === this.currentSubfolder) {
                    requestAnimationFrame(() => {
                        this.grid.scrollTop = gridReturnState.scrollTop || 0;
                        this.grid.scrollLeft = gridReturnState.scrollLeft || 0;
                    });
                }
            }
        };

        const splitContainer = document.createElement('div');
        splitContainer.className = 'anomalous-split-container';

        const leftPanel = document.createElement('div');
        leftPanel.className = 'anomalous-split-left';

        let isMediaRendered = null;
        const renderMedia = (shouldRender) => {
            if (shouldRender === isMediaRendered) return;
            isMediaRendered = shouldRender;
            leftPanel.innerHTML = '';
            if (!shouldRender) return;
            markModelVeil(leftPanel, model);

            if (model.preview_url) {
                const isVideo = model.preview_url.match(/\.mp4(?:&|$)/i) || model.preview_url.match(/\.webm(?:&|$)/i);
                if (isVideo) {
                    const video = applyDetailVideoPrefs(document.createElement('video'));
                    setProtectedSource(video, model.preview_url);
                    video.style.width = '100%';
                    video.style.height = '100%';
                    video.style.objectFit = 'contain';
                    leftPanel.appendChild(video);
                    playWhileSeen(video);
                } else {
                    const img = document.createElement('img');
                    setProtectedSource(img, model.preview_url);
                    img.style.width = '100%';
                    img.style.height = '100%';
                    img.style.objectFit = 'contain';
                    leftPanel.appendChild(img);
                }
            } else {
                leftPanel.innerHTML = `<div style="color:var(--amb-text-muted); text-align:center; margin-top:50px;">${t('noPreview')}</div>`;
            }
        };

        const containerEl = document.getElementById('anomalous-container');
        this.currentDetailObserver = new ResizeObserver(entries => {
            for (let entry of entries) {
                renderMedia(entry.contentRect.width >= 750);
            }
        });
        this.currentDetailObserver.observe(containerEl);

        const resizer = document.createElement('div');
        resizer.className = 'anomalous-resizer';

        resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            document.body.style.cursor = 'col-resize';
            e.preventDefault();
        });

        this.detailMouseMoveHandler = (e) => {
            if (!isResizing) return;
            const containerRect = splitContainer.getBoundingClientRect();
            let newWidth = ((e.clientX - containerRect.left) / containerRect.width) * 100;
            if (newWidth < 20) newWidth = 20;
            if (newWidth > 80) newWidth = 80;
            leftPanel.style.width = newWidth + '%';
            rightPanel.style.width = (100 - newWidth) + '%';
        };
        window.addEventListener('mousemove', this.detailMouseMoveHandler);

        this.detailMouseUpHandler = () => {
            if (isResizing) {
                isResizing = false;
                document.body.style.cursor = '';
            }
        };
        window.addEventListener('mouseup', this.detailMouseUpHandler);

        const rightPanel = document.createElement('div');
        rightPanel.className = 'anomalous-split-right';
        rightPanel.style.display = 'flex';
        rightPanel.style.flexDirection = 'column';
        rightPanel.style.height = '100%';
        rightPanel.style.boxSizing = 'border-box';
        rightPanel.style.padding = '15px';
        rightPanel.style.color = 'var(--amb-text-main)';

        const m = model.metadata || {};

        const openVersion = other => { // another version of this model, in its place
            this.currentDetailModel = other;
            this.showDetail(other);
        };
        rightPanel.appendChild(createDetailHead(this, model, goBack, openVersion));
        const onCivitai = civitaiVersionsBox(this, model, openVersion); // a row of the facts below
        const inferredNote = renderInferredNote(m, () => this.showEditModal(model), (link) => {
            const place = modelPlace(this, model);
            openLinkFetch({ place, url: link, onSaved: () => refreshModelDetail(this, place) });
        });
        if (inferredNote) rightPanel.appendChild(inferredNote);

        if (m.civitai_tags?.length) {
            const tags = document.createElement('div');
            tags.className = 'amb-model-tags';
            tags.setAttribute('role', 'group');
            tags.setAttribute('aria-label', t('gfModelTags'));
            const search = this.modelSearchInput;
            const canFilter = search && !this.recipeModelReturn && !this.historyStack.length;
            for (const label of m.civitai_tags) {
                const tag = document.createElement(canFilter ? 'button' : 'span');
                tag.textContent = '#' + label;
                tag.title = t('gfModelTags') + ' · ' + label;
                if (canFilter) {
                    tag.type = 'button';
                    tag.onclick = () => {
                        goBack();
                        this.currentDetailModel = null;
                        search.value = '#' + label;
                        search.dispatchEvent(new Event('input'));
                        search.focus();
                    };
                }
                tags.append(tag);
            }
            rightPanel.append(tags);
        }

        // 1.5 Custom Notes Section (Google Material Card)
        if (m.custom_notes) {
            const notesCard = document.createElement('div');
            notesCard.style.flexShrink = '0';
            notesCard.style.marginBottom = '15px';
            notesCard.style.padding = '12px 16px';
            // Dark yellowish/khaki paper background for dark mode notebook feel
            notesCard.style.background = 'linear-gradient(135deg, var(--amb-bg-card-hover) 0%, var(--amb-bg-card) 100%)';
            notesCard.style.border = '1px solid var(--amb-border-strong)';
            notesCard.style.borderLeft = '4px solid var(--amb-note-accent)';
            notesCard.style.borderRadius = '4px 8px 8px 4px';
            notesCard.style.boxShadow = '0 4px 12px rgba(0,0,0,0.2)';
            notesCard.style.position = 'relative';
            notesCard.style.fontFamily = 'Inter, Roboto, sans-serif';
            // Faint notebook lines background
            notesCard.style.backgroundImage = 'repeating-linear-gradient(transparent, transparent 23px, rgba(163, 141, 83, 0.04) 23px, rgba(163, 141, 83, 0.04) 24px)';
            notesCard.style.backgroundAttachment = 'local'; // ensures lines scroll with text

            const notesHeader = document.createElement('div');
            notesHeader.style.display = 'flex';
            notesHeader.style.justifyContent = 'space-between';
            notesHeader.style.alignItems = 'center';
            notesHeader.style.marginBottom = '8px';

            const notesTitle = document.createElement('div');
            notesTitle.textContent = t('detailNotesTitle');
            notesTitle.style.color = 'var(--amb-note-accent)';
            notesTitle.style.fontWeight = '600';
            notesTitle.style.fontSize = '0.85em';
            notesTitle.style.letterSpacing = '0.5px';

            const notesEditBtn = document.createElement('button');
            notesEditBtn.innerHTML = '<svg style="width:13px;height:13px;vertical-align:middle;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';
            notesEditBtn.title = t('detailEditNotes');
            notesEditBtn.style.background = 'transparent';
            notesEditBtn.style.border = 'none';
            notesEditBtn.style.color = 'var(--amb-note-accent)';
            notesEditBtn.style.cursor = 'pointer';
            notesEditBtn.style.padding = '2px';
            notesEditBtn.style.fontSize = '1em';
            notesEditBtn.style.borderRadius = '50%';
            notesEditBtn.style.display = 'flex';
            notesEditBtn.style.alignItems = 'center';
            notesEditBtn.style.justifyContent = 'center';
            notesEditBtn.style.opacity = '0.7';
            notesEditBtn.onmouseover = () => notesEditBtn.style.opacity = '1';
            notesEditBtn.onmouseout = () => notesEditBtn.style.opacity = '0.7';
            notesEditBtn.onclick = () => {
                this.showEditModal(model);
            };

            notesHeader.appendChild(notesTitle);
            notesHeader.appendChild(notesEditBtn);

            const notesContent = document.createElement('div');
            notesContent.innerText = m.custom_notes;
            notesContent.style.color = 'var(--amb-note-text)'; // Warm off-white

            notesContent.style.fontSize = '0.95em';
            notesContent.style.lineHeight = '24px'; // Matches the repeating gradient exactly
            notesContent.style.whiteSpace = 'pre-wrap';
            notesContent.style.fontFamily = '"Consolas", "Courier New", monospace'; // Handwriting / typewriter feel
            // Removed text shadow for cleaner look

            notesCard.appendChild(notesHeader);
            notesCard.appendChild(notesContent);

            rightPanel.appendChild(notesCard);
        }

        // 2. Trigger words, its author's settings, the files it needs, its versions, its file (ui_model_guide.js)
        const stem = model.filename.replace(/\.[^.]+$/, '');
        rightPanel.appendChild(createModelGuide(model, { versions: onCivitai, file: nameAndVersion(m, model.filename)[0] === stem ? '' : model.filename }));

        // 3. Its author's words from Civitai, folded to their start as the user last left them (detail_intro.js):
        // long, and often English (a model read from its file has the note above instead). The label or the text
        // unfolds it; Translate shows it in the window's language (api/description_translation.py), Original back.
        if (m.description && m.info_source !== 'local') {
            const descCont = document.createElement('div');
            descCont.className = 'anomalous-detail-intro';
            const descHead = document.createElement('div');
            descHead.className = 'anomalous-detail-intro-head';
            const descLabel = document.createElement('button');
            descLabel.type = 'button';
            descLabel.className = 'anomalous-detail-intro-toggle';
            const descText = document.createElement('div');
            descText.className = 'anomalous-detail-description'; // Civitai's headings kept to size
            const original = document.createElement('div');
            setSafeRichHtml(original, m.description);
            const translated = document.createElement('div');
            translated.className = 'anomalous-detail-translation';
            translated.hidden = true;
            descText.append(original, translated);
            // Under the text, the plain sign that there is more: "Show all ▾" folded, "Less ▴" open.
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'anomalous-detail-intro-more';
            const fold = (folded, keep = false) => {
                descText.classList.toggle('is-folded', folded);
                descLabel.textContent = `${t('detailIntro')} ${folded ? '▾' : '▴'}`;
                descLabel.title = t(folded ? 'detailIntroMore' : 'detailIntroLess');
                more.textContent = `${t(folded ? 'detailIntroAll' : 'detailIntroLess')} ${folded ? '▾' : '▴'}`;
                if (keep) keepIntroFolded(folded);
            };
            fold(introFolded());
            descLabel.onclick = () => fold(!descText.classList.contains('is-folded'), true);
            more.onclick = () => fold(!descText.classList.contains('is-folded'), true);
            descText.addEventListener('click', (event) => {
                if (descText.classList.contains('is-folded') && !event.target.closest('a')) fold(false, true);
            });
            descHead.append(descLabel);
            const target = introLanguage(original.textContent, resolveLocale());
            if (target) {
                const swap = document.createElement('button');
                swap.type = 'button';
                swap.className = 'anomalous-detail-intro-translate';
                swap.textContent = t('detailTranslate');
                const said = document.createElement('span');
                said.className = 'anomalous-detail-intro-note';
                const show = (inTranslation) => {
                    original.hidden = inTranslation;
                    translated.hidden = !inTranslation;
                    swap.textContent = t(inTranslation ? 'detailShowOriginal' : 'detailTranslate');
                };
                swap.onclick = async () => {
                    if (!translated.hidden) return show(false);
                    if (translated.childElementCount) return show(true);
                    swap.disabled = true;
                    swap.textContent = t('detailTranslating');
                    said.textContent = '';
                    try {
                        const sent = paragraphsOf(original);
                        const response = await fetch('/anomalous/translate_description', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ paragraphs: sent, target }) });
                        const data = await response.json().catch(() => ({}));
                        if (!response.ok || !Array.isArray(data.paragraphs)) throw new Error(data.error || `HTTP ${response.status}`);
                        // A line that is the model's own name stays as it is: a translator turns names into words.
                        const names = new Set([nameAndVersion(m, model.filename)[0], m.name].filter(Boolean).map(name => String(name).toLowerCase()));
                        translated.replaceChildren(...data.paragraphs.map((line, at) => (names.has(String(sent[at] || '').toLowerCase()) ? sent[at] : line))
                            .filter(Boolean).map((line) => {
                                const p = document.createElement('p');
                                p.textContent = line;
                                return p;
                            }));
                        said.textContent = data.engine ? t('detailTranslatedBy', { engine: engineNames(data.engine) }) : '';
                        show(true);
                        fold(false);
                    } catch (error) {
                        said.textContent = t('detailTranslateFailed', { why: String(error.message || error).slice(0, 160) });
                        show(false);
                    } finally {
                        swap.disabled = false;
                    }
                };
                descHead.append(swap, said);
            }
            descCont.append(descHead, descText, more);
            rightPanel.appendChild(descCont);
        }

        // 4. Notes Section
        if (m.notes) {
            const notesCont = document.createElement('div');
            notesCont.style.flexShrink = '0';
            notesCont.style.marginTop = '10px';

            const notesLabel = document.createElement('strong');
            notesLabel.textContent = t('detailNotes');
            notesCont.appendChild(notesLabel);

            const notesText = document.createElement('div');
            notesText.style.background = 'var(--amb-note-bg)';
            notesText.style.padding = '8px';
            notesText.style.borderRadius = '6px';
            notesText.style.marginTop = '5px';
            notesText.style.border = '1px solid var(--amb-note-border)';
            notesText.style.fontSize = '0.9em';
            setSafeRichHtml(notesText, m.notes);
            notesCont.appendChild(notesText);

            rightPanel.appendChild(notesCont);
        }

        // --- Compatible Models Section ---
        if (m.baseModel) {
            const compSec = document.createElement('div');
            compSec.className = 'anomalous-compatible-section';

            const compTitle = document.createElement('div');
            compTitle.className = 'anomalous-compatible-title';
            compTitle.innerHTML = `${t('compatibleModels') || '🔗 Compatible'} <span style="font-size:0.8em; opacity:0.6;">(${escapeHtml(m.baseModel)})</span>`;

            const compList = document.createElement('div');
            compList.className = 'anomalous-compatible-list';
            compList.innerHTML = `<span style="color:var(--amb-text-muted);">${t('loadingCompatible') || 'Loading...'}</span>`;

            compSec.appendChild(compTitle);
            compSec.appendChild(compList);
            rightPanel.appendChild(compSec);

            const targetType = this.currentType === 'loras' ? 'checkpoints,unet,diffusion_models' : 'loras';
            const controller = new AbortController();
            const requestId = this.compatibleModelsRequestId = Symbol();
            this.compatibleModelsAbort = controller;
            const isStale = () => controller.signal.aborted
                || this.compatibleModelsRequestId !== requestId
                || this.currentDetailModel !== model
                || !compList.isConnected;
            fetch(`/anomalous/compatible_models?base_model=${encodeURIComponent(m.baseModel)}&target_type=${encodeURIComponent(targetType)}`, {
                signal: controller.signal,
            })
                .then(r => r.json())
                .then(d => {
                    if (isStale()) return;
                    compList.replaceChildren();
                    const visibleModels = Array.isArray(d?.models)
                        ? d.models.filter(m_comp => modelVeil(m_comp) !== 'hide')
                        : [];
                    if (window.anomalous_update_hash_cache && visibleModels.length > 0) {
                        window.anomalous_update_hash_cache(visibleModels);
                    }
                    if (visibleModels.length === 0) {
                        const noCompatible = document.createElement('span');
                        noCompatible.style.color = 'var(--amb-text-muted)';
                        noCompatible.textContent = t('detailNoCompatibleModels');
                        compList.replaceChildren(noCompatible);
                        return;
                    }
                    visibleModels.forEach(m_comp => {
                        const mItem = document.createElement('div');
                        mItem.className = 'anomalous-compatible-item';
                        mItem.title = m_comp.filename || '';
                        markModelVeil(mItem, m_comp);

                        const previewUrl = m_comp.preview_url;
                        const isVid = isCompVideoUrl(previewUrl);
                        if (previewUrl) {
                            if (isVid) {
                                const video = document.createElement('video');
                                video.muted = true;
                                video.loop = true;
                                video.playsInline = true;
                                setProtectedSource(video, previewUrl);
                                mItem.appendChild(video);
                            } else {
                                const img = document.createElement('img');
                                setProtectedSource(img, previewUrl);
                                mItem.appendChild(img);
                            }
                        } else {
                            const placeholder = document.createElement('div');
                            placeholder.style.cssText = 'width:30px; height:30px; background:var(--amb-bg-card); border-radius:4px; display:flex; align-items:center; justify-content:center; font-size:10px; color:var(--amb-text-dim);';
                            placeholder.textContent = '?';
                            mItem.appendChild(placeholder);
                        }

                        const nameEl = document.createElement('div');
                        nameEl.className = 'anomalous-compatible-item-name';
                        nameEl.textContent = m_comp.filename || '';
                        mItem.appendChild(nameEl);

                        if (isVid) {
                            mItem.onmouseenter = () => {
                                const v = mItem.querySelector('video');
                                if (!v || v.dataset.ambDeferred || (v.dataset.ambMask ? v.dataset.ambMask !== 'show' : Boolean(mItem.dataset.ambVeil))) return;
                                v.play().catch(() => {});
                            };
                            mItem.onmouseleave = () => {
                                const v = mItem.querySelector('video');
                                if (v) { v.pause(); v.currentTime = 0; }
                            };
                        }

                        mItem.onclick = () => {
                            this.historyStack.push({
                                type: this.currentType,
                                pathIdx: this.currentPathIdx,
                                subfolder: this.currentSubfolder,
                                model: this.currentDetailModel
                            });

                            this.currentType = m_comp.type;
                            this.currentPathIdx = m_comp.path_idx;
                            this.currentSubfolder = m_comp.subfolder;
                            this.currentDetailModel = m_comp;

                            this.renderSidebar();
                            this.showDetail(m_comp);
                        };

                        compList.appendChild(mItem);
                    });
                })
                .catch(e => {
                    if (e?.name === 'AbortError' || isStale()) return;
                    const compatibleError = document.createElement('span');
                    compatibleError.style.color = '#ff4444';
                    compatibleError.textContent = t('detailCompatibleLoadFailed');
                    compList.replaceChildren(compatibleError);
                })
                .finally(() => {
                    if (this.compatibleModelsAbort === controller) this.compatibleModelsAbort = null;
                });
        }
        // ---------------------------------

        rightPanel.appendChild(createModelFileFoot(this, model,
            { type: this.currentType, path_idx: this.currentPathIdx, subfolder: this.currentSubfolder }));

        splitContainer.appendChild(leftPanel);
        splitContainer.appendChild(resizer);
        splitContainer.appendChild(rightPanel);

        this.detailPanel.appendChild(splitContainer);
    }

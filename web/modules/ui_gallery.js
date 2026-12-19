/**
 * ui_gallery.js
 * The output gallery's listing and search (cards: ui_gallery_card.js), a model's generated
 * images and choosing a cover. Its large view is ui_gallery_viewer.js.
 */

import { translate } from './locales.js';
import { modelPlace, modelPlaceLabel } from './model_location.js';
import { createGalleryCard, galleryCardReturn } from './ui_gallery_card.js';
import { showGalleryViewer } from './ui_gallery_viewer.js';
import { loadKeptImages } from './image_keep.js';
import { createSearchChips } from './ui_search_chips.js';
import { newestCompareButton } from './ui_param_compare.js';
import { createGalleryKeptSwitch, createGalleryMediaSwitch } from './ui_gallery_filter.js';
import { galleryKeptOnly } from './gallery_filter.js';
import { galleryTools } from './ui_gallery_tools.js';
import { barSeparator, dress, relabel } from './ui_gallery_bar.js';

const t = (key, params) => translate(key, params);

export async function refreshGalleryImages() {
    if (this.galleryLoading || this.galleryRefreshLoading) return;
    this.galleryRefreshLoading = true;
    try {
        await this.loadGalleryImages(1, true, { keepScroll: true });
    } catch (error) {
        console.warn('Could not refresh output gallery:', error);
    } finally {
        this.galleryRefreshLoading = false;
    }
}



/** Search blocks above the output gallery (the terms live on the browser as `gallerySearchTerms`),
 * with All / Pictures / Videos beside them, then the bar's two groups (ui_gallery_bar.js). */
export function createGallerySearchBar(owner) {
    const header = document.createElement('div');
    header.className = 'anomalous-gallery-header';

    const search = createSearchChips({
        placeholder: t('gallerySearchPlaceholder'),
        help: t('gallerySearchHelp'),
        onChange: (terms) => {
            owner.gallerySearchTerms = terms;
            owner.loadGalleryImages(1, true, { refresh: false });
        },
    });
    search.element.classList.add('anomalous-gallery-search');
    owner.gallerySearchCount = search.countElement;

    owner.galleryMediaSwitch = createGalleryMediaSwitch(() => owner.loadGalleryImages(1, true, { refresh: false }));
    const keptSwitch = createGalleryKeptSwitch(() => owner.loadGalleryImages(1, true, { refresh: false }));
    // The same button as the activity page's, with the bar's look and a shorter word.
    const newestBtn = dress(newestCompareButton('anomalous-gallery-newest'), 'compare', t('compareNewestShort'));
    owner.refreshGalleryBarLanguage = () => {
        owner.refreshShield?.();
        owner.galleryTools.render();
        search.refresh({ placeholder: t('gallerySearchPlaceholder'), help: t('gallerySearchHelp') });
        owner.galleryMediaSwitch.refreshLanguage();
        keptSwitch.refreshLanguage();
        relabel(newestBtn, t('compareNewestShort'));
        newestBtn.title = t('compareNewestHint');
    };
    header.append(search.element, owner.galleryMediaSwitch, keptSwitch);
    owner.galleryTools = galleryTools(owner, header, [barSeparator(), newestBtn]);
    return header;
}

function appendGalleryPage(owner, images, reset) {
    const incomingItems = images.map(imgData => {
        const q_sub = encodeURIComponent(imgData.subfolder);
        const q_file = encodeURIComponent(imgData.filename);
        return {
            filename: imgData.filename,
            subfolder: imgData.subfolder || '',
            media_type: imgData.media_type,
            mtime: imgData.mtime,
            url: `/view?filename=${q_file}&subfolder=${q_sub}&type=output`,
            sourceImage: {
                type: 'output',
                filename: imgData.filename,
                subfolder: imgData.subfolder || '',
            }
        };
    });
    owner.galleryImagesList = reset ? incomingItems : [...(owner.galleryImagesList || []), ...incomingItems];
    for (const imgData of images) {
        owner.galleryGrid.insertBefore(createGalleryCard(owner, imgData, { showViewer: showGalleryViewer }), owner.gallerySentinel);
    }
}

export async function loadGalleryImages(page = 1, reset = false, { refresh = reset, keepScroll = false } = {}) {
        if (this.galleryLoading && !reset) return;
        this.galleryLoading = true;
        const id = this.galleryRequestId = Symbol();
        const query = this.gallerySearchTerms?.length || this.galleryTools.active();
        this.gallerySentinel.textContent = query && page === 1 ? t('gallerySearching') : t('galleryLoading');

        try {
            const data = await this.galleryTools.load(page, refresh, reset);
            if (id !== this.galleryRequestId) return;
            this.galleryMediaSwitch?.refresh(Boolean(data.has_videos));
            if (this.gallerySearchCount) {
                this.gallerySearchCount.textContent = query && Number.isFinite(data.total) ? t('gallerySearchCount', { count: data.total }) : '';
            }

            const targetPages = reset && keepScroll ? Math.max(1, this.galleryCurrentPage || 1) : 1;
            const scroll = keepScroll ? this.galleryGrid.scrollTop : null;
            const focused = document.activeElement;
            const returnFocus = reset && this.galleryGrid.contains(focused) && focused.matches('[data-amb-output-url]')
                ? galleryCardReturn(focused) : null;
            if (reset) {
                // Clear existing cards
                const cards = this.galleryGrid.querySelectorAll('.anomalous-gallery-card');
                cards.forEach(c => c.remove());
                this.galleryLoaded = true;
                this.galleryImagesList = [];
                // The stars of this listing: what each image was kept as.
                this.galleryKept = loadKeptImages().catch(() => new Map());
            }

            if (data.images && data.images.length > 0) {
                appendGalleryPage(this, data.images, reset);
                this.galleryCurrentPage = page;
                this.galleryHasMore = page < data.pages;

                if (reset && keepScroll && targetPages > 1 && this.galleryHasMore) {
                    try {
                        for (let next = page + 1; next <= targetPages && this.galleryHasMore; next++) {
                            const more = await this.galleryTools.load(next, false, false);
                            if (id !== this.galleryRequestId) return;
                            if (more.images && more.images.length > 0) {
                                appendGalleryPage(this, more.images, false);
                                this.galleryCurrentPage = next;
                                this.galleryHasMore = next < more.pages;
                            } else {
                                this.galleryHasMore = false;
                                break;
                            }
                        }
                    } catch (moreError) {
                        if (moreError.name === 'AbortError' || id !== this.galleryRequestId) return;
                        console.error('Failed to restore gallery pages', moreError);
                    }
                }

                if (scroll !== null) this.galleryGrid.scrollTop = scroll;
                returnFocus?.();
                this.gallerySentinel.textContent = this.galleryHasMore ? t('galleryScrollMore') : t('galleryNoMore');
            } else {
                this.galleryHasMore = false;
                const empty = query ? 'gallerySearchEmpty' : galleryKeptOnly() ? 'galleryKeptEmpty' : 'galleryEmpty';
                this.gallerySentinel.textContent = reset ? t(empty) : t('galleryNoMore');
            }
        } catch (e) {
            if (e.name === 'AbortError' || id !== this.galleryRequestId) return;
            if (this.gallerySearchCount) this.gallerySearchCount.textContent = '';
            console.error('Failed to load gallery images', e);
            this.gallerySentinel.textContent = t('galleryLoadFailed');
        } finally {
            if (id === this.galleryRequestId) this.galleryLoading = false;
        }
    }




export function showGallerySelectMode(model) {
        this.gallerySelectModel = { ...model, ...modelPlace(this, model) };
        this.grid.style.display = 'none';
        this.detailPanel.style.display = 'none';
        this.galleryPanel.style.display = 'flex';
        this.galleryPanel.classList.add('is-cover-selecting');
        let banner = document.getElementById('anomalous-gallery-select-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'anomalous-gallery-select-banner';
            banner.style.background = '#28a745';
            banner.style.color = '#fff';
            banner.style.padding = '10px';
            banner.style.textAlign = 'center';
            banner.style.fontWeight = 'bold';
            banner.style.position = 'sticky';
            banner.style.top = '0';
            banner.style.zIndex = '1000';
            this.galleryPanel.insertBefore(banner, this.galleryPanel.firstChild);
        }
        banner.style.display = 'block';
        banner.replaceChildren();
        const bannerPrefix = document.createTextNode(t('gallerySelectingCoverPrefix'));
        const bannerModel = document.createElement('span');
        bannerModel.textContent = modelPlaceLabel(this.gallerySelectModel);
        bannerModel.style.overflowWrap = 'anywhere';
        bannerModel.style.color = '#ff0';
        const bannerSuffix = document.createTextNode(t('gallerySelectingCoverSuffix'));
        const cancelSelect = document.createElement('button');
        cancelSelect.id = 'anomalous-cancel-select';
        cancelSelect.textContent = t('galleryCancel');
        cancelSelect.style.marginLeft = '15px';
        cancelSelect.style.color = '#000';
        cancelSelect.style.background = '#fff';
        cancelSelect.style.border = 'none';
        cancelSelect.style.padding = '2px 8px';
        cancelSelect.style.borderRadius = '4px';
        cancelSelect.style.cursor = 'pointer';
        banner.append(bannerPrefix, bannerModel, bannerSuffix, cancelSelect);

        cancelSelect.onclick = () => {
            const tempModel = this.gallerySelectModel;
            this.gallerySelectModel = null;
            this.galleryPanel.classList.remove('is-cover-selecting');
            banner.style.display = 'none';
            this.galleryPanel.style.display = 'none';
            if (this.currentDetailModel) {
                this.detailPanel.style.display = 'flex';
            } else {
                this.grid.style.display = 'grid';
            }
            if (tempModel) {
                this.showEditModal(tempModel);
            }
        };

        if (!this.galleryLoaded) {
            this.loadGalleryImages(1, true);
        }
    }

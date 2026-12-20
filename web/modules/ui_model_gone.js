/**
 * Isolated 「不显示」 view state & cross-type chips for the Models page (ui_grid.js).
 * Snapshots normal search/tag/base/filter state on entry and restores it cleanly on exit.
 */
import { translate as t } from './locales_gallery.js';
import { typeLabel } from './model_type_labels.js';
import { showsHiddenItems } from './media_visibility.js';
import { customChoice, visibility } from './ui_visibility.js';
import { clearModelFilters } from './model_filter.js';
import { setGone } from './ui_gone_view.js';

function cloneFilter(state) {
    if (!state) return null;
    return {
        sort: state.sort || 'name',
        statuses: new Set(state.statuses || []),
        formats: new Set(state.formats || []),
        ratings: new Set(state.ratings || []),
    };
}

function restoreFilter(target, saved) {
    if (!target || !saved) return;
    target.sort = saved.sort || 'name';
    target.statuses = new Set(saved.statuses || []);
    target.formats = new Set(saved.formats || []);
    target.ratings = new Set(saved.ratings || []);
}

export function setModelGone(owner, on) {
    const next = Boolean(on);
    if (Boolean(owner.modelGone) === next) return;
    if (next) {
        owner._savedNormalModelsState = {
            modelQuery: owner.modelQuery || '',
            modelBase: owner.modelBase ?? null,
            modelTagSelection: new Set(owner.modelTagSelection || []),
            modelFilter: cloneFilter(owner.modelFilter),
        };
        owner.modelGone = true;
        owner.modelGoneGroup = null;
        owner.modelQuery = '';
        if (owner.modelSearchInput) owner.modelSearchInput.value = '';
        owner.modelBase = null;
        owner.modelTagSelection = new Set();
        clearModelFilters(owner.modelFilter);
    } else {
        owner.modelGone = false;
        owner.modelGoneGroup = null;
        const saved = owner._savedNormalModelsState;
        owner._savedNormalModelsState = null;
        if (saved) {
            owner.modelQuery = saved.modelQuery;
            if (owner.modelSearchInput) owner.modelSearchInput.value = saved.modelQuery;
            owner.modelBase = saved.modelBase;
            owner.modelTagSelection = saved.modelTagSelection;
            restoreFilter(owner.modelFilter, saved.modelFilter);
        }
    }
}

export function hiddenAdjustedCount(rawCount, hiddenCount = 0) {
    const raw = Number(rawCount) || 0;
    if (showsHiddenItems(visibility(), customChoice())) return raw;
    return Math.max(0, raw - (Number(hiddenCount) || 0));
}

export function renderGoneTypeChips(owner, total, byGroup = {}) {
    const entries = Object.entries(byGroup || {}).filter(([, count]) => count > 0);
    if (!entries.length) return null;
    const bar = document.createElement('div');
    bar.className = 'anomalous-model-types amb-gone-types';
    bar.setAttribute('role', 'toolbar');
    const groups = owner.foldersData || [];
    const active = owner.modelGoneGroup && byGroup[owner.modelGoneGroup] ? owner.modelGoneGroup : null;
    owner.modelGoneGroup = active;
    const makeChip = (groupId, label, count) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'anomalous-model-type-chip';
        const isOn = groupId === active;
        chip.classList.toggle('is-active', isOn);
        chip.setAttribute('aria-pressed', String(isOn));
        const name = document.createElement('span');
        name.textContent = label;
        const num = document.createElement('span');
        num.className = 'anomalous-model-type-count';
        num.textContent = String(count);
        chip.append(name, num);
        chip.onclick = () => {
            if (owner.modelGoneGroup === groupId) return;
            owner.modelGoneGroup = groupId;
            void owner.loadModels();
        };
        bar.appendChild(chip);
    };
    makeChip(null, t('goneBannerAllTypes'), total);
    for (const [groupId, count] of entries) {
        const group = groups.find(item => item.group_id === groupId);
        makeChip(groupId, group ? typeLabel(group) : groupId, count);
    }
    return bar;
}

export async function refreshFolderHiddenCounts(owner) {
    try {
        const res = await fetch('/anomalous/folders');
        if (!res.ok) return;
        const data = await res.json();
        owner.foldersData = data.folders || [];
        owner._hiddenModelsTotal = Number(data.hidden_total) || 0;
        if (!owner.modelGone && visibility() !== 'sfw') {
            setGone(owner, 'models', {
                count: owner._hiddenModelsTotal,
                on: false,
                toggle: () => {
                    setModelGone(owner, true);
                    void owner.loadModels();
                },
            });
        }
        owner.renderSidebar?.();
    } catch { /* keep previous counts */ }
}

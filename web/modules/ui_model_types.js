/**
 * The models page's bars, first in the grid. The tab bar: All models (the cards), Tidy (with how
 * many things it found; models in the wrong folder and identical copies, `owner.modelView ===
 * 'tidy'`, ui_model_tidy.js) and Sources (where each model is downloaded, `'sources'`,
 * ui_model_sources.js), with the page-level Scan (ui_scan_page.js) and Import (ui_model_import.js)
 * buttons aligned at its right end outside the tablist. Under All models, the type bar: one chip per models folder
 * (Checkpoint, LoRA, …) with its model count — a chip lists that whole folder, subfolders
 * included; a folder picked in the list narrows the grid to that folder alone, shown as a
 * crumb whose ✕ leads back to the whole type. What the bar's caller adds (ui_model_type_tools.js:
 * ⚙ and a right-click menu) sits at its end; types seldom used fold away there. Then the base
 * model bar, one chip per base model family the listed models have (`owner.modelBase`, null =
 * all; model_bases.js), shown when there are two or more.
 *
 * `owner.modelScope` is what the grid lists: `{type, path_idx}` for a chip, plus
 * `subfolder` for a list folder. `currentType/PathIdx/Subfolder` stay "where the model at
 * hand lives", which the editor, the scanner and "add to canvas" read (see focusModel).
 */

import { translate as t } from './locales.js';
import { scanIcon } from './scan_icons.js';
import { SCAN_ICON } from './scan_runner.js';
import { pickModelFiles } from './ui_model_import.js';
import { showModelTidy } from './ui_model_tidy.js';
import { tidyCount } from './model_placement.js';
import {
    DEFAULT_TYPE_ORDER, findModelGroup, groupModelCount, isCommonModelType, sameGroup, typeLabel, typeOrderRank,
} from './model_type_labels.js';
import { hiddenAdjustedCount, setModelGone } from './ui_model_gone.js';

export { DEFAULT_TYPE_ORDER, findModelGroup, groupModelCount, isCommonModelType, sameGroup, typeLabel, typeOrderRank };

const SCOPE_KEY = 'anomalous_model_scope';

function readSaved() {
    try {
        return JSON.parse(localStorage.getItem(SCOPE_KEY) || 'null');
    } catch {
        return null;
    }
}

function showType(owner, group) {
    owner.modelScope = group.group_id
        ? { group_id: group.group_id, type: group.type, path_idx: group.path_idx }
        : { type: group.type, path_idx: group.path_idx };
    owner.currentType = group.type;
    owner.currentPathIdx = group.path_idx;
    owner.currentSubfolder = '/';
    try {
        localStorage.setItem(SCOPE_KEY, JSON.stringify(owner.modelScope));
    } catch { /* remembering the chip is a convenience */ }
}

export function openType(owner, group) {
    owner.modelView = '';
    owner.modelBase = null; // another type has other base models
    showType(owner, group);
    owner.renderSidebar();
    owner.loadModels();
}

/** After the folders load: keeps a scope whose group still exists, else the remembered chip or the first with models. */
export function settleModelScope(owner) {
    const groups = owner.foldersData || [];
    if (!groups.length) return;
    const current = owner.firstLoadDone && groups.find(group => sameGroup(group, owner.modelScope));
    if (current) {
        const scope = owner.modelScope;
        const root = current.roots?.find(item => item.type === scope.type && item.path_idx === scope.path_idx);
        if ((scope.rootOnly || scope.subfolder) && current.roots && (!root || (scope.subfolder && !root.folders?.[scope.subfolder]))) {
            showType(owner, current);
        } else if (current.group_id && !scope.group_id) scope.group_id = current.group_id;
        return;
    }
    owner.firstLoadDone = true;
    const saved = readSaved();
    const group = groups.find(item => sameGroup(item, saved) && groupModelCount(item) > 0)
        || groups.find(item => item.type === saved?.type && groupModelCount(item) > 0)
        || groups.find(item => groupModelCount(item) > 0)
        || groups[0];
    showType(owner, group);
}

/** Where the grid's models come from. */
export function modelListUrl(owner) {
    const scope = owner.modelScope;
    if (scope && !scope.subfolder && !scope.rootOnly) {
        if (scope.group_id) {
            return `/anomalous/type_models?${new URLSearchParams({ group: scope.group_id })}`;
        }
        return `/anomalous/type_models?${new URLSearchParams({ type: scope.type, path_idx: scope.path_idx })}`;
    }
    if (scope?.rootOnly) {
        return `/anomalous/type_models?${new URLSearchParams({ type: scope.type, path_idx: scope.path_idx })}`;
    }
    const params = scope
        ? { type: scope.type, path_idx: scope.path_idx, subfolder: scope.subfolder }
        : { type: owner.currentType, path_idx: owner.currentPathIdx, subfolder: owner.currentSubfolder };
    return `/anomalous/models?${new URLSearchParams(params)}`;
}

/** A card's model becomes the model at hand: the editor, the scanner and "add to canvas" read its folder. */
export function focusModel(owner, model) {
    owner.currentType = model.type || owner.currentType;
    owner.currentPathIdx = model.path_idx ?? owner.currentPathIdx;
    owner.currentSubfolder = '/' + String(model.subfolder || '').replace(/^\/+/, '');
}

function crumbText(scope) {
    if (scope.rootOnly) return scope.rootLabel || typeLabel({ type: scope.type });
    const leaf = scope.subfolder === '/'
        ? t('modelTypesRoot')
        : scope.subfolder.split('/').filter(Boolean).pop();
    return scope.rootLabel ? `${scope.rootLabel} / ${leaf}` : leaf;
}

/**
 * The chip bar, the grid's first child (it spans the whole row). `listed`: models the grid just got.
 * `menu(event, group)`: a chip's right-click; `tail`: elements put after the chips.
 */
export function renderTypeBar(owner, listed, { menu = null, tail = [] } = {}) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-model-types';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', t('modelTypesLabel'));
    const scope = owner.modelScope;
    const groups = owner.foldersData || [];
    for (const group of groups) {
        const active = sameGroup(group, scope);
        const whole = active && !scope.subfolder && !scope.rootOnly;
        // The folder counts date from the last folder load; the listed type counts what it shows.
        const count = whole ? listed : hiddenAdjustedCount(groupModelCount(group), group.hidden_count || 0);
        if (!count && !active) continue;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'anomalous-model-type-chip';
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', String(whole));
        const name = document.createElement('span');
        name.textContent = typeLabel(group);
        const number = document.createElement('span');
        number.className = 'anomalous-model-type-count';
        number.textContent = String(count);
        chip.append(name, number);
        chip.onclick = () => { if (!whole) openType(owner, group); };
        if (menu) chip.oncontextmenu = (event) => {
            event.preventDefault();
            menu(event, group);
        };
        bar.appendChild(chip);
    }
    const group = (scope?.subfolder || scope?.rootOnly) && groups.find(item => sameGroup(item, scope));
    if (group) {
        const crumb = document.createElement('button');
        crumb.type = 'button';
        crumb.className = 'anomalous-model-type-crumb';
        crumb.title = t('modelTypesCrumbHint', { type: typeLabel(group) });
        const name = document.createElement('span');
        name.textContent = crumbText(scope);
        const close = document.createElement('span');
        close.className = 'anomalous-model-type-crumb-x';
        close.textContent = '✕';
        crumb.append(name, close);
        crumb.onclick = () => openType(owner, group);
        bar.appendChild(crumb);
    }
    bar.append(...tail);
    return bar;
}

/** The page's tabs (All models, Tidy with its count, Sources) plus the right-aligned Scan and Import. */
export function renderModelTabs(owner) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-model-tabs';
    const list = document.createElement('div');
    list.className = 'anomalous-model-tabs-list';
    list.setAttribute('role', 'tablist');
    const current = ['tidy', 'sources'].includes(owner.modelView) ? owner.modelView : '';
    const tabs = [
        ['', 'modelTabAll', () => { owner.modelView = ''; setModelGone(owner, false); owner.loadModels(); }],
        ['tidy', 'tidyChip', () => showModelTidy(owner)],
        ['sources', 'toolModelSourcesShort', () => owner.showModelSources('library')],
    ];
    for (const [view, labelKey, open] of tabs) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'anomalous-model-tab';
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', String(view === current));
        const name = document.createElement('span');
        name.textContent = t(labelKey);
        tab.append(name);
        tab.onclick = () => { if (view !== current || (view === '' && owner.modelGone)) open(); };
        if (view === 'tidy') {
            tab.title = t('tidyChipTitle');
            tidyCount().then(count => {
                if (!count || !tab.isConnected) return;
                const number = document.createElement('span');
                number.className = 'anomalous-model-tab-count';
                number.textContent = String(count);
                tab.append(number);
            });
        }
        list.appendChild(tab);
    }
    const scan = document.createElement('button');
    scan.type = 'button';
    scan.id = 'anomalous-scan-btn';
    scan.className = 'anomalous-model-type-chip anomalous-model-tabs-scan';
    scan.classList.toggle('is-scanning', owner.isScanning());
    scan.innerHTML = SCAN_ICON; // static markup only
    scan.append(Object.assign(document.createElement('span'), { textContent: t('sidebarScan') }));
    scan.title = t('modelsScanTip');
    scan.onclick = () => owner.openScanPage();
    const importer = document.createElement('button');
    importer.type = 'button';
    importer.className = 'anomalous-model-type-chip anomalous-model-tabs-import';
    importer.textContent = t('importChip');
    importer.title = t('importChipTitle');
    importer.onclick = () => pickModelFiles(owner);
    bar.append(list, scan, importer);
    return bar;
}

/** The base model chips for `counts` ([[family, n]], model_bases.countBases); null when fewer than two. */
export function renderBaseBar(owner, counts) {
    if (counts.length < 2) return null;
    const total = counts.reduce((sum, [, count]) => sum + count, 0);
    const bar = document.createElement('div');
    bar.className = 'anomalous-model-bases';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', t('modelBasesLabel'));
    const lead = scanIcon('layers', 'anomalous-model-bar-lead');
    lead.title = t('modelBasesLabel');
    bar.appendChild(lead);
    const current = counts.some(([family]) => family === owner.modelBase) ? owner.modelBase : null;
    for (const [family, count] of [[null, total], ...counts]) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'anomalous-model-base-chip';
        chip.setAttribute('aria-pressed', String(family === current));
        const name = document.createElement('span');
        name.textContent = family === null ? t('modelBasesAll') : family || t('modelBasesUnknown');
        const number = document.createElement('span');
        number.className = 'anomalous-model-type-count';
        number.textContent = String(count);
        chip.append(name, number);
        chip.onclick = () => {
            if (family === current) return;
            owner.modelBase = family;
            owner.loadModels();
        };
        bar.appendChild(chip);
    }
    return bar;
}

/**
 * The models page's two bars, first in the grid (its views are tabs in the header, ui_model_tabs.js).
 * The type bar: one chip per models folder people browse (Checkpoint, LoRA, …) with its model count,
 * the seldom browsed ones (VAE, CLIP, …) under one 「其他」 button; a chip lists that whole folder,
 * subfolders included. A folder picked in the list narrows the grid to that folder alone, shown as a
 * crumb whose ✕ leads back to the whole type. Scan (ui_scan_page.js) and Import (ui_model_import.js)
 * sit at its end. Then the base model bar, one chip per base model family the listed models have
 * (`owner.modelBase`, null = all; model_bases.js), shown when there are two or more.
 *
 * `owner.modelScope` is what the grid lists: `{type, path_idx}` for a chip, plus
 * `subfolder` for a list folder. `currentType/PathIdx/Subfolder` stay "where the model at
 * hand lives", which the editor, the scanner and "add to canvas" read (see focusModel).
 */

import { translate as t } from './locales.js';
import { scanIcon } from './scan_icons.js';
import { SCAN_ICON } from './scan_runner.js';
import { pickModelFiles } from './ui_model_import.js';
import { openActionMenu } from './action_menu.js';
import {
    DEFAULT_TYPE_ORDER, findModelGroup, groupModelCount, isBrowsedType, isCommonModelType, sameGroup, typeLabel, typeOrderRank,
} from './model_type_labels.js';
import { hiddenAdjustedCount } from './ui_model_gone.js';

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

function typeChip(label, count, active) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'anomalous-model-type-chip';
    chip.classList.toggle('is-active', active);
    const name = document.createElement('span');
    name.textContent = label;
    const number = document.createElement('span');
    number.className = 'anomalous-model-type-count';
    number.textContent = String(count);
    chip.append(name, number);
    return chip;
}

/**
 * 「其他 n ▾」: the types without a chip, and what `more` adds. Wearing the name of the one listed now.
 * A single such type is a chip like the rest, so without two of them only `more` is behind it.
 */
function othersButton(owner, others, more) {
    const shown = others.find(item => item.active);
    const total = others.reduce((sum, item) => sum + item.count, 0);
    const button = shown ? typeChip(typeLabel(shown.group), shown.count, true)
        : typeChip(t('modelTypesOther'), total || '', false);
    button.classList.add('anomalous-model-types-more');
    button.title = t('modelTypesOtherTip');
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.append(scanIcon('down'));
    button.onclick = () => {
        button.setAttribute('aria-expanded', 'true');
        openActionMenu(button, [
            ...others.map(({ group, count, active }) => ({
                icon: String(count), label: typeLabel(group) + (active ? ' ✓' : ''), run: () => openType(owner, group),
            })),
            ...(others.length ? [{ type: 'separator' }] : []),
            ...more,
        ], { onClose: () => button.setAttribute('aria-expanded', 'false') });
    };
    return button;
}

/** Scan and Import, at the end of the type bar. */
function pageActions(owner) {
    const scan = document.createElement('button');
    scan.type = 'button';
    scan.id = 'anomalous-scan-btn';
    scan.className = 'anomalous-model-type-chip anomalous-model-scan';
    scan.classList.toggle('is-scanning', owner.isScanning());
    scan.innerHTML = SCAN_ICON; // static markup only
    scan.append(Object.assign(document.createElement('span'), { textContent: t('sidebarScan') }));
    scan.title = t('modelsScanTip');
    scan.onclick = () => owner.openScanPage();
    const importer = document.createElement('button');
    importer.type = 'button';
    importer.className = 'anomalous-model-type-chip anomalous-model-import';
    importer.textContent = t('importChip');
    importer.title = t('importChipTitle');
    importer.onclick = () => pickModelFiles(owner);
    const actions = document.createElement('div');
    actions.className = 'anomalous-model-actions';
    actions.append(scan, importer);
    return actions;
}

/**
 * The type bar, the grid's first child (it spans the whole row). `listed`: models the grid just got.
 * `menu(event, group)`: a chip's right-click; `more`: menu entries under 「其他」 after its types.
 */
export function renderTypeBar(owner, listed, { menu = null, more = [] } = {}) {
    const bar = document.createElement('div');
    bar.className = 'anomalous-model-types';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', t('modelTypesLabel'));
    const scope = owner.modelScope;
    const groups = owner.foldersData || [];
    const types = groups.map(group => {
        const active = sameGroup(group, scope);
        const whole = active && !scope.subfolder && !scope.rootOnly;
        // The folder counts date from the last folder load; the listed type counts what it shows.
        const count = whole ? listed : hiddenAdjustedCount(groupModelCount(group), group.hidden_count || 0);
        return { group, active, whole, count };
    }).filter(item => item.count || item.active);
    const seldom = types.filter(item => !isBrowsedType(item.group));
    const others = seldom.length > 1 ? seldom : [];
    for (const { group, active, whole, count } of types.filter(item => !others.includes(item))) {
        const chip = typeChip(typeLabel(group), count, active);
        chip.setAttribute('aria-pressed', String(whole));
        chip.onclick = () => { if (!whole) openType(owner, group); };
        if (menu) chip.oncontextmenu = (event) => {
            event.preventDefault();
            menu(event, group);
        };
        bar.appendChild(chip);
    }
    if (others.length || more.length) bar.appendChild(othersButton(owner, others, more));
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
    bar.append(pageActions(owner));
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

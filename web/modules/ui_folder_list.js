/**
 * The models page's folder column: the folders of the type the chips show, not every type. Its
 * heading names the type with 📂 Open (Explorer opens the type's folder); then All (the whole
 * type), the subfolders as a tree whose numbers count their subfolders too (▸ folds one away for
 * this session; the ones with nothing in them wait behind a line at the end), and "In the top folder" for models lying directly in the
 * type's folder when it has subfolders. The listed folder is highlighted; a subfolder's 📂
 * shows on hover.
 */

import { translate as t } from './locales.js';
import { groupModelCount, openType, sameGroup, typeLabel } from './ui_model_types.js';
import { hiddenAdjustedCount } from './ui_model_gone.js';
import { openModelFolder } from './model_location.js';
import { el } from './ui_dom.js';

function openButton(where, label = '') {
    const button = el('button', 'anomalous-folder-open', `📂${label ? ` ${label}` : ''}`);
    button.type = 'button';
    button.title = t('folderOpenHint');
    button.onclick = (event) => {
        event.stopPropagation();
        openModelFolder(where);
    };
    return button;
}

function listFolder(owner, group, root, subfolder, rootLabel = '') {
    owner.modelScope = {
        ...(group.group_id ? { group_id: group.group_id } : {}),
        type: root.type,
        path_idx: root.path_idx,
        subfolder,
        ...(rootLabel ? { rootLabel } : {}),
    };
    owner.modelView = '';
    owner.currentType = root.type;
    owner.currentPathIdx = root.path_idx;
    owner.currentSubfolder = subfolder;
    owner.hideAllPanels();
    owner.grid.style.display = 'grid';
    owner.renderSidebar();
    owner.loadModels();
}

function listRoot(owner, group, root, rootLabel) {
    owner.modelScope = {
        ...(group.group_id ? { group_id: group.group_id } : {}),
        type: root.type,
        path_idx: root.path_idx,
        rootOnly: true,
        rootLabel,
    };
    owner.modelView = '';
    owner.currentType = root.type;
    owner.currentPathIdx = root.path_idx;
    owner.currentSubfolder = '/';
    owner.hideAllPanels();
    owner.grid.style.display = 'grid';
    owner.renderSidebar();
    owner.loadModels();
}

function treeCount(folders, path) {
    const paths = Object.keys(folders || {});
    return paths
        .filter(item => path === '/' || item === path || item.startsWith(`${path}/`))
        .reduce((sum, item) => sum + hiddenAdjustedCount(folders[item]?.model_count || 0, folders[item]?.hidden_count || 0), 0);
}

function rootDisplayNames(roots) {
    const labels = roots.map(root => {
        const name = root.label || root.type;
        return root.drive && name !== root.drive ? [root.drive, name].join(' · ') : name;
    });
    const detailed = labels.map((label, i) => {
        const { drive, parent, type, label: name } = roots[i];
        if (labels.indexOf(label) === labels.lastIndexOf(label) || !parent) return label;
        return [drive, [parent, name || type].join('/')].filter(Boolean).join(' · ');
    });
    return detailed.map((label, i) => detailed.indexOf(label) === detailed.lastIndexOf(label)
        ? label : '(' + (i + 1) + ') ' + label);
}

export function renderFolderColumn(owner) {
    const box = el('div', 'anomalous-folder-column');
    const scope = owner.modelScope;
    const group = (owner.foldersData || []).find(item => sameGroup(item, scope));
    if (!group) return box;

    const allRoots = Array.isArray(group.roots) && group.roots.length
        ? group.roots
        : [{ type: group.type, path_idx: group.path_idx, label: group.label || group.type, parent: '', folders: group.folders || {} }];
    const nonEmpty = allRoots.filter(root => treeCount(root.folders, '/') > 0);
    const activeRoots = nonEmpty.length > 1 ? nonEmpty : [nonEmpty[0] || allRoots[0]];
    const multiRoot = activeRoots.length > 1;
    const labels = multiRoot ? rootDisplayNames(activeRoots) : [''];
    const folded = owner.collapsedFolders;
    const sameRoot = root => scope?.type === root.type && scope?.path_idx === root.path_idx;

    const row = ({ label, number, depth, active, onPick, where, toggle, extraClass = '' }) => {
        const item = el('div', `anomalous-folder-item${extraClass ? ` ${extraClass}` : ''}`);
        item.style.paddingLeft = `${12 + depth * 14}px`;
        item.classList.toggle('active', active);
        item.classList.toggle('is-empty', !number);
        if (active) item.setAttribute('aria-current', 'true');
        const fold = el('span', 'anomalous-folder-toggle', toggle ? (folded.has(toggle) ? '▸' : '▾') : '');
        if (toggle) {
            fold.onclick = (event) => {
                event.stopPropagation();
                if (folded.has(toggle)) folded.delete(toggle);
                else folded.add(toggle);
                owner.renderSidebar();
            };
        }
        const name = el('span', 'anomalous-folder-name', label);
        name.title = label;
        item.append(fold, name, el('span', 'anomalous-folder-count', String(number)));
        if (where) item.append(openButton(where));
        item.onclick = onPick;
        return item;
    };

    const primary = activeRoots.find(sameRoot) || activeRoots[0];
    const head = el('div', 'anomalous-folder-head');
    head.append(
        el('span', 'anomalous-folder-head-name', typeLabel(group)),
        openButton({ type: primary.type, path_idx: primary.path_idx, subfolder: '/' }, t('folderOpen')),
    );
    box.append(head, row({
        label: t('folderAll'),
        number: hiddenAdjustedCount(groupModelCount(group), group.hidden_count || 0),
        depth: 0,
        active: !scope?.subfolder && !scope?.rootOnly,
        onPick: () => openType(owner, group),
    }));

    let empty = 0;
    activeRoots.forEach((root, rootIndex) => {
        const folders = root.folders || {};
        const paths = Object.keys(folders);
        const all = paths.filter(path => path !== '/').sort((a, b) => a.localeCompare(b));
        const used = all.filter(path => treeCount(folders, path) || (sameRoot(root) && scope?.subfolder === path));
        empty += all.length - used.length;
        const subfolders = owner.showsEmptyFolders ? all : used;
        const rootLabel = labels[rootIndex];
        const rootKey = `${group.group_id || group.type}:${root.type}:${root.path_idx}`;
        const where = subfolder => ({ type: root.type, path_idx: root.path_idx, subfolder });
        const baseDepth = multiRoot ? 1 : 0;

        if (multiRoot) {
            const rootFoldKey = `${rootKey}/__root__`;
            box.append(row({
                label: rootLabel,
                number: treeCount(folders, '/'),
                depth: 0,
                active: Boolean(scope?.rootOnly) && sameRoot(root),
                where: where('/'),
                toggle: subfolders.length ? rootFoldKey : '',
                extraClass: 'is-root-group',
                onPick: () => listRoot(owner, group, root, rootLabel),
            }));
            if (folded.has(rootFoldKey)) return;
        }

        for (const path of subfolders) {
            const parts = path.split('/').filter(Boolean);
            const hidden = parts.slice(0, -1).some((_, index) => folded.has(`${rootKey}/${parts.slice(0, index + 1).join('/')}`));
            if (hidden) continue;
            const hasChildren = subfolders.some(item => item.startsWith(`${path}/`));
            box.append(row({
                label: folders[path].name,
                number: treeCount(folders, path),
                depth: baseDepth + parts.length,
                where: where(path),
                active: sameRoot(root) && scope?.subfolder === path,
                toggle: hasChildren ? `${rootKey}${path}` : '',
                onPick: () => listFolder(owner, group, root, path, rootLabel),
            }));
        }
        if (subfolders.length && folders['/']?.model_count) {
            box.append(row({
                label: t('folderTopOnly'),
                number: hiddenAdjustedCount(folders['/'].model_count, folders['/'].hidden_count || 0),
                depth: baseDepth,
                where: where('/'),
                active: sameRoot(root) && scope?.subfolder === '/',
                onPick: () => listFolder(owner, group, root, '/', rootLabel),
            }));
        }
    });
    if (empty) {
        const toggle = el('button', 'anomalous-folder-empties', t(owner.showsEmptyFolders ? 'folderEmptyHide' : 'folderEmptyShow', { n: empty }));
        toggle.type = 'button';
        toggle.onclick = () => {
            owner.showsEmptyFolders = !owner.showsEmptyFolders;
            owner.renderSidebar();
        };
        box.append(toggle);
    }
    return box;
}

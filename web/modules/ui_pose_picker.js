/**
 * The pose library in the AMB shell, the dock or the AI block picker's window. Three states: browse (a quiet
 * grid to search, filter and drag from), preview (one pose, still, beside the grid or as a sheet when narrow)
 * and edit (a focused editor in place of both). Drafts live as long as this window.
 */
import { openActionMenu } from './action_menu.js';
import { resolveLocale, translate as t } from './locales.js';
import { exportPose, portablePose } from './pose_exchange.js';
import { aiWindow } from './ui_ai_connect.js';
import { icon } from './ui_ai_icons.js';
import { anomalousConfirm } from './ui_dialog.js';
import { createViewScope } from './ui_lifecycle.js';
import { bindPoseDrag } from './pose_drop.js';
import { escapeTakenAbove, poseCanvasActions } from './ui_pose_actions.js';
import { poseEditor } from './ui_pose_editor.js';
import { poseImport } from './ui_pose_import.js';
import { poseModels } from './ui_pose_models.js';
import { posePreview } from './ui_pose_preview.js';
import { poseSizeChoice } from './ui_pose_size.js';
import {
    POSE_CATEGORIES, canvasTarget, deletePose, listPoses, poseDetail, previewSize, previewUrl, sizeForAspect, thumbSize, watchPoseCanvas,
} from './pose_library.js';

const dimensions = pose => pose.width && pose.height ? previewSize(pose.width, pose.height) : thumbSize(pose.aspect);
const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

export function openPosePicker(owner, host = null) {
    const scope = createViewScope();
    const state = { items: [], category: 'all', selected: null, mode: 'browse' };
    const drafts = new Map(), details = new Map(), framing = new Map();
    const body = el('div', 'anomalous-pose-picker');
    body.tabIndex = -1;

    const searchBox = el('label', 'anomalous-pose-search-box');
    const search = el('input', 'anomalous-pose-search');
    Object.assign(search, { type: 'search', placeholder: t('poseSearch'), autocomplete: 'off' });
    search.setAttribute('aria-label', t('poseSearch'));
    searchBox.append(icon('search', 15), search);
    const chips = el('div', 'anomalous-pose-chips');
    const models = poseModels(owner, scope);
    const importButton = el('button', 'anomalous-pose-bar-button anomalous-pose-import');
    importButton.type = 'button';
    importButton.append(icon('plus', 15), el('span', 'anomalous-pose-bar-word', t('poseImport')));
    importButton.title = t('poseImportHint');
    importButton.setAttribute('aria-label', t('poseImport'));
    const bar = el('div', 'anomalous-pose-bar');
    const tools = el('div', 'anomalous-pose-bar-tools');
    tools.append(importButton, models.button);
    bar.append(searchBox, chips, tools);
    const grid = el('div', 'anomalous-pose-grid');
    grid.setAttribute('role', 'list');
    grid.setAttribute('aria-label', t('posePickerTitle'));
    const side = el('div', 'anomalous-pose-side');
    const main = el('div', 'anomalous-pose-main');
    main.append(grid, side);
    const studio = el('div', 'anomalous-pose-studio');
    body.append(bar, main, studio);

    let closeWindow;
    const finish = () => {
        if (host?.closest('.anomalous-docked')) return;
        closeWindow();
        owner?.close?.();
    };
    /** A pose's own framing: its saved size, a picture's pixels, else its aspect's default. */
    const sizeOf = id => {
        const item = state.items.find(entry => entry.id === id);
        return framing.get(id) || (item?.width && item?.height ? [item.width, item.height] : sizeForAspect(item?.aspect));
    };
    const size = poseSizeChoice(scope, () => { preview.refit(); editor.refit(); });
    const actions = poseCanvasActions({
        owner, scope, root: body, finish,
        params: () => state.mode === 'edit' ? editor.params() : state.mode === 'preview' ? preview.params() : null,
        title: () => words(state.selected?.title),
        say: (text, tone) => (state.mode === 'edit' ? editor : preview).say(text, tone),
        showLack: family => models.show(family),
    });
    const preview = posePreview(side, { drafts, size, sizeOf, actions, onEdit: () => void edit(), onClose: () => closePreview(), onDelete: remove });
    const editor = poseEditor(studio, {
        scope, drafts, size, sizeOf, actions,
        onSaved, onLeave: () => leaveEditor(), onDraft: id => mark(grid.querySelector(`.anomalous-pose-pick[data-id="${CSS.escape(id)}"]`)),
    });

    if (host) {
        host.style.display = 'flex';
        host.replaceChildren(body);
        body.classList.add('is-pose-picker');
        closeWindow = () => {
            scope.dispose();
            body.remove();
            host.style.display = 'none';
            owner.closePosePage = null;
        };
    } else {
        closeWindow = aiWindow(t('posePickerTitle'), body, () => scope.dispose());
        body.closest('.anomalous-ai-connect-dialog')?.classList.add('is-pose-picker');
    }

    function setMode(mode) {
        state.mode = mode;
        body.classList.toggle('is-previewing', mode === 'preview');
        body.classList.toggle('is-editing', mode === 'edit');
        if (mode !== 'edit') studio.replaceChildren();
        if (mode === 'browse') side.replaceChildren();
    }
    const cardOf = id => grid.querySelector(`.anomalous-pose-pick[data-id="${CSS.escape(id)}"]`);
    function press(id) {
        for (const node of grid.querySelectorAll('.anomalous-pose-pick')) node.setAttribute('aria-pressed', String(node.dataset.id === id));
    }

    let request = 0;
    async function detail(item) {
        if (details.has(item.id)) return details.get(item.id);
        const data = await poseDetail(item.id, scope.signal);
        const own = data.view?.width && data.view?.height ? [data.view.width, data.view.height]
            : item.width && item.height ? [item.width, item.height] : sizeForAspect(data.aspect);
        framing.set(item.id, own);
        details.set(item.id, data);
        return data;
    }
    /** Preview `item`, or edit it straight away with `then === 'edit'`. */
    async function select(item, then = 'preview') {
        const id = ++request;
        state.selected = item;
        press(item.id);
        try {
            const data = await detail(item);
            if (id !== request || scope.signal.aborted) return;
            setMode('preview');
            preview.open(item, data);
            if (then === 'edit') void edit();
            else cardOf(item.id)?.scrollIntoView({ block: 'nearest' });
        } catch (error) {
            if (id !== request || scope.signal.aborted) return;
            setMode('preview');
            side.replaceChildren(el('p', 'anomalous-pose-empty', t('poseFailed', { error: error.message })));
        }
    }
    function closePreview() {
        if (actions.busy) return;
        const id = state.selected?.id;
        request++;
        state.selected = null;
        press(null);
        setMode('browse');
        if (id) cardOf(id)?.focus({ preventScroll: true });
    }
    async function edit() {
        const item = state.selected;
        if (!item || actions.busy) return;
        const data = await detail(item);
        if (scope.signal.aborted || state.selected !== item) return;
        setMode('edit');
        editor.open(data);
    }
    function leaveEditor() {
        const item = state.selected;
        setMode('preview');
        if (item && details.has(item.id)) preview.open(item, details.get(item.id));
        cardOf(item?.id || '')?.focus({ preventScroll: true });
    }
    /** After a save: an update stays in the editor on the new revision, a new copy opens in the editor. */
    async function onSaved(saved, updated) {
        details.delete(saved.id);
        framing.delete(saved.id);
        if (!updated) {
            search.value = '';
            state.category = 'custom';
            return reload(saved.id, 'edit');
        }
        const item = state.items.find(entry => entry.id === saved.id);
        if (!item) return reload(saved.id, 'edit');
        Object.assign(item, { width: saved.width, height: saved.height, revision: saved.revision });
        drawGrid();
        press(item.id);
        const data = await detail(item);
        if (scope.signal.aborted || state.selected !== item) return;
        editor.open(data);
        editor.say(t('poseUpdated'), 'ok');
    }

    async function remove(item) {
        const ok = await anomalousConfirm(t('poseDeleteConfirm', { name: words(item.title) }), t('poseDeleteTitle'), { okLabel: t('poseDelete') });
        if (!ok || scope.signal.aborted) return;
        try {
            await deletePose(item.id);
            drafts.delete(item.id);
            details.delete(item.id);
            if (state.selected?.id === item.id) closePreview();
            await reload();
        } catch (error) {
            preview.say(t('poseDeleteFailed', { error: error.message }), 'bad');
        }
    }

    /** What a drag from a card places: its draft, else the pose itself, at the chosen size. */
    function cardParams(item) {
        if (actions.busy) return null;
        const kept = drafts.get(item.id)?.pose;
        const [width, height] = size.resolve(sizeOf(item.id));
        if (!kept) return { id: item.id, width, height };
        const view = { ...kept.view, width, height };
        return { id: item.id, ...view, ...(kept.editable ? { draft: portablePose({ ...kept, view }) } : {}) };
    }

    function mark(pick) {
        if (!pick) return;
        const preview = drafts.get(pick.dataset.id)?.preview;
        const frame = pick.querySelector('.anomalous-pose-frame');
        frame.querySelector('.anomalous-pose-draft')?.remove();
        if (preview) frame.append(preview);
        pick.classList.toggle('is-draft', Boolean(preview));
        pick.querySelector('.anomalous-pose-badge.is-draft').hidden = !preview;
    }

    function cardMenu(event, item) {
        event.preventDefault();
        const entries = [{ icon: '◫', label: t('posePreview'), run: () => void select(item) },
            { icon: '✎', label: t(item.editable ? 'poseEdit' : 'poseAdjustPicture'), run: () => void select(item, 'edit') }];
        if (item.editable) entries.push({ icon: '⤓', label: t('poseExport'), run: async () => {
            const data = await detail(item);
            exportPose(drafts.get(item.id)?.pose || data, words(item.title));
        } });
        if (item.category === 'custom') entries.push({ icon: '🗑', label: t('poseDelete'), danger: true, run: () => void remove(item) });
        openActionMenu(event, entries);
    }

    function card(item) {
        const node = el('div', 'anomalous-pose-card');
        node.setAttribute('role', 'listitem');
        const pick = el('button', 'anomalous-pose-pick');
        pick.type = 'button';
        pick.dataset.id = item.id;
        pick.setAttribute('aria-pressed', String(state.selected?.id === item.id));
        pick.onclick = () => state.selected?.id === item.id && state.mode === 'preview' ? closePreview() : void select(item);
        pick.ondblclick = () => void select(item, 'edit');
        pick.oncontextmenu = event => cardMenu(event, item);
        const frame = el('span', 'anomalous-pose-frame');
        const [w, h] = dimensions(item);
        const img = el('img', 'anomalous-pose-thumb');
        Object.assign(img, { alt: '', loading: 'lazy', decoding: 'async', width: w, height: h,
            src: previewUrl(item.id, w, h) + (item.revision ? '&rev=' + item.revision : '') });
        img.draggable = false;
        frame.append(img);
        const label = el('span', 'anomalous-pose-card-words');
        label.append(el('span', 'anomalous-pose-card-title', words(item.title)));
        if (!item.editable) label.append(el('span', 'anomalous-pose-badge', 'PNG'));
        const badge = el('span', 'anomalous-pose-badge is-draft', t('poseDraft'));
        badge.hidden = true;
        label.append(badge);
        pick.title = [words(item.desc) || words(item.title), t('poseDropHint')].join('\n');
        pick.append(frame, label);
        bindPoseDrag(pick, owner, scope, () => cardParams(item), actions.place);
        mark(pick);
        node.append(pick);
        return node;
    }

    let skipped = 0;
    function drawGrid() {
        const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const shown = state.items.filter(item => {
            if (state.category !== 'all' && item.category !== state.category) return false;
            const text = [item.id, item.title?.zh, item.title?.en, item.desc?.zh, item.desc?.en,
                item.editable ? 'JSON' : 'PNG', t('poseCategory_' + item.category)].join(' ').toLowerCase();
            return terms.every(term => text.includes(term));
        });
        grid.replaceChildren(...shown.map(card));
        if (!shown.length) grid.append(el('p', 'anomalous-pose-empty',
            t(terms.length ? 'poseNoResults' : state.category === 'custom' ? 'poseEmptyCustom' : 'poseEmpty')));
        if (skipped) grid.append(el('p', 'anomalous-pose-skipped', t('poseSkipped', { count: skipped })));
        return shown;
    }
    function drawChips() {
        const count = category => state.items.filter(item => category === 'all' || item.category === category).length;
        chips.replaceChildren(...['all', 'custom', ...POSE_CATEGORIES.filter(key => key !== 'custom')].map(category => {
            const pill = el('button', 'anomalous-pose-chip');
            pill.type = 'button';
            pill.append(el('span', '', t(`poseCategory_${category}`)), el('span', 'anomalous-pose-chip-count', count(category)));
            pill.setAttribute('aria-pressed', String(state.category === category));
            pill.onclick = () => {
                state.category = category;
                drawChips();
                drawGrid();
                grid.scrollTop = 0;
            };
            return pill;
        }));
    }

    search.oninput = () => {
        drawGrid();
        grid.scrollTop = 0;
        search.toggleAttribute('data-anomalous-escape', Boolean(search.value));
    };
    search.onblur = () => search.removeAttribute('data-anomalous-escape');
    search.onfocus = () => search.toggleAttribute('data-anomalous-escape', Boolean(search.value));
    search.onkeydown = event => {
        if (event.isComposing) return;
        if (event.key === 'Escape' && search.value) {
            event.preventDefault();
            event.stopPropagation();
            search.value = '';
            search.oninput();
        }
        if (event.key === 'Enter') grid.querySelector('.anomalous-pose-pick')?.click();
    };
    // Esc steps back one state: the preview closes (the editor and the size panel take their own Esc first).
    scope.listen(window, 'keydown', event => {
        if (event.key !== 'Escape' || state.mode !== 'preview' || event.isComposing || !body.contains(event.target) ||
            event.target.closest('input, textarea, select') || escapeTakenAbove(body)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closePreview();
    }, true);

    const importFile = poseImport(body, scope, saved => {
        search.value = '';
        state.category = 'custom';
        void reload(saved.id);
    });
    importButton.onclick = importFile;

    let latest = 0;
    /** Read the list again; with `selectId`, open that pose (`then`: 'preview' or 'edit'). */
    async function reload(selectId = null, then = 'preview') {
        const ticket = ++latest;
        try {
            const data = await listPoses(scope.signal);
            if (scope.signal.aborted || ticket !== latest) return;
            state.items = data.items || [];
            skipped = data.skipped || 0;
            models.update(data.control);
            drawChips();
            drawGrid();
            const item = state.items.find(entry => entry.id === (selectId || state.selected?.id));
            if (item) await select(item, selectId ? then : state.mode === 'edit' ? 'edit' : 'preview');
            else if (state.selected) closePreview();
        } catch (error) {
            if (scope.signal.aborted) return;
            grid.replaceChildren(el('p', 'anomalous-pose-empty', t('poseLoadFailed', { error: error.message })));
        }
    }
    watchPoseCanvas(scope, () => {
        size.setCanvas(canvasTarget());
        void actions.refresh();
    });
    size.setCanvas(canvasTarget());
    grid.append(el('p', 'anomalous-pose-empty', t('poseLoading')));
    body.focus({ preventScroll: true });
    void reload();
    return closeWindow;
}

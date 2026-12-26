/**
 * The control library in the AMB shell, the dock or the AI block picker's window, poses, depth maps and drafts each on a tab
 * (ui_control_tabs.js; `state.kind`, whose words kindWords gives): a grid to search, filter and drag from, beside it a column
 * (ui_pose_bar.js) with the chosen one large and the ways to use it, and an editor in place of both while one pose is changed, the
 * column a row under it. Narrow (the dock), the cards are one list (styles/83-pose-list.css). A change not saved yet (`drafts`)
 * lives as long as the page; the "draft" kind is a kept picture, neither edited nor sized here.
 */
import { openActionMenu } from './action_menu.js';
import { kindWords } from './locales_control.js';
import { sharePhoto } from './control_photos.js';
import { editPlaced, extractPicture } from './ui_control_extract.js';
import { controlHead, coverOf } from './ui_control_tabs.js';
import { drawBox } from './draw_here.js';
import { exportPose, portablePose } from './pose_exchange.js';
import { isOwn, keepPose, words } from './pose_keep.js';
import { reframed } from './pose_people.js';
import { aiWindow } from './ui_ai_connect.js';
import { art } from './ui_ai_art.js';
import { icon } from './ui_ai_icons.js';
import { anomalousConfirm } from './ui_dialog.js';
import { draftEmpty } from './ui_draft_empty.js';
import { createViewScope } from './ui_lifecycle.js';
import { bindPoseDrag } from './pose_drop.js';
import { escapeTakenAbove, poseCanvasActions } from './ui_pose_actions.js';
import { poseBar } from './ui_pose_bar.js';
import { poseEditor } from './ui_pose_editor.js';
import { poseImport } from './ui_pose_import.js';
import { poseModels } from './ui_pose_models.js';
import { poseSizeChoice } from './ui_pose_size.js';
import { holdFullWindow } from './ui_shell_frame.js';
import { copyToClipboard } from './model_location.js';
import { listedPose, posePicture } from './ui_pose_drawing.js';
import { readPoseModule } from './mcp_canvas_edit.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { saveSelectionAsCombo } from './ui_combo_structure.js';
import {
    BLANK, POSE_CATEGORIES, canvasEmpty, canvasSize, deletePose, kindOf, listPoses, poseDetail, previewSize, previewUrl, renderPose, sizeForAspect, thumbSize, watchPoseCanvas,
} from './pose_library.js';
import { el } from './ui_dom.js';

const dimensions = pose => pose.width && pose.height ? previewSize(pose.width, pose.height) : thumbSize(pose.aspect);

/** The tab last on show, for the next opening on this page. */
let lastKind = 'pose';
/** Poses changed and not saved, by id: {pose, name, dirty, preview, …} (ui_pose_editor.js). Home's box and the next opening find them again. */
const drafts = new Map();

/** `host`: AMB's page for it, else a window of its own. `kind`: the tab to open on. */
export function openPosePicker(owner, host = null, kind = null) {
    const scope = createViewScope();
    const wish = owner?.controlWish || null; // an asset just made elsewhere, to show first (ui_control_extract.js)
    if (wish) owner.controlWish = null;
    const state = { items: [], category: 'all', selected: null, mode: 'browse', kind: wish ? kindOf(wish.id) : kind || lastKind };
    const kindNow = () => state.kind, t = kindWords(kindNow);
    const details = new Map(), framing = new Map();
    const body = el('div', 'anomalous-pose-picker');
    body.tabIndex = -1;

    const searchBox = el('label', 'anomalous-pose-search-box');
    const search = el('input', 'anomalous-pose-search');
    Object.assign(search, { type: 'search', autocomplete: 'off' });
    searchBox.append(icon('search', 15), search);
    const chips = el('div', 'anomalous-pose-chips');
    const models = poseModels(owner, scope, kindNow, t);
    const importButton = el('button', 'anomalous-pose-bar-button anomalous-pose-import');
    importButton.type = 'button';
    const importWord = el('span', 'anomalous-pose-bar-word');
    importButton.append(icon('plus', 15), importWord);
    const bar = el('div', 'anomalous-pose-bar');
    bar.append(searchBox, chips, importButton);
    const grid = el('div', 'anomalous-pose-grid');
    grid.setAttribute('role', 'list');
    grid.setAttribute('aria-label', t('posePickerTitle'));
    const studio = el('div', 'anomalous-pose-studio');
    const main = el('div', 'anomalous-pose-main');
    main.append(grid, studio);

    let closeWindow, room = null;
    const finish = () => {
        // The editor borrowed the full window: after a use, back to the grid and the frame it had, canvas in sight.
        if (room) leaveEditor();
        if (host?.closest('.anomalous-docked')) return;
        closeWindow();
        owner?.close?.();
    };
    /** What is chosen goes into Home's box (ui_home_draw.js), to be drawn after with no canvas; a pose as it was changed here. */
    async function toHome() {
        if (actions.busy) return;
        const item = state.selected, kept = drafts.get(item.id), [width, height] = sizeOf(item.id);
        drawBox.draft = state.kind === 'draft' ? item : { ...item, pose: item.figure && (kept?.pose || listedPose(item)),
            use: state.mode === 'edit' ? editor.params() : kept ? cardParams(item) : { id: item.id, width, height } };
        if (!host) closeWindow();
        await owner.show({ page: 'home' });
        document.querySelector('.anomalous-draw-words')?.focus(); // what is left to do there
    }
    /** A pose's own framing: its saved size, a picture's pixels, else its aspect's default. */
    const sizeOf = id => {
        const item = state.items.find(entry => entry.id === id);
        return framing.get(id) || (item?.width && item?.height ? [item.width, item.height] : sizeForAspect(item?.aspect));
    };
    const size = poseSizeChoice(scope, () => editor.refit());
    const actions = poseCanvasActions({
        scope, root: body, finish, kind: kindNow, t,
        params: () => state.mode === 'edit' ? editor.params() : state.selected ? cardParams(state.selected) : null,
        title: () => state.selected ? nameOf(state.selected) : '',
        onState: next => { useBar.update(next); head.canvas(next.swap); },
        say: (text, tone) => useBar.say(text, tone),
        showLack: family => models.show(family),
    });
    const useBar = poseBar({ t, actions, kind: kindNow, onEdit: () => void edit(), onMore: button => more(button), onGet: family => models.show(family), onDraw: toHome, onKeep: () => void keepChange() });
    const editor = poseEditor(studio, {
        scope, drafts, size, sizeOf, actions, t,
        onSave: store, onSaved, onLeave: () => leaveEditor(), onDraft: id => {
            mark(cardOf(id));
            if (state.selected?.id === id) useBar.picture(thumbOf(id), changed(id));
        },
    });
    // The page is the container its narrow layouts ask about, so it lays nothing out itself: this does.
    const layout = el('div', 'anomalous-pose-layout');
    const head = controlHead({ owner, kind: kindNow, t, onKind: showKind, onPick: () => files.pick(), onScene: () => void reload(),
        onNew: () => {
            if (changed(BLANK)) showWorkbenchToast(t('poseNewAgain'));
            void showAsset(BLANK, 'edit');
        },
        onPlaced: node => void editPlaced(owner, node, showAsset) });
    scope.listen(document, 'amb-pose-body', () => {
        head.draw();
        drawGrid();
        if (state.selected) useBar.picture(thumbOf(state.selected.id), changed(state.selected.id));
    });
    layout.append(head.root, bar, main, useBar.root);
    body.append(layout);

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
        owner.showControlAsset = showAsset;
        scope.onDispose(() => { owner.showControlAsset = null; });
    } else {
        closeWindow = aiWindow(t('posePickerTitle'), body, () => scope.dispose());
        body.closest('.anomalous-ai-connect-dialog')?.classList.add('is-pose-picker');
    }

    /** Editing in AMB's window takes the whole ComfyUI page (dragging joints needs room); browsing gives it back. */
    function setMode(mode) {
        state.mode = mode;
        body.classList.toggle('is-editing', mode === 'edit');
        useBar.editing(mode === 'edit');
        if (mode === 'edit') room ||= host ? holdFullWindow(host.closest('#anomalous-container')) : null;
        else {
            studio.replaceChildren();
            room?.release();
            room = null;
        }
        if (host) owner?.syncRailToggle?.();
    }
    scope.onDispose(() => {
        room?.release();
        if (host) owner?.syncRailToggle?.();
    });
    const changed = id => Boolean(drafts.get(id)?.dirty);
    /** What `item` is called now, a name typed and not saved yet included. */
    const nameOf = item => drafts.get(item.id)?.name.trim() || words(item.title);
    const cardOf = id => id ? grid.querySelector(`.anomalous-pose-pick[data-id="${CSS.escape(id)}"]`) : null;
    /** `item` as it looks now, its draft included: drawn with its body when its joints are known, else its picture.
     * `close`: a card's, around the people; else all of what it frames. */
    function pictureOf(item, close) {
        const frame = el('span', 'anomalous-pose-frame');
        frame.classList.toggle('is-veiled', coverOf(item) === 'blur');
        const kept = drafts.get(item.id);
        if (kept?.preview) frame.append(kept.preview.cloneNode(true));
        else if (item.figure) frame.append(posePicture(kept?.pose || listedPose(item), { close }));
        else {
            const own = dimensions(item), k = close ? 1 : 512 / Math.max(...own);
            const [w, h] = own.map(side => Math.round(side * k));
            const img = el('img', 'anomalous-pose-thumb');
            Object.assign(img, { alt: '', loading: close ? 'lazy' : 'eager', decoding: 'async', width: w, height: h, draggable: false,
                src: previewUrl(item.id, w, h) + (item.revision ? '&rev=' + item.revision : '') });
            frame.append(img);
        }
        return frame;
    }
    /** The column's picture. Made from the pose, not its card: that may be outside the family or search on show. */
    function thumbOf(id) {
        const item = state.items.find(entry => entry.id === id);
        return item ? pictureOf(item, false) : el('span');
    }
    function press(id) {
        for (const node of grid.querySelectorAll('.anomalous-pose-pick')) node.setAttribute('aria-pressed', String(node.dataset.id === id));
    }

    async function detail(item) {
        if (details.has(item.id)) return details.get(item.id);
        let data = await poseDetail(item.id, scope.signal);
        if (item.id === BLANK) data = reframed(data, ...size.resolve(sizeForAspect(data.aspect)));
        const own = data.view?.width && data.view?.height ? [data.view.width, data.view.height]
            : item.width && item.height ? [item.width, item.height] : sizeForAspect(data.aspect);
        framing.set(item.id, own);
        details.set(item.id, data);
        return data;
    }
    /** Choose `item`: the bar shows it, its own framing is read for the size chip. */
    function select(item) {
        state.selected = item;
        press(item.id);
        const sizeChip = size.chip(() => sizeOf(item.id));
        useBar.show({ title: nameOf(item), desc: words(item.desc), picture: thumbOf(item.id), sizeChip, editable: item.editable, fixed: state.kind === 'draft', unsaved: changed(item.id) });
        void actions.refresh();
        void detail(item).then(() => { if (state.selected === item) size.repaint(); }).catch(() => {});
    }
    function deselect() {
        if (actions.busy || state.mode === 'edit') return;
        const was = cardOf(state.selected?.id);
        state.selected = null;
        press(null);
        useBar.show(null);
        was?.focus({ preventScroll: true });
    }
    /** `placed` ({pose, node}): as it lies on the canvas, to go back into that node. */
    async function edit(item = state.selected, placed = null) {
        if (!item || actions.busy || state.kind === 'draft') return;
        if (state.selected !== item) select(item);
        try {
            const data = await detail(item);
            if (scope.signal.aborted || state.selected !== item) return;
            if (placed) {
                framing.set(item.id, [placed.pose.view.width, placed.pose.view.height]);
                actions.aim(item.id, placed.node);
            }
            setMode('edit');
            editor.open(data, placed?.pose);
        } catch (error) {
            if (!scope.signal.aborted) useBar.say(t('poseFailed', { error: error.message }), 'bad');
        }
    }
    function leaveEditor() {
        const item = state.selected;
        setMode('browse');
        if (item?.id === BLANK && !drafts.has(BLANK)) return dropBlank();
        if (item) select(item);
        cardOf(item?.id)?.focus({ preventScroll: true });
    }
    /** A new skeleton nobody touched, or one thrown away, is no pose at all. */
    function dropBlank() {
        for (const kept of [drafts, details, framing]) kept.delete(BLANK);
        state.items = state.items.filter(item => item.id !== BLANK);
        deselect();
        drawChips();
        drawGrid();
    }
    /** Save the change `kept` ({pose, name}); a `copy`, or a pose that is not the user's own, becomes a new one, and the picture behind it goes along. */
    async function store(kept, copy = false) {
        const { id } = kept.pose, own = isOwn(kept.pose) && !copy;
        const saved = await keepPose(kept, { copy, titles: state.items.filter(item => item.category === 'custom' && item.id !== BLANK).map(item => words(item.title)) });
        drafts.delete(id);
        for (const gone of [saved.id, BLANK]) { details.delete(gone); framing.delete(gone); }
        sharePhoto(id, saved.id);
        actions.renamed(id, saved.id);
        if (!own) showWorkbenchToast(t('poseKept', { name: words(saved.title) }));
        return saved;
    }
    /** After a save the list has the pose as it is now, chosen; the editor goes on with it, or (`open`) opens it anew. */
    function onSaved(saved, open = false) {
        clearSearch();
        return reload(saved.id, open ? 'edit' : 'choose');
    }
    /** The change of the chosen pose, saved without its editor. */
    function keepChange() {
        const kept = drafts.get(state.selected?.id);
        if (kept) return actions.run(async () => onSaved(await store(kept)));
    }

    async function remove(item) {
        if (item.id === BLANK) return dropBlank();
        const ok = await anomalousConfirm(t('poseDeleteConfirm', { name: words(item.title) }), t('poseDeleteTitle'), { okLabel: t('poseDelete') });
        if (!ok || scope.signal.aborted) return;
        try {
            await deletePose(item.id);
            drafts.delete(item.id);
            details.delete(item.id);
            if (state.selected?.id === item.id) deselect();
            await reload();
        } catch (error) {
            useBar.say(t('poseDeleteFailed', { error: error.message }), 'bad');
        }
    }

    /** What a card places: its draft, else the pose itself, at the chosen size. */
    function cardParams(item) {
        if (actions.busy) return null;
        const kept = drafts.get(item.id)?.pose;
        const [width, height] = state.kind === 'draft' ? sizeOf(item.id) : size.resolve(sizeOf(item.id));
        if (!kept) return { id: item.id, width, height };
        const view = { ...kept.view, width, height };
        return { id: item.id, ...view, ...(kept.editable ? { draft: portablePose({ ...kept, view }) } : {}) };
    }

    function mark(pick) {
        if (!pick) return;
        const item = state.items.find(entry => entry.id === pick.dataset.id);
        const now = changed(item?.id);
        if (item && (now || pick.classList.contains('is-draft'))) {
            pick.querySelector('.anomalous-pose-frame').replaceWith(pictureOf(item, true));
            pick.querySelector('.anomalous-pose-card-title').textContent = nameOf(item);
        }
        pick.classList.toggle('is-draft', now);
        pick.querySelector('.anomalous-pose-badge.is-draft').hidden = !now;
    }

    /** Export, a picture file and delete: for the chosen pose on the bar, and with Edit on a card's right click. */
    function entries(item) {
        const list = [];
        if (item.editable) list.push({ icon: '⤓', label: t('poseExport'), run: async () => {
            const data = await detail(item);
            exportPose(drafts.get(item.id)?.pose || data, nameOf(item));
        } });
        if (state.kind === 'draft') list.push({ icon: '⧉', label: t('draftCopyId'), run: () =>
            copyToClipboard(t('draftForAi', { name: words(item.title), id: item.id }), 'draftIdCopied') });
        list.push({ icon: '▣', label: t('poseRender'), run: () => actions.run(async () => {
            const picture = await renderPose(cardParams(item));
            useBar.say(t('poseRendered', { file: picture.image }), 'ok');
        }) });
        // The control group the button would place, kept as a combo (the Combos page files it under Skeleton).
        if (actions.canKeep()) list.push({ icon: '▦', label: t('poseSaveCombo'), run: () => void actions.keep((nodes, choice, name) =>
            readPoseModule(nodes, choice, made => saveSelectionAsCombo(owner, made, {
                name, title: t('poseSaveCombo'), saved: saved => useBar.say(t('poseComboSaved', { name: saved }), 'ok') }), state.kind)) });
        if (item.category === 'custom') list.push({ icon: '🗑', label: t('poseDelete'), danger: true, run: () => void remove(item) });
        return list;
    }
    function more(button) {
        if (!state.selected) return;
        button.setAttribute('aria-expanded', 'true');
        openActionMenu(button, entries(state.selected), { onClose: () => button.setAttribute('aria-expanded', 'false') });
    }
    function cardMenu(event, item) {
        event.preventDefault();
        if (state.mode === 'edit') return;
        select(item);
        const change = { icon: '✎', label: t(item.editable ? 'poseEdit' : 'poseAdjustPicture'), run: () => void edit(item) };
        openActionMenu(event, [...(state.kind === 'draft' ? [] : [change]), ...entries(item)]);
    }

    function card(item) {
        const node = el('div', 'anomalous-pose-card');
        node.setAttribute('role', 'listitem');
        const pick = el('button', 'anomalous-pose-pick');
        pick.type = 'button';
        pick.dataset.id = item.id;
        pick.setAttribute('aria-pressed', String(state.selected?.id === item.id));
        pick.onclick = () => { if (state.selected?.id !== item.id) select(item); };
        pick.ondblclick = () => void edit(item);
        pick.oncontextmenu = event => cardMenu(event, item);
        const label = el('span', 'anomalous-pose-card-words');
        label.append(el('span', 'anomalous-pose-card-title', words(item.title)));
        if (!item.editable && state.kind === 'pose') label.append(el('span', 'anomalous-pose-badge', 'PNG'));
        if (item.origin && item.origin !== 'picture') label.append(el('span', 'anomalous-pose-badge', t('draftFrom_' + item.origin)));
        const badge = el('span', 'anomalous-pose-badge is-draft', t('poseDraft'));
        badge.hidden = true;
        label.append(badge);
        // Shown in the dock's list only (styles/83-pose-list.css): beside the grid, the column says it.
        if (words(item.desc)) label.append(el('span', 'anomalous-pose-card-desc', words(item.desc).replace(/[。.]\s*$/, '')));
        pick.title = [words(item.desc) || words(item.title), t('poseCardHint')].join('\n');
        pick.append(pictureOf(item, true), label);
        bindPoseDrag(pick, owner, scope, () => cardParams(item), (wanted, node, position) => actions.place(wanted, node, position, nameOf(item)));
        mark(pick);
        node.append(pick);
        return node;
    }

    function group(category, count) {
        const head = el('p', 'anomalous-pose-group');
        head.setAttribute('aria-hidden', 'true');
        head.append(el('span', '', t(`poseCategory_${category}`)), el('span', 'anomalous-pose-group-count', count));
        return head;
    }

    let skipped = 0;
    function drawGrid() {
        const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const shown = state.items.filter(item => {
            if (coverOf(item) === 'hide') return false;
            if (state.category !== 'all' && item.category !== state.category) return false;
            const text = [item.id, item.title?.zh, item.title?.en, item.desc?.zh, item.desc?.en,
                item.editable ? 'JSON' : 'PNG', t('poseCategory_' + item.category)].join(' ').toLowerCase();
            return terms.every(term => text.includes(term));
        });
        // All of them, unsearched: in the families' order, each under its name (a title the dock's list shows).
        const grouped = state.kind === 'pose' && state.category === 'all' && !terms.length;
        const order = ['custom', ...POSE_CATEGORIES.filter(key => key !== 'custom')];
        if (grouped) shown.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
        grid.replaceChildren(...shown.flatMap((item, i) => grouped && item.category !== shown[i - 1]?.category
            ? [group(item.category, shown.filter(other => other.category === item.category).length), card(item)] : [card(item)]));
        const firstDraft = !shown.length && !terms.length && state.kind === 'draft';
        body.classList.toggle('is-first-draft', firstDraft); // nothing to search or use yet: only the ways to one
        if (firstDraft) {
            grid.append(draftEmpty({ owner, leave: host ? null : closeWindow, onImport: () => files.open(), onScene: () => void reload() }));
        } else if (!shown.length) {
            if (!terms.length && state.kind === 'depth') {
                const empty = el('div', 'anomalous-pose-empty has-art');
                empty.append(art('control_depth', 'anomalous-pose-empty-art', 96), el('span', '', t('poseEmpty')));
                grid.append(empty);
            } else {
                grid.append(el('p', 'anomalous-pose-empty',
                    t(terms.length ? 'poseNoResults' : state.kind === 'pose' && state.category === 'custom' ? 'poseEmptyCustom' : 'poseEmpty')));
            }
        }
        if (skipped) grid.append(el('p', 'anomalous-pose-skipped', t('poseSkipped', { count: skipped })));
        return shown;
    }
    function drawChips() {
        chips.hidden = state.kind !== 'pose';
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
        edges();
    }

    /** Narrow, the families are one row that slides: the wheel moves it sideways, an edge fades where more waits. */
    function edges() {
        const more = chips.scrollWidth - chips.clientWidth;
        chips.classList.toggle('has-before', more > 1 && chips.scrollLeft > 1);
        chips.classList.toggle('has-after', more > 1 && chips.scrollLeft < more - 1);
    }
    scope.listen(chips, 'scroll', edges, { passive: true });
    scope.listen(chips, 'wheel', event => {
        if (chips.scrollWidth <= chips.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
        event.preventDefault();
        chips.scrollLeft += event.deltaY;
    }, { passive: false });
    const resized = new ResizeObserver(edges);
    resized.observe(chips);
    scope.onDispose(() => resized.disconnect());

    // Narrow, the search is a magnifier until pressed; open (focused, or holding words) it takes the families' row.
    const searching = on => bar.classList.toggle('is-searching', on);
    function clearSearch() {
        search.value = '';
        searching(document.activeElement === search);
    }
    search.oninput = () => {
        // A search looks through every pose: a family left chosen would hide matches without a word.
        if (search.value && state.category !== 'all') {
            state.category = 'all';
            drawChips();
        }
        drawGrid();
        grid.scrollTop = 0;
    };
    search.onfocus = () => { search.setAttribute('data-anomalous-escape', ''); searching(true); };
    search.onblur = () => { search.removeAttribute('data-anomalous-escape'); searching(Boolean(search.value)); };
    search.onkeydown = event => {
        if (event.isComposing) return;
        // Esc empties the search, then leaves it; AMB's window takes the next one.
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (!search.value) return body.focus({ preventScroll: true });
            clearSearch();
            drawGrid();
        }
        if (event.key === 'Enter') grid.querySelector('.anomalous-pose-pick')?.click();
    };
    // Arrows go from card to card, choosing as they go: to look through them, the column showing each large.
    grid.onkeydown = event => {
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[event.key];
        const picks = [...grid.querySelectorAll('.anomalous-pose-pick')], at = picks.indexOf(event.target);
        if (!step || at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        event.stopPropagation();
        const a = picks[at].getBoundingClientRect();
        const next = Math.abs(step) === 1 ? picks[at + step] // up or down: the nearest card of the next row that way
            : (step > 0 ? picks.slice(at + 1) : picks.slice(0, at).reverse()).find(pick => {
                const b = pick.getBoundingClientRect();
                return Math.abs(b.top - a.top) > 8 && b.left < a.left + a.width / 2 && b.right > a.left + a.width / 2;
            });
        next?.focus();
        next?.click();
    };
    // Esc lets go of the chosen pose first (the editor, menus and the size panel take their own Esc before this).
    scope.listen(window, 'keydown', event => {
        if (event.key !== 'Escape' || state.mode !== 'browse' || !state.selected || event.isComposing || !body.contains(event.target) ||
            event.target.closest('input, textarea, select') || escapeTakenAbove(body)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        deselect();
    }, true);

    /** A new asset: shown among the user's own on its tab, chosen or (`then === 'edit'`) in the editor. */
    function showNew(id, then, placed) {
        clearSearch();
        if (kindOf(id) !== state.kind) setKind(kindOf(id));
        state.category = state.kind === 'pose' ? 'custom' : 'all';
        return reload(id, then, placed);
    }
    async function showAsset(id, then, placed) {
        if (actions.busy || scope.signal.aborted) return;
        if (state.mode === 'edit') setMode('browse');
        await showNew(id, then, placed);
    }
    const extract = file => extractPicture(owner, { kind: state.kind, file, onSaved: saved => {
        // Read while the user went on: the editor never opens over another edit or after the library closed.
        if (scope.signal.aborted) return;
        if (state.mode === 'edit' || actions.busy) return void reload();
        void showNew(saved.id, saved.editable ? 'edit' : 'choose');
    } });
    const files = poseImport(body, scope, { kind: kindNow, t, extract, saved: saved => void showNew(saved.id) });
    importButton.onclick = () => files.open();

    /** The words and choices of one kind; showKind also reads its list. */
    function setKind(next) {
        state.kind = lastKind = next;
        state.items = [];
        state.category = 'all';
        state.selected = null;
        body.dataset.kind = next;
        search.placeholder = searchBox.title = t('poseSearch');
        search.setAttribute('aria-label', t('poseSearch'));
        importWord.textContent = t('poseImport');
        importButton.title = t('poseImportHint');
        importButton.setAttribute('aria-label', t('poseImport'));
        head.draw();
        useBar.show(null);
        size.setCanvas(canvasSize(next), canvasEmpty());
        chips.hidden = next !== 'pose';
        grid.replaceChildren(el('p', 'anomalous-pose-empty', t('poseLoading')));
    }
    function showKind(next) {
        if (next === state.kind || actions.busy || state.mode === 'edit') return;
        clearSearch();
        setKind(next);
        void actions.refresh();
        void reload();
    }

    let latest = 0;
    /** Read the list again; with `selectId`, choose that pose (and with `then === 'edit'`, edit it). */
    async function reload(selectId = null, then = 'choose', placed = null) {
        const ticket = ++latest;
        try {
            const data = await listPoses(scope.signal, state.kind);
            if (scope.signal.aborted || ticket !== latest) return;
            state.items = data.items || [];
            // A new skeleton is in no list of the server's until it is saved.
            if (state.kind === 'pose' && (drafts.has(BLANK) || (selectId === BLANK && then === 'edit'))) {
                const { people, hidden, title, desc, aspect } = await poseDetail(BLANK, scope.signal);
                if (ticket !== latest) return;
                state.items.unshift({ id: BLANK, category: 'custom', title, desc, aspect, editable: true, figure: { people, hidden } });
            }
            skipped = data.skipped || 0;
            models.update(data.control);
            const item = state.items.find(entry => entry.id === (selectId || state.selected?.id));
            if (selectId && item?.category !== state.category) state.category = 'all'; // a built-in one, or none
            drawChips();
            drawGrid();
            if (!item) {
                if (!state.selected) return;
                setMode('browse');
                return deselect();
            }
            select(item);
            cardOf(item.id)?.scrollIntoView({ block: 'nearest' });
            if (then === 'edit' || (!selectId && state.mode === 'edit')) await edit(item, placed);
        } catch (error) {
            if (scope.signal.aborted) return;
            body.classList.remove('is-first-draft');
            grid.replaceChildren(el('p', 'anomalous-pose-empty', t('poseLoadFailed', { error: error.message })));
        }
    }
    watchPoseCanvas(scope, () => {
        size.setCanvas(canvasSize(state.kind), canvasEmpty());
        void actions.refresh();
    });
    // The shield's level changed: what is covered or left out follows it.
    scope.listen(document, 'amb-visibility', () => { if (state.items.some(item => item.veil)) drawGrid(); });
    setKind(state.kind);
    void actions.refresh();
    body.focus({ preventScroll: true });
    if (wish) void showNew(wish.id, wish.then, wish.placed);
    else void reload();
    return closeWindow;
}

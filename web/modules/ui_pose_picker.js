/** Search and drag pose cards in the AMB shell, dock or AI block picker. */
import { resolveLocale, translate as t } from './locales.js';
import { aiWindow } from './ui_ai_connect.js';
import { anomalousConfirm } from './ui_dialog.js';
import { createViewScope } from './ui_lifecycle.js';
import { recommendedModels } from './ui_ai_blocks.js';
import { bindPoseDrag } from './pose_drop.js';
import { poseAdjust } from './ui_pose_adjust.js';
import { poseImport } from './ui_pose_import.js';
import {
    POSE_CATEGORIES, POSE_FAMILIES, canvasTarget, deletePose, familyOfBase, listPoses, previewSize, previewUrl, thumbSize,
} from './pose_library.js';

const dimensions = pose => pose.width && pose.height ? previewSize(pose.width, pose.height) : thumbSize(pose.aspect);
const words = value => value?.[resolveLocale()] || value?.en || value?.zh || '';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** The recommended pose models of `family`, read once per window from the 做法 panel's list. */
function lackRow(owner, scope) {
    const box = el('div', 'anomalous-pose-lack');
    box.hidden = true;
    let block = null;
    async function show(family) {
        box.hidden = false;
        box.replaceChildren(el('div', 'anomalous-pose-lack-head', t('poseLackHead', { family })));
        try {
            if (!block) {
                const response = await fetch('/anomalous/ai_blocks', { signal: scope.signal });
                const data = await response.json();
                block = (data.blocks || []).find(item => item.name === 'control_pose_preset') || { recommended: [] };
            }
        } catch (error) {
            if (scope.signal.aborted) return;
            block = { recommended: [] };
        }
        const models = recommendedModels(block, owner, model => familyOfBase(model.base) === family);
        box.append(models || el('div', 'anomalous-pose-lack-none', t('poseLackNone')));
        box.append(el('div', 'anomalous-pose-lack-none', t('poseLackAfter')));
    }
    return { box, show };
}

/** Which families can follow a pose here: a dot and a word each; a missing one is a button to its downloads. */
function statusBar(control, onLack) {
    const bar = el('div', 'anomalous-pose-status');
    bar.append(el('span', 'anomalous-pose-status-label', t('poseStatusLabel')));
    for (const family of POSE_FAMILIES) {
        const here = control?.[family]?.available;
        if (here) {
            const pill = el('span', 'anomalous-pose-pill is-ready', `${family} · ${t('poseStatusReady')}`);
            pill.title = control[family].model || '';
            bar.append(pill);
            continue;
        }
        const pill = button('anomalous-pose-pill is-missing', `${family} · ${t('poseStatusMissing')}`, () => onLack(family));
        pill.title = t('poseStatusMissingHint');
        bar.append(pill);
    }
    return bar;
}

/** Rail and Home use the shell page. The AI block browser can still open a nested dialog. */
export function openPosePicker(owner, host = null) {
    const scope = createViewScope();
    const state = { items: [], control: null, category: 'all', selected: null };
    const body = el('div', 'anomalous-pose-picker');
    const statusSlot = el('div', 'anomalous-pose-status-slot');
    const lack = lackRow(owner, scope);
    const chips = el('div', 'anomalous-pose-chips');
    const grid = el('div', 'anomalous-pose-grid');
    grid.setAttribute('role', 'list');
    const side = el('section', 'anomalous-pose-side');
    side.setAttribute('aria-label', t('poseSideLabel'));
    const main = el('div', 'anomalous-pose-main');
    const browser = el('div', 'anomalous-pose-browser');
    const search = el('input', 'anomalous-pose-search');
    search.type = 'search';
    const small = new ResizeObserver(() => {
        search.placeholder = t(search.clientWidth < 300 ? 'poseSearchShort' : 'poseSearch');
    });
    small.observe(search);
    scope.onDispose(() => small.disconnect());
    search.placeholder = t('poseSearch');
    search.setAttribute('aria-label', search.placeholder);
    search.autocomplete = 'off';
    const bar = el('div', 'anomalous-pose-bar');
    const models = button('anomalous-pose-toggle', t('poseModels'), () => showModels());
    let closeModels;
    function showModels(family) {
        const info = el('div','anomalous-pose-models');
        lack.box.hidden = true;
        info.append(statusSlot, lack.box);
        closeModels = aiWindow(t('poseStatusLabel'), info, () => { closeModels = null; });
        if (family) void lack.show(family);
    }
    scope.onDispose(() => closeModels?.());
    main.append(browser, side);
    const guide = el('div', 'anomalous-pose-guide', t('poseCardGuide'));
    const back = button('anomalous-pose-toggle anomalous-pose-back', t('poseBack'), () => {
        body.classList.remove('is-editing');
        grid.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    });
    browser.append(bar, chips, guide, grid);
    body.append(back, main);

    const finish = () => {
        if (host?.closest('.anomalous-docked')) return;
        closeWindow();
        owner?.close?.();
    };
    const adjust = poseAdjust(side, { owner, target: canvasTarget(), finish, scope, onSaved, onDraft, showLack: showModels });
    function onDraft(id) {
        const active = grid.querySelector('.anomalous-pose-pick[aria-pressed="true"]');
        if (active?.dataset.id === id) adjust.markCard(active);
    }
    function onSaved(saved, updated = false) {
        if (updated) {
            Object.assign(state.selected, {width:saved.width, height:saved.height, revision:saved.revision});
            drawGrid();
        } else {
            search.value = '';
            state.category = 'custom';
            void reload(saved.id);
        }
    }
    let closeWindow;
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

    function choose(pose) {
        state.selected = pose;
        side.scrollTop = 0;
        for (const node of grid.querySelectorAll('.anomalous-pose-pick')) {
            node.setAttribute('aria-pressed', String(node.dataset.id === pose?.id));
        }
        void adjust.show(pose);
        if (pose && side.getBoundingClientRect().top < 0)
            side.scrollIntoView({ block: 'start' });
    }

    async function remove(pose) {
        const ok = await anomalousConfirm(t('poseDeleteConfirm', { name: words(pose.title) }), t('poseDeleteTitle'), { okLabel: t('poseDelete') });
        if (!ok) return;
        try {
            await deletePose(pose.id);
            adjust.forget(pose.id);
            if (state.selected?.id === pose.id) state.selected = null;
            await reload();
        } catch (error) {
            adjust.say(t('poseDeleteFailed', { error: error.message }), 'bad');
        }
    }

    function card(pose) {
        const item = el('div', `anomalous-pose-card${pose.category === 'custom' ? ' is-custom' : ''}`);
        item.setAttribute('role', 'listitem');
        const pick = button('anomalous-pose-pick', '', () => {
            body.classList.add('is-editing');
            if (pose !== state.selected || !side.querySelector('.anomalous-pose-stage')) choose(pose);
            else side.scrollIntoView({ block:'nearest' });
        });
        pick.dataset.id = pose.id;
        pick.setAttribute('aria-pressed', String(state.selected?.id === pose.id));
        const frame = el('span', 'anomalous-pose-frame');
        const [w, h] = dimensions(pose);
        const aspect = w === h ? 'square' : w > h ? 'landscape' : 'portrait';
        const img = el('img', 'anomalous-pose-thumb');
        Object.assign(img, { alt: '', loading: 'lazy', decoding: 'async', width: w, height: h, src: previewUrl(pose.id, w, h) + (pose.revision ? '&rev=' + pose.revision : '') });
        img.draggable = false;
        frame.append(img);
        bindPoseDrag(pick, owner, scope, () => adjust.cardParams(pose), adjust.place);
        const label = el('span', 'anomalous-pose-card-words');
        label.append(el('span', 'anomalous-pose-card-title', words(pose.title)), el('span', 'anomalous-pose-card-tag' + (pose.editable ? ' is-aspect' : ''), pose.editable ? t(`poseAspect_${aspect}`) : 'PNG'));
        pick.title = (words(pose.desc) || words(pose.title)) + '\n' + t('poseDropHint');
        pick.append(frame, label);
        adjust.markCard(pick);
        item.append(pick);
        if (pose.category === 'custom') {
            const del = button('anomalous-pose-card-delete', '×', () => void remove(pose));
            del.title = t('poseDelete');
            del.setAttribute('aria-label', `${t('poseDelete')}: ${words(pose.title)}`);
            item.append(del);
        }
        return item;
    }

    function drawGrid() {
        const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const shown = state.items.filter(pose => {
            if (state.category !== 'all' && pose.category !== state.category) return false;
            const text = [pose.id, pose.title?.zh, pose.title?.en, pose.desc?.zh, pose.desc?.en,
                pose.editable ? 'JSON' : 'PNG', t('poseCategory_' + pose.category)].join(' ').toLowerCase();
            return terms.every(term => text.includes(term));
        });
        grid.replaceChildren(...shown.map(card));
        if (!shown.length) grid.append(el('p', 'anomalous-pose-empty',
            t(terms.length ? 'poseNoResults' : state.category === 'custom' ? 'poseEmptyCustom' : 'poseEmpty')));
        return shown;
    }

    function filter() {
        const shown = drawGrid();
        grid.scrollTop = 0;
        if (!shown.includes(state.selected)) choose(shown[0] || null);
    }
    search.oninput = () => {
        filter();
        if (search.value) search.setAttribute('data-anomalous-escape', '');
        else search.removeAttribute('data-anomalous-escape');
    };
    search.onblur = () => search.removeAttribute('data-anomalous-escape');
    search.onfocus = () => { if (search.value) search.setAttribute('data-anomalous-escape', ''); };
    search.onkeydown = event => {
        if (event.key === 'Escape' && search.value && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            search.value = '';
            search.oninput();
        }
        if (event.key === 'Enter' && !event.isComposing) grid.querySelector('.anomalous-pose-pick')?.click();
    }

    const importFile = poseImport(body, scope, saved => {
        body.classList.add('is-editing');
        onSaved(saved);
        adjust.closeForm();
    });
    const importButton = button('anomalous-pose-import', t('poseImport'), importFile);
    importButton.title = t('poseImportHint');
    importButton.setAttribute('aria-label', t('poseImport'));
    bar.append(search, importButton, models);

    function drawChips() {
        const count = category => state.items.filter(pose => category === 'all' || pose.category === category).length;
        const pills = ['all', 'custom', ...POSE_CATEGORIES.filter(key => key !== 'custom')].map((category) => {
            const pill = button('anomalous-pose-chip', `${t(`poseCategory_${category}`)} ${count(category)}`, () => {
                state.category = category;
                drawChips();
                filter();
            });
            pill.setAttribute('aria-pressed', String(state.category === category));
            return pill;
        });
        chips.replaceChildren(...pills);
    }

    let latest = 0;
    async function reload(selectId = state.selected?.id) {
        const ticket = ++latest;
        try {
            const data = await listPoses(scope.signal);
            if (scope.signal.aborted || ticket !== latest) return;
            state.items = data.items || [];
            state.control = data.control || {};
            statusSlot.replaceChildren(statusBar(state.control, family => lack.show(family)));
            guide.textContent = t('poseCardGuide') + (data.skipped ? ' · ' + t('poseSkipped', {count:data.skipped}) : '');
            drawChips();
            const shown = drawGrid();
            choose(shown.find(pose => pose.id === selectId) || shown[0] || null);
            grid.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest'});
        } catch (error) {
            if (scope.signal.aborted) return;
            grid.replaceChildren(el('p', 'anomalous-pose-empty', t('poseLoadFailed', { error: error.message })));
        }
    }

    grid.append(el('p', 'anomalous-pose-empty', t('poseLoading')));
    body.tabIndex = -1;
    body.focus({preventScroll:true});
    void reload();
    return closeWindow;
}

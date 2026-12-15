/**
 * The pose picker: a page of AMB's standard stick-figure poses and the user's own (pose_library.js).
 * On top, which base families have a pose model here (a missing one opens the recommended downloads,
 * from the 做法 panel's list); then the categories and "Import a skeleton picture"; then the cards, each the
 * real skeleton on black, and beside them the chosen pose's adjustments and actions (ui_pose_adjust.js).
 * Shared by the rail, Home and the Follow a skeleton way.
 */

import { resolveLocale, translate as t } from './locales.js';
import { aiWindow } from './ui_ai_connect.js';
import { anomalousConfirm } from './ui_dialog.js';
import { createViewScope } from './ui_lifecycle.js';
import { recommendedModels } from './ui_ai_blocks.js';
import { bindPoseDrag } from './pose_drop.js';
import { poseAdjust } from './ui_pose_adjust.js';
import { poseSaveForm } from './ui_pose_save.js';
import {
    POSE_CATEGORIES, POSE_FAMILIES, canvasTarget, deletePose, familyOfBase, listPoses, previewSize, previewUrl, thumbSize, uploadPosePng,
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
    main.append(grid, side);
    const guide = el('div', 'anomalous-pose-guide', t('poseCardGuide'));
    const back = button('anomalous-pose-toggle anomalous-pose-back', t('poseBack'), () => {
        body.classList.remove('is-editing');
        grid.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    });
    body.append(statusSlot, lack.box, chips, guide, back, main);

    const finish = () => {
        if (host?.closest('.anomalous-docked')) return;
        closeWindow();
        owner?.close?.();
    };
    const adjust = poseAdjust(side, { owner, target: canvasTarget(), finish, scope, onSaved, showLack: family => lack.show(family) });
    function onSaved(saved, updated = false) {
        if (updated) {
            Object.assign(state.selected, {width:saved.width, height:saved.height, revision:saved.revision});
            drawGrid();
        } else {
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
        label.append(el('span', 'anomalous-pose-card-title', words(pose.title)), el('span', 'anomalous-pose-card-tag', pose.editable ? t(`poseAspect_${aspect}`) : 'PNG'));
        pick.title = (words(pose.desc) || words(pose.title)) + '\n' + t('poseDropHint');
        pick.append(frame, label);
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
        const shown = state.items.filter(pose => state.category === 'all' || pose.category === state.category);
        grid.replaceChildren(...shown.map(card));
        if (!shown.length) grid.append(el('p', 'anomalous-pose-empty', t(state.category === 'custom' ? 'poseEmptyCustom' : 'poseEmpty')));
    }

    function importButton() {
        const input = el('input');
        Object.assign(input, { type: 'file', accept: '.png,image/png', hidden: true });
        input.onchange = () => {
            const [file] = input.files || [];
            input.value = '';
            if (!file) return;
            const form = poseSaveForm({
                title: file.name.replace(/\.png$/i, '').slice(0, 60),
                source: async () => ({ type: 'input', image: await uploadPosePng(file) }),
                onSaved: saved => { if (!scope.signal.aborted) { adjust.closeForm(); onSaved(saved); } },
                onCancel: () => adjust.closeForm(),
            });
            body.classList.add('is-editing');
            adjust.showForm(form, t('poseImportHead', { name: file.name }));
        };
        const open = button('anomalous-pose-import', t('poseImport'), () => input.click());
        open.title = t('poseImportHint');
        const wrap = el('span', 'anomalous-pose-import-wrap');
        wrap.append(open, input);
        return wrap;
    }

    function drawChips() {
        const count = category => state.items.filter(pose => category === 'all' || pose.category === category).length;
        const pills = ['all', ...POSE_CATEGORIES].map((category) => {
            const pill = button('anomalous-pose-chip', `${t(`poseCategory_${category}`)} ${count(category)}`, () => {
                state.category = category;
                drawChips();
                drawGrid();
            });
            pill.setAttribute('aria-pressed', String(state.category === category));
            return pill;
        });
        chips.replaceChildren(...pills, importButton());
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
            if (data.skipped) statusSlot.append(el('div', 'anomalous-pose-skipped', t('poseSkipped', { count: data.skipped })));
            drawChips();
            drawGrid();
            choose(state.items.find(pose => pose.id === selectId) || state.items.find(pose => state.category === 'all' || pose.category === state.category) || null);
        } catch (error) {
            if (scope.signal.aborted) return;
            grid.replaceChildren(el('p', 'anomalous-pose-empty', t('poseLoadFailed', { error: error.message })));
        }
    }

    grid.append(el('p', 'anomalous-pose-empty', t('poseLoading')));
    void reload();
    return closeWindow;
}

/**
 * Non-intrusive canvas node discovery while AMB is already open (especially docked beside the
 * canvas): selecting a single node never steals focus or switches pages away from Models, AI
 * Workbench, Gallery, or Settings. Instead, a compact pill appears in AMB's header naming the
 * node and what Current node / Prompt Studio can do with it, paired with a calm accent dot on
 * the matching rail icon. Clicking the pill jumps straight there and remembers the previous
 * page for a one-click return bar.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { describeCanvasNodeHint, selectedSingleNode, shouldShowCanvasNodeHint } from './canvas_node_hint.js';
import { findModelComboWidget } from './ui_node_model_picker.js';
import { promptBoxes } from './prompt_boxes.js';

const NODE_KINDS = {
    takesPrompt: node => promptBoxes(node, { fed: true }).length > 0,
    hasModel: node => Boolean(findModelComboWidget(node)),
};

const RAIL_TARGETS = Object.freeze([
    ['assistant', 'anomalous-assistant-btn'],
    ['prompts', 'anomalous-prompts-btn'],
]);

function activePageOf(owner) {
    if (owner.nbPanel?.style.display === 'flex') {
        return owner.rail?.activePage?.() || owner.currentShellPage?.() || null;
    }
    return owner.currentShellPage?.() || null;
}

export function captureReturnState(owner) {
    const page = activePageOf(owner);
    if (!page) return null;
    const detailModel = page === 'models' && owner.detailPanel?.style.display !== 'none' && owner.currentDetailModel
        ? owner.currentDetailModel
        : null;
    return { page, detailModel, modelView: owner.modelView || '' };
}

export function restoreReturnState(owner, saved) {
    if (!saved?.page) return;
    if (saved.page === 'doctor') {
        owner.openDoctorPage?.();
    } else if (saved.page === 'scan') {
        owner.openScanPage?.();
    } else if (saved.page === 'assistant') {
        owner.openCurrentNode?.();
    } else if (saved.page === 'settings') {
        document.getElementById('anomalous-global-settings-btn')?.click();
    } else {
        if (saved.page === 'models' && saved.modelView) owner.modelView = saved.modelView;
        owner.goTo?.(saved.page);
        if (saved.page === 'models' && saved.detailModel) owner.showDetail?.(saved.detailModel);
    }
}

/**
 * Installs the header pill, rail accent dot sync, and canvas selection hooks onto `owner`.
 */
export function installCanvasNodeHint(owner, { rightGroup, before = null } = {}) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.id = 'anomalous-canvas-node-pill';
    pill.className = 'anomalous-canvas-node-pill anomalous-tooltip-target';
    pill.hidden = true;
    pill.dataset.ambTooltipPos = 'bottom';

    const dot = document.createElement('span');
    dot.className = 'anomalous-canvas-node-dot';
    dot.setAttribute('aria-hidden', 'true');
    const nameEl = document.createElement('span');
    nameEl.className = 'anomalous-canvas-node-name';
    const sep = document.createElement('span');
    sep.className = 'anomalous-canvas-node-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';
    const actionEl = document.createElement('span');
    actionEl.className = 'anomalous-canvas-node-action';
    const arrow = document.createElement('span');
    arrow.className = 'anomalous-canvas-node-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    pill.append(dot, nameEl, sep, actionEl, arrow);

    if (rightGroup) {
        if (before && before.parentNode === rightGroup) before.before(pill);
        else rightGroup.appendChild(pill);
    }

    let currentHint = null;
    let currentVisible = false;
    let lastKey = '';
    let rafId = null;

    const syncRail = (hint = currentHint, visible = currentVisible) => {
        for (const [targetPage, btnId] of RAIL_TARGETS) {
            const btn = document.getElementById(btnId);
            if (!btn) continue;
            const active = Boolean(visible && hint && hint.page === targetPage);
            btn.classList.toggle('has-canvas-node', active);
            if (active) {
                if (!btn.dataset.ambBaseTooltip && btn.dataset.ambTooltip) {
                    btn.dataset.ambBaseTooltip = btn.dataset.ambTooltip;
                }
                const action = t(hint.actionKey);
                btn.dataset.ambTooltip = t('canvasHintRailTooltip', { name: hint.name, action });
            } else if (btn.dataset.ambBaseTooltip) {
                btn.dataset.ambTooltip = btn.dataset.ambBaseTooltip;
                delete btn.dataset.ambBaseTooltip;
            }
        }
    };

    const ensureCanvasHooks = () => {
        const canvas = app?.canvas;
        if (!canvas || typeof canvas !== 'object' || canvas._ambCanvasHintHooked) return;
        canvas._ambCanvasHintHooked = true;
        const origSelect = canvas.onNodeSelected;
        canvas.onNodeSelected = function (...args) {
            const res = origSelect ? origSelect.apply(this, args) : undefined;
            scheduleRefresh();
            return res;
        };
        const origDeselect = canvas.onNodeDeselected;
        canvas.onNodeDeselected = function (...args) {
            const res = origDeselect ? origDeselect.apply(this, args) : undefined;
            scheduleRefresh();
            return res;
        };
    };

    const refresh = () => {
        rafId = null;
        ensureCanvasHooks();
        const modalOpen = Boolean(owner.modal?.classList.contains('visible'));
        const page = activePageOf(owner);
        const node = modalOpen ? selectedSingleNode(app.canvas) : null;
        const hint = node ? describeCanvasNodeHint(node, NODE_KINDS) : null;
        const visible = modalOpen && shouldShowCanvasNodeHint(hint, page);
        const lang = window.anomalous_browser_lang || '';
        const key = visible ? `${page}|${hint.id}|${hint.name}|${hint.actionKey}|${lang}` : `hidden|${page || ''}`;

        currentHint = hint;
        currentVisible = visible;
        if (key !== lastKey) {
            lastKey = key;
            pill.hidden = !visible;
            if (visible) {
                const action = t(hint.actionKey);
                const tip = t('canvasHintTooltip', { name: hint.name, action });
                nameEl.textContent = hint.name;
                actionEl.textContent = action;
                pill.dataset.ambTooltip = tip;
                pill.setAttribute('aria-label', tip);
            } else {
                pill.removeAttribute('data-amb-tooltip');
                pill.removeAttribute('aria-label');
            }
        }
        syncRail(hint, visible);
    };

    const scheduleRefresh = () => {
        if (rafId !== null) return;
        if (typeof requestAnimationFrame === 'function') {
            rafId = requestAnimationFrame(() => {
                rafId = null;
                refresh();
            });
        } else {
            refresh();
        }
    };

    pill.onclick = (event) => {
        event?.stopPropagation?.();
        const hint = currentHint;
        if (!hint) return;
        const saved = captureReturnState(owner);
        owner._canvasHintReturn = saved && saved.page !== hint.page ? saved : null;
        owner._canvasHintJumping = true;
        try {
            if (hint.page === 'prompts') owner.goTo?.('prompts');
            else owner.openCurrentNode?.();
        } finally {
            owner._canvasHintJumping = false;
        }
        refresh();
    };

    // Passive sync catches empty-canvas deselect, box selection, node deletion, and undo without polling.
    const onPassiveInteraction = () => {
        if (owner.modal?.classList.contains('visible')) scheduleRefresh();
    };
    window.addEventListener('pointerup', onPassiveInteraction, { passive: true });
    window.addEventListener('keyup', onPassiveInteraction, { passive: true });

    owner.refreshCanvasNodeHint = refresh;
    owner.syncCanvasNodeRailHint = () => syncRail(currentHint, currentVisible);
    owner.clearCanvasHintReturn = () => {
        if (!owner._canvasHintJumping) owner._canvasHintReturn = null;
    };
    owner.returnFromCanvasHint = () => {
        const saved = owner._canvasHintReturn;
        owner._canvasHintReturn = null;
        if (saved) restoreReturnState(owner, saved);
    };

    ensureCanvasHooks();
    return { pill, refresh, syncRail };
}

/**
 * Slim one-click return bar rendered at the top of Current node or Prompt Studio only when
 * entered through the canvas node header pill. Returns null otherwise.
 */
export function createCanvasHintReturnBar(owner, targetPage) {
    const saved = owner?._canvasHintReturn;
    if (!saved?.page || saved.page === targetPage) return null;
    const pageLabel = owner.pageDisplayName?.(saved.page) || saved.page;
    const bar = document.createElement('div');
    bar.className = 'anomalous-canvas-return-bar';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'anomalous-canvas-return-btn';
    btn.textContent = t('canvasHintBackTo', { page: pageLabel });
    btn.onclick = () => owner.returnFromCanvasHint?.();
    bar.appendChild(btn);
    return bar;
}

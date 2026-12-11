/**
 * Anchored floating menus for Current node's word-pack card (ui_lora_words_card.js):
 * - Auto-sync popover ("⚙ 自动"): replaces the awkward <details> block with a viewport-clamped
 *   floating menu on document.body (outside-click & Escape dismiss, live active indicator).
 * - Canvas target box picker: replaces the blind native <select> with an interactive listbox
 *   showing each prompt box's name and live text snippet; hovering or arrow-keying any candidate
 *   immediately highlights that exact node on the canvas.
 */

import { translate as t } from './locales_model_sources.js';
import { materialNodeHeading } from './material_inspector.js';
import { loraSyncPrefs, loraSyncTicks } from './ui_lora_auto_sync.js';

const GEAR_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.3"/><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1"/></svg>';
const MARGIN = 10;

let openState = null;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function nodeLabel(item, targets) {
    const base = `${materialNodeHeading(item.node) || item.node.type} #${item.node.id}`;
    const twin = targets.some(other => other !== item && other.node === item.node);
    return twin ? `${base} · ${item.box.name}` : base;
}

function promptSnippet(item) {
    const text = String(item?.box?.widget?.value ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    return text.length > 58 ? `${text.slice(0, 57)}…` : text;
}

function positionPopover(panel, anchor, align = 'left') {
    const rect = typeof anchor.getBoundingClientRect === 'function'
        ? anchor.getBoundingClientRect()
        : { left: 16, right: 200, top: 80, bottom: 108, width: 184, height: 28 };
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const popRect = typeof panel.getBoundingClientRect === 'function'
        ? panel.getBoundingClientRect()
        : { width: 250, height: 140 };
    const w = popRect.width || 250;
    const h = popRect.height || 140;
    let left = align === 'right' ? rect.right - w : rect.left;
    left = Math.max(MARGIN, Math.min(vw - w - MARGIN, left));
    let top = rect.bottom + 6;
    if (top + h > vh - MARGIN && rect.top - h - 6 >= MARGIN) top = rect.top - h - 6;
    top = Math.max(MARGIN, Math.min(vh - h - MARGIN, top));
    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
}

/** Closes any open word-pack card popover cleanly and optionally restores focus to its trigger. */
export function closeLoraCardPopovers({ restoreFocus = false } = {}) {
    if (!openState) return;
    const { panel, trigger, cleanup, onClose } = openState;
    openState = null;
    cleanup();
    panel.remove();
    trigger.setAttribute('aria-expanded', 'false');
    trigger.classList.remove('is-open');
    onClose?.();
    if (restoreFocus && trigger.isConnected) trigger.focus?.();
}

function openAnchoredPopover({ trigger, className, align = 'left', build, onClose }) {
    const reopening = openState?.trigger === trigger;
    closeLoraCardPopovers();
    if (reopening) return null;

    const panel = el('div', `anomalous-lorapack-popover ${className}`.trim());
    build(panel);
    document.body.append(panel);
    positionPopover(panel, trigger, align);
    trigger.setAttribute('aria-expanded', 'true');
    trigger.classList.add('is-open');

    const onDown = (event) => {
        if (panel.contains(event.target) || trigger.contains(event.target)) return;
        closeLoraCardPopovers();
    };
    const onKey = (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            closeLoraCardPopovers({ restoreFocus: true });
        } else if (event.key === 'Tab') {
            closeLoraCardPopovers();
        }
    };
    const onReflow = () => {
        if (!trigger.isConnected || !panel.isConnected) return closeLoraCardPopovers();
        positionPopover(panel, trigger, align);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onReflow);
    const cleanup = () => {
        document.removeEventListener('pointerdown', onDown, true);
        document.removeEventListener('mousedown', onDown, true);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onReflow);
    };
    openState = { panel, trigger, cleanup, onClose };
    return panel;
}

/** Header button + anchored popover for the remembered auto-sync checkboxes. */
export function createAutoSyncButton({ allowWeight = true, onChange = null }) {
    const btn = el('button', 'anomalous-lorapack-prefs-btn');
    btn.type = 'button';
    btn.title = t('loraPackPrefs');
    btn.setAttribute('aria-label', t('loraPackPrefs'));
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');

    const icon = el('span', 'anomalous-lorapack-prefs-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = GEAR_SVG;
    const dot = el('span', 'anomalous-lorapack-prefs-dot');
    dot.setAttribute('aria-hidden', 'true');
    const syncDot = () => {
        const prefs = loraSyncPrefs();
        const active = prefs.words || (allowWeight && prefs.weight);
        dot.classList.toggle('is-on', active);
        btn.classList.toggle('is-active', active);
    };
    syncDot();
    btn.append(icon, el('span', '', t('loraPackAutoBtn')), dot);
    btn.onclick = () => {
        openAnchoredPopover({
            trigger: btn, className: 'is-prefs', align: 'right',
            build: (panel) => {
                panel.setAttribute('role', 'dialog');
                panel.setAttribute('aria-label', t('loraPackPrefs'));
                panel.append(
                    el('div', 'anomalous-lorapack-pop-head', t('loraPackAutoTitle')),
                    loraSyncTicks({
                        showWeight: allowWeight,
                        onChange: (prefs) => { syncDot(); onChange?.(prefs); },
                    }),
                );
            },
        });
    };
    return btn;
}

/** Interactive prompt-box target bar with live canvas hover highlight & snippet preview. */
export function createTargetPicker({ target, targets, onChoose, onHoverNode, onLeaveNode, onLocateNode }) {
    const row = el('div', 'anomalous-lorawords-where');
    if (!targets.length) {
        row.append(el('span', 'anomalous-lorawords-where-text', t('loraCopyOnly')));
        return row;
    }
    const bindHoverLocate = (control, targetNode, clickLocates = true) => {
        control.addEventListener('mouseenter', () => onHoverNode(targetNode.id));
        control.addEventListener('mouseleave', () => onLeaveNode());
        control.addEventListener('focus', () => onHoverNode(targetNode.id));
        control.addEventListener('blur', () => onLeaveNode());
        if (clickLocates) control.addEventListener('click', () => onLocateNode(targetNode.id));
    };

    if (targets.length === 1) {
        const locate = el('button', 'anomalous-lorawords-target-btn', `⌖ ${t('loraSyncTarget', { node: nodeLabel(target, targets) })}`);
        locate.type = 'button';
        locate.title = t('loraPackLocateHint');
        bindHoverLocate(locate, target.node, true);
        row.append(locate);
        return row;
    }

    const label = el('span', 'anomalous-lorawords-where-label', t('loraTargetBox'));
    const trigger = el('button', 'anomalous-lorawords-target-pick');
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.title = t('loraPackTargetHint');
    trigger.append(
        el('span', 'anomalous-lorawords-target-name', nodeLabel(target, targets)),
        el('span', 'anomalous-lorawords-target-caret', '▾'),
    );
    bindHoverLocate(trigger, target.node, false);

    const openMenu = (focusFirst = false) => {
        const panel = openAnchoredPopover({
            trigger, className: 'is-targets', align: 'left',
            onClose: () => onLeaveNode(),
            build: (box) => {
                box.setAttribute('role', 'listbox');
                box.setAttribute('aria-label', t('loraTargetBox'));
                box.append(el('div', 'anomalous-lorapack-pop-head', t('loraPackTargetHint')));
                const list = el('div', 'anomalous-target-opts');
                const optionButtons = [];
                targets.forEach((item) => {
                    const selected = item === target;
                    const optRow = el('div', `anomalous-target-opt${selected ? ' is-selected' : ''}`);
                    const main = el('button', 'anomalous-target-opt-main');
                    main.type = 'button';
                    main.setAttribute('role', 'option');
                    main.setAttribute('aria-selected', String(selected));
                    const titleRow = el('span', 'anomalous-target-opt-title');
                    titleRow.append(
                        el('span', 'anomalous-target-opt-check', selected ? '✓' : ''),
                        el('span', 'anomalous-target-opt-name', nodeLabel(item, targets)),
                    );
                    const snippet = promptSnippet(item);
                    const snipEl = el('span', `anomalous-target-opt-snip${snippet ? '' : ' is-empty'}`, snippet || t('loraPackTargetEmpty'));
                    main.append(titleRow, snipEl);
                    main.addEventListener('mouseenter', () => onHoverNode(item.node.id));
                    main.addEventListener('focus', () => onHoverNode(item.node.id));
                    main.onclick = () => {
                        closeLoraCardPopovers({ restoreFocus: false });
                        onChoose(item);
                    };

                    const loc = el('button', 'anomalous-target-opt-loc', '⌖');
                    loc.type = 'button';
                    loc.title = t('loraPackLocateHint');
                    loc.setAttribute('aria-label', `${t('loraPackLocate')} ${nodeLabel(item, targets)}`);
                    loc.addEventListener('mouseenter', () => onHoverNode(item.node.id));
                    loc.onclick = (event) => {
                        event.stopPropagation();
                        onLocateNode(item.node.id);
                    };

                    optRow.addEventListener('mouseleave', () => onLeaveNode());
                    optRow.append(main, loc);
                    optionButtons.push(main);
                    list.append(optRow);
                });
                box.addEventListener('keydown', (event) => {
                    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !optionButtons.length) return;
                    event.preventDefault();
                    const cur = optionButtons.indexOf(document.activeElement);
                    const next = event.key === 'Home' ? 0 : event.key === 'End' ? optionButtons.length - 1
                        : (cur + (event.key === 'ArrowUp' ? -1 : 1) + optionButtons.length) % optionButtons.length;
                    optionButtons[next].focus?.();
                });
                box.append(list);
                if (focusFirst && optionButtons.length) {
                    const active = optionButtons.find(b => b.getAttribute('aria-selected') === 'true') || optionButtons[0];
                    queueMicrotask(() => active.focus?.());
                }
            },
        });
        return panel;
    };

    trigger.onclick = (event) => openMenu(event.detail === 0);
    trigger.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (trigger.getAttribute('aria-expanded') !== 'true') openMenu(true);
        }
    });

    const locate = el('button', 'anomalous-lorawords-locate', '⌖');
    locate.type = 'button';
    locate.title = t('loraPackLocateHint');
    locate.setAttribute('aria-label', t('loraPackLocate'));
    bindHoverLocate(locate, target.node, true);

    row.append(label, trigger, locate);
    return row;
}

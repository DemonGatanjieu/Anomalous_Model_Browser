/**
 * Hover/focus preview popover for word packs (WCAG 1.4.13: delayed show, hoverable, Escape-dismissible,
 * viewport-clamped on document.body at --amb-z-top) and the compact pack chooser in the model picker's
 * footer when a selected model has several word packs.
 */

import { translate as t } from './locales_model_sources.js';
import { wordIn, wordPacks } from './lora_words.js';

const SHOW_DELAY_MS = 180;
const HIDE_DELAY_MS = 120;
const MAX_WORDS = 8;
const POPOVER_ID = 'anomalous-pack-popover';

let popover = null;
let activeTrigger = null;
let prevDescribedBy = null;
let showTimer = 0;
let hideTimer = 0;
let globalBound = false;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const packLabel = (pack, index) => pack.name || (index === 0 ? t('loraPackDefault') : t('loraPackNth', { n: index + 1 }));

function clearTimers() {
    if (showTimer) { clearTimeout(showTimer); showTimer = 0; }
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; }
}

function restoreAria() {
    if (!activeTrigger) return;
    if (prevDescribedBy) activeTrigger.setAttribute('aria-describedby', prevDescribedBy);
    else activeTrigger.removeAttribute('aria-describedby');
    activeTrigger = null;
    prevDescribedBy = null;
}

/** Closes the floating pack preview immediately. */
export function hidePackPreview() {
    clearTimers();
    restoreAria();
    if (popover) {
        popover.hidden = true;
        popover.replaceChildren();
    }
}

function ensurePopover() {
    if (popover?.isConnected) return popover;
    popover = el('div', 'anomalous-pack-popover');
    popover.id = POPOVER_ID;
    popover.setAttribute('role', 'tooltip');
    popover.hidden = true;
    popover.addEventListener('mouseenter', clearTimers);
    popover.addEventListener('mouseleave', () => scheduleHide());
    document.body.append(popover);
    if (!globalBound) {
        globalBound = true;
        window.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || !popover || popover.hidden) return;
            event.stopPropagation();
            hidePackPreview();
        }, true);
        window.addEventListener('scroll', hidePackPreview, true);
        window.addEventListener('resize', hidePackPreview);
    }
    return popover;
}

function scheduleHide() {
    clearTimers();
    hideTimer = setTimeout(hidePackPreview, HIDE_DELAY_MS);
}

function placePopover(box, anchor) {
    if (typeof anchor.getBoundingClientRect !== 'function') return;
    const rect = anchor.getBoundingClientRect();
    const width = box.offsetWidth || 240;
    const height = box.offsetHeight || 80;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const gap = 8;
    const above = rect.top - height - gap;
    const below = rect.bottom + gap;
    const top = above >= 8 ? above : (below + height <= vh - 8 ? below : Math.max(8, vh - height - 8));
    const left = Math.min(Math.max(8, rect.left), Math.max(8, vw - width - 8));
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
    box.dataset.side = above >= 8 ? 'top' : 'bottom';
}

function openPreview(trigger, spec) {
    if (!trigger?.isConnected || !spec) return;
    const words = spec.words || [];
    if (!words.length && spec.weight === null) return;
    const box = ensurePopover();
    restoreAria();
    activeTrigger = trigger;
    prevDescribedBy = trigger.getAttribute('aria-describedby');
    trigger.setAttribute('aria-describedby', POPOVER_ID);

    box.replaceChildren();
    const head = el('div', 'anomalous-pack-popover-head');
    head.append(el('strong', 'anomalous-pack-popover-name', spec.name || t('loraPackDefault')));
    if (spec.showWeight && typeof spec.weight === 'number') {
        head.append(el('span', 'anomalous-pack-popover-weight', t('loraWordsWeightIs', { weight: spec.weight })));
    }
    if (spec.hasTarget && words.length) {
        const have = words.filter(word => wordIn(spec.text || '', word)).length;
        const kind = have === words.length ? 'is-in' : have > 0 ? 'is-partial' : 'is-out';
        const label = have === words.length ? t('loraPackStateIn') : have > 0 ? t('loraPackStatePartial', { have, total: words.length }) : t('loraPackStateOut');
        head.append(el('span', `anomalous-pack-popover-state ${kind}`, label));
    }
    box.append(head);

    if (words.length) {
        const list = el('div', 'anomalous-pack-popover-words');
        for (const word of words.slice(0, MAX_WORDS)) {
            const inside = spec.hasTarget && wordIn(spec.text || '', word);
            list.append(el('span', inside ? 'anomalous-pack-popover-word is-in' : 'anomalous-pack-popover-word', word));
        }
        if (words.length > MAX_WORDS) {
            list.append(el('span', 'anomalous-pack-popover-more', t('loraPackMoreWords', { count: words.length - MAX_WORDS })));
        }
        box.append(list);
    }
    box.hidden = false;
    placePopover(box, trigger);
}

/** Attaches a delayed hover / focus preview of a word pack to `trigger`. */
export function bindPackPreview(trigger, getSpec) {
    let pressed = false;
    const start = (delay) => {
        clearTimers();
        if (delay <= 0) { openPreview(trigger, getSpec()); return; }
        showTimer = setTimeout(() => openPreview(trigger, getSpec()), delay);
    };
    trigger.addEventListener('pointerdown', () => { pressed = true; hidePackPreview(); });
    trigger.addEventListener('pointerup', () => { pressed = false; });
    trigger.addEventListener('mouseenter', () => start(SHOW_DELAY_MS));
    trigger.addEventListener('mouseleave', () => { pressed = false; scheduleHide(); });
    trigger.addEventListener('focus', () => { if (!pressed) start(0); });
    trigger.addEventListener('blur', () => { pressed = false; scheduleHide(); });
    trigger.addEventListener('click', hidePackPreview);
}

/**
 * Compact footer pack chooser for the model picker (ui_node_model_picker.js). Shows only when at least
 * one chosen model has 2+ user word packs; hovering any pack previews its words.
 */
export function createPickerPackBar() {
    const bar = el('div', 'anomalous-picker-packs');
    bar.hidden = true;
    const picked = new Map(); // model path -> pack index (0..n-1) or -1 (no words)

    function update({ chosen = [], modelInfo = {}, showWeight = true, getName = p => p }) {
        hidePackPreview();
        const items = chosen.map(path => ({ path, packs: wordPacks(modelInfo[path]?.metadata || {}) })).filter(item => item.packs.length > 1);
        bar.replaceChildren();
        bar.hidden = !items.length;
        if (!items.length) return;
        bar.append(el('span', 'anomalous-picker-packs-label', t('pickerPackChoose')));
        if (items.length === 1) {
            const { path, packs } = items[0];
            const current = picked.has(path) ? picked.get(path) : 0;
            const safe = current >= packs.length ? 0 : current;
            picked.set(path, safe);
            const row = el('div', 'anomalous-picker-packs-row');
            packs.forEach((pack, index) => {
                const btn = el('button', 'anomalous-lorawords-btn anomalous-lorapack-tab', packLabel(pack, index));
                btn.type = 'button';
                btn.setAttribute('aria-pressed', String(safe === index));
                btn.onclick = () => { picked.set(path, index); update({ chosen, modelInfo, showWeight, getName }); };
                bindPackPreview(btn, () => ({ name: packLabel(pack, index), words: pack.words, weight: pack.weight, showWeight, hasTarget: false }));
                row.append(btn);
            });
            const none = el('button', 'anomalous-lorawords-btn anomalous-lorapack-tab is-quiet', t('pickerPackNone'));
            none.type = 'button';
            none.setAttribute('aria-pressed', String(safe === -1));
            none.onclick = () => { picked.set(path, -1); update({ chosen, modelInfo, showWeight, getName }); };
            row.append(none);
            bar.append(row);
            return;
        }
        const row = el('div', 'anomalous-picker-packs-row');
        for (const { path, packs } of items) {
            const current = picked.has(path) ? picked.get(path) : 0;
            const safe = current >= packs.length ? 0 : current;
            picked.set(path, safe);
            const wrap = el('label', 'anomalous-picker-pack-multi');
            wrap.append(el('span', 'anomalous-picker-pack-model', getName(path).replace(/\.[^.]+$/, '')));
            const select = el('select', 'anomalous-picker-pack-select');
            packs.forEach((pack, index) => {
                const option = el('option', '', packLabel(pack, index));
                option.value = String(index);
                option.selected = safe === index;
                select.append(option);
            });
            const off = el('option', '', t('pickerPackNone'));
            off.value = '-1';
            off.selected = safe === -1;
            select.append(off);
            select.onchange = () => picked.set(path, Number(select.value));
            bindPackPreview(select, () => {
                const idx = picked.get(path) ?? 0;
                return idx >= 0 && packs[idx] ? { name: packLabel(packs[idx], idx), words: packs[idx].words, weight: packs[idx].weight, showWeight, hasTarget: false } : null;
            });
            wrap.append(select);
            row.append(wrap);
        }
        bar.append(row);
    }

    return {
        element: bar,
        update,
        choices: () => new Map(picked),
        dispose: hidePackPreview,
    };
}

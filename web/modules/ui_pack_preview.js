/**
 * Hover/focus preview of word packs (ui_hover_preview.js) and the compact pack chooser in the model picker's
 * footer when a selected model has several word packs.
 */

import { translate as t } from './locales_model_sources.js';
import { wordIn, wordPacks } from './lora_words.js';
import { el } from './ui_dom.js';
import { hoverPreview } from './ui_hover_preview.js';

const MAX_WORDS = 8;
const preview = hoverPreview({ id: 'anomalous-pack-popover', className: 'anomalous-pack-popover' });

/** Closes the floating pack preview immediately. */
export const hidePackPreview = preview.hide;

/** What a pack is called: its name, else its place. */
export const packLabel = (pack, index) => pack.name || (index === 0 ? t('loraPackDefault') : t('loraPackNth', { n: index + 1 }));

/** Puts a pack's name, weight and first words into `box`; false when there is nothing to show. */
function fill(box, spec) {
    const words = spec?.words || [];
    if (!spec || !words.length && spec.weight === null) return false;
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
    return true;
}

/** Attaches a delayed hover / focus preview of a word pack to `trigger`. */
export const bindPackPreview = (trigger, getSpec) => preview.bind(trigger, box => fill(box, getSpec()));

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

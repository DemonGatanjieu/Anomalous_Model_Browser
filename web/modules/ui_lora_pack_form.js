/**
 * Compact centered modal dialog for creating or editing a model's word pack (called from Current
 * node's card, ui_lora_words_card.js). Mounted on document.body so it never cramps the narrow
 * docked sidebar or shifts the works strip underneath. Supports cherry-picking or bulk-inserting
 * official trigger words, IME-safe Enter submit, validation with aria-invalid, and AMB's own
 * discard confirmation when closing a dirty draft via Escape or backdrop click.
 */

import { translate as t } from './locales_model_sources.js';
import { splitWords } from './lora_words.js';
import { anomalousConfirm } from './ui_dialog.js';

let dialogSeq = 0;
let activeClose = null;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const normWords = text => splitWords(text).join(', ');

/**
 * Opens the centered word-pack modal on document.body.
 * `onSave(pack, put)` may return a boolean or Promise<boolean>; modal closes on truthy return.
 */
export function openLoraPackDialog({ pack = null, modelTitle = '', official = [], allowWeight = true, anchor = null, onSave }) {
    activeClose?.(true);

    let busy = false;
    let asking = false;
    const seq = ++dialogSeq;

    const overlay = el('div', 'anomalous-medit-overlay anomalous-pack-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const dialog = el('div', 'anomalous-medit anomalous-pack-dialog');
    overlay.append(dialog);

    const head = el('div', 'anomalous-medit-head');
    const titles = el('div', 'anomalous-medit-titles');
    const heading = el('h3', '', t(pack ? 'loraPackDialogEdit' : 'loraPackDialogNew'));
    heading.id = `anomalous-pack-title-${seq}`;
    const intro = el('p', 'anomalous-medit-sub', t('loraPackDialogIntro'));
    intro.id = `anomalous-pack-intro-${seq}`;
    overlay.setAttribute('aria-labelledby', heading.id);
    overlay.setAttribute('aria-describedby', intro.id);
    titles.append(heading, intro);
    if (modelTitle) {
        const meta = el('div', 'anomalous-medit-meta');
        meta.append(el('span', 'anomalous-medit-file', modelTitle));
        titles.append(meta);
    }
    const shut = el('button', 'anomalous-medit-close', '×');
    shut.type = 'button';
    shut.setAttribute('aria-label', t('modelEditClose'));
    shut.onclick = () => void closeOrAsk();
    head.append(titles, shut);

    const form = el('form', 'anomalous-lorapack-form anomalous-pack-dialog-form');
    form.noValidate = true;
    const body = el('div', 'anomalous-pack-dialog-body');

    const initialName = pack?.name || '';
    const initialWords = (pack?.words || []).join(', ');
    const initialWeight = pack?.weight ?? null;

    const name = el('input', 'anomalous-medit-input anomalous-lorapack-name');
    name.type = 'text';
    name.maxLength = 40;
    name.value = initialName;
    name.placeholder = t('loraPackNameHint');
    name.id = `anomalous-pack-name-${seq}`;

    const words = el('textarea', 'anomalous-medit-input anomalous-lorapack-words'); // scroll-clip: none
    words.rows = 4;
    words.maxLength = 1000;
    words.value = initialWords;
    words.placeholder = official.length ? official.join(', ') : t('loraWordsPlaceholder');
    words.id = `anomalous-pack-words-${seq}`;

    const field = (labelText, input, ...extra) => {
        const wrap = el('div', 'anomalous-medit-field');
        const label = el('label', 'anomalous-medit-label', labelText);
        label.htmlFor = input.id;
        wrap.append(label, input, ...extra);
        return wrap;
    };

    const wordExtras = [];
    const syncOfficialChips = [];
    if (official.length) {
        const box = el('div', 'anomalous-pack-official');
        const top = el('div', 'anomalous-pack-official-head');
        top.append(el('span', 'anomalous-medit-hint', t('loraPackPickOfficial')));
        const take = el('button', 'anomalous-lorawords-btn anomalous-lorapack-take', t('loraPackTakeOfficial'));
        take.type = 'button';
        take.onclick = () => {
            words.value = splitWords([...official, words.value].join(',')).join(', ');
            words.value += words.value ? ', ' : '';
            syncAllChips();
            words.focus?.();
            words.setSelectionRange?.(words.value.length, words.value.length);
        };
        top.append(take);
        const chips = el('div', 'anomalous-pack-official-list');
        official.forEach((word) => {
            const chip = el('button', 'anomalous-pack-official-chip', word);
            chip.type = 'button';
            const sync = () => {
                const has = splitWords(words.value).some(item => item.toLowerCase() === word.toLowerCase());
                chip.classList.toggle('is-added', has);
                chip.setAttribute('aria-pressed', String(has));
            };
            chip.onclick = () => {
                const list = splitWords(words.value);
                const exists = list.some(item => item.toLowerCase() === word.toLowerCase());
                const next = exists ? list.filter(item => item.toLowerCase() !== word.toLowerCase()) : [...list, word];
                words.value = next.join(', ');
                syncAllChips();
                words.focus?.();
            };
            syncOfficialChips.push(sync);
            chips.append(chip);
        });
        box.append(top, chips);
        wordExtras.push(box);
    }
    const syncAllChips = () => syncOfficialChips.forEach(fn => fn());
    words.addEventListener('input', () => {
        words.removeAttribute('aria-invalid');
        syncAllChips();
    });
    syncAllChips();

    let weight = null;
    if (allowWeight) {
        weight = el('input', 'anomalous-medit-input anomalous-lorapack-weight');
        weight.type = 'number';
        weight.step = '0.05';
        weight.min = '-10';
        weight.max = '10';
        weight.inputMode = 'decimal';
        weight.placeholder = '0.8';
        weight.value = initialWeight ?? '';
        weight.id = `anomalous-pack-weight-${seq}`;
        weight.addEventListener('input', () => weight.removeAttribute('aria-invalid'));
    }

    const note = el('p', 'anomalous-lorapack-note');
    note.setAttribute('role', 'alert');
    note.hidden = true;

    body.append(field(t('loraPackName'), name), field(t('loraPackWords'), words, ...wordExtras));
    if (weight) body.append(field(t('loraPackWeight'), weight));
    body.append(note);

    const foot = el('div', 'anomalous-medit-foot anomalous-lorapack-foot');
    const cancel = el('button', 'anomalous-medit-cancel', t('loraPackCancel'));
    cancel.type = 'button';
    cancel.onclick = () => void closeOrAsk();
    const save = el('button', 'anomalous-lorawords-btn anomalous-lorapack-save', t('loraPackSave'));
    save.type = 'submit';
    const put = el('button', 'anomalous-lorawords-btn is-main anomalous-lorapack-put', t('loraPackSaveAndPut'));
    put.type = 'button';
    put.onclick = () => void submit(true);
    foot.append(cancel, save, put);

    form.append(body, foot);
    dialog.append(head, form);

    const readWeight = () => (!weight || weight.value.trim() === '' ? null : Number(weight.value));
    const dirty = () => name.value.trim() !== initialName.trim()
        || normWords(words.value) !== normWords(initialWords)
        || (allowWeight && readWeight() !== initialWeight);

    const close = (silent = false) => {
        if (activeClose === close) activeClose = null;
        overlay.remove();
        if (!silent && anchor?.isConnected) anchor.focus?.();
    };
    activeClose = close;

    async function closeOrAsk() {
        if (busy) return;
        if (!dirty()) return close();
        if (asking) return;
        asking = true;
        const back = document.activeElement;
        const drop = await anomalousConfirm(t('modelEditDiscardText'), t('modelEditDiscardTitle'), {
            okLabel: t('modelEditDiscard'), cancelLabel: t('modelEditKeepEditing'),
        });
        asking = false;
        if (!overlay.isConnected) return;
        if (drop) close();
        else (back?.isConnected && overlay.contains(back) ? back : words).focus?.();
    }

    const setBusy = (on) => {
        busy = on;
        for (const btn of [shut, cancel, save, put]) btn.disabled = on;
        save.textContent = t(on ? 'loraPackSaving' : 'loraPackSave');
    };

    const read = () => {
        const value = readWeight();
        const picked = { name: name.value.trim(), words: splitWords(words.value), weight: value };
        words.removeAttribute('aria-invalid');
        weight?.removeAttribute('aria-invalid');
        if (weight && value !== null && !(Number.isFinite(value) && value >= -10 && value <= 10)) {
            weight.setAttribute('aria-invalid', 'true');
            return { error: t('loraPackBadWeight'), focus: weight };
        }
        if (!picked.words.length && value === null) {
            words.setAttribute('aria-invalid', 'true');
            return { error: t('loraPackNeedWords'), focus: words };
        }
        return { pack: picked };
    };

    async function submit(applyNow) {
        if (busy) return;
        const { pack: picked, error, focus } = read();
        note.hidden = !error;
        note.textContent = error || '';
        if (error) return focus.focus?.();
        setBusy(true);
        try {
            const ok = await onSave(picked, applyNow);
            if (ok !== false) close();
            else if (overlay.isConnected) setBusy(false);
        } catch (err) {
            if (!overlay.isConnected) return;
            setBusy(false);
            note.hidden = false;
            note.textContent = t('loraPackSaveFailed', { error: err?.message || String(err) });
        }
    }

    form.onsubmit = (event) => {
        event.preventDefault();
        void submit(false);
    };
    overlay.addEventListener('mousedown', (event) => {
        if (event.target === overlay) void closeOrAsk();
    });
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            void closeOrAsk();
        } else if (event.key === 'Enter' && event.isComposing) {
            event.preventDefault();
        } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit(false);
        }
    });

    document.body.append(overlay);
    queueMicrotask(() => (pack ? words : name).focus?.());
    return { overlay, form, close };
}

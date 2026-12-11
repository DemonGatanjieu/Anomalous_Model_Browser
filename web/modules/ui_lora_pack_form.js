/**
 * The form for one of a LoRA's word packs, in Current node's card (ui_lora_words_card.js): an optional
 * name, its words (the trigger words the LoRA comes with brought in at the front with one button, the
 * user's own after them), an optional recommended strength, and Cancel / Save / Save and put in the
 * prompt. Checked here (some words or a strength; a strength from -10 to 10), said under it, never in a
 * dialog. Saving is the card's: `onSave(pack, put)` with pack { name, words: [...], weight }.
 */

import { translate as t } from './locales.js';
import { splitWords } from './lora_words.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function labelled(label, control, ...under) {
    const row = el('label', 'anomalous-lorapack-field');
    row.append(el('span', 'anomalous-lorapack-label', label), control, ...under);
    return row;
}

/** The form for `pack` (null: a new one); `official`: the model's own trigger words; `allowWeight`: LoRA strength input. */
export function loraPackForm({ pack = null, official = [], allowWeight = true, onSave, onCancel }) {
    const form = el('form', 'anomalous-lorapack-form');
    form.noValidate = true;
    const name = el('input', 'anomalous-lorapack-name');
    name.maxLength = 40;
    name.value = pack?.name || '';
    name.placeholder = t('loraPackNameHint');
    const words = el('textarea', 'anomalous-lorapack-words'); // scroll-clip: none — it grows with its words
    words.rows = 2;
    words.maxLength = 1000;
    words.value = (pack?.words || []).join(', ');
    words.placeholder = official.length ? official.join(', ') : t('loraWordsPlaceholder');
    const under = [];
    if (official.length) {
        const take = el('button', 'anomalous-lorawords-btn anomalous-lorapack-take', t('loraPackTakeOfficial'));
        take.type = 'button';
        take.onclick = () => {
            words.value = splitWords([...official, words.value].join(',')).join(', ');
            words.value += words.value ? ', ' : '';
            words.focus();
            words.setSelectionRange?.(words.value.length, words.value.length);
        };
        under.push(take);
    }
    const weight = allowWeight ? el('input', 'anomalous-lorapack-weight') : null;
    if (weight) {
        weight.type = 'number';
        weight.step = '0.05';
        weight.min = '-10';
        weight.max = '10';
        weight.inputMode = 'decimal';
        weight.placeholder = '0.8';
        weight.value = pack?.weight ?? '';
    }
    const note = el('p', 'anomalous-lorapack-note');
    note.setAttribute('role', 'alert');
    note.hidden = true;

    const read = () => {
        const value = !weight || weight.value.trim() === '' ? null : Number(weight.value);
        const picked = { name: name.value.trim(), words: splitWords(words.value), weight: value };
        weight?.removeAttribute('aria-invalid');
        if (weight && value !== null && !(Number.isFinite(value) && value >= -10 && value <= 10)) {
            weight.setAttribute('aria-invalid', 'true');
            return { error: t('loraPackBadWeight'), focus: weight };
        }
        if (!picked.words.length && value === null) return { error: t('loraPackNeedWords'), focus: words };
        return { pack: picked };
    };
    const submit = (put) => {
        const { pack: picked, error, focus } = read();
        note.hidden = !error;
        note.textContent = error || '';
        if (error) return focus.focus();
        onSave(picked, put);
    };
    form.onsubmit = event => {
        event.preventDefault();
        submit(false); // Enter: saved, not put in
    };

    const foot = el('div', 'anomalous-lorawords-actions anomalous-lorapack-foot');
    const cancel = el('button', 'anomalous-lorawords-btn', t('loraPackCancel'));
    cancel.type = 'button';
    cancel.onclick = onCancel;
    const save = el('button', 'anomalous-lorawords-btn anomalous-lorapack-save', t('loraPackSave'));
    save.type = 'submit';
    const put = el('button', 'anomalous-lorawords-btn is-main anomalous-lorapack-put', t('loraPackSaveAndPut'));
    put.type = 'button';
    put.onclick = () => submit(true);
    foot.append(cancel, save, put);
    const fields = [labelled(t('loraPackName'), name), labelled(t('loraPackWords'), words, ...under)];
    if (weight) fields.push(labelled(t('loraPackWeight'), weight));
    form.append(...fields, note, foot);
    form.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onCancel();
    });
    queueMicrotask(() => (pack ? words : name).focus?.());
    return form;
}

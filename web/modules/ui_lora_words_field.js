/**
 * The model editor's two fields for a LoRA (ui_model_editor.js): its default word pack (the words that go in
 * the prompt with it, comma parted; Civitai's or a link's trigger words shown as the placeholder and
 * taken in with one button, never on their own) and the strength the user recommends. Kept in the
 * user's layer (prompt_words, prompt_weight: the first of its packs, the others kept by Current node's
 * card, ui_lora_words_card.js, which a line here points to); a field left as it was is not sent. Saving
 * forgets the packs read elsewhere (lora_words_data.js).
 */

import { translate as t } from './locales.js';
import { splitWords, wordPack, wordPacks } from './lora_words.js';
import { forgetLoraPacks } from './lora_words_data.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const tidy = text => splitWords(text).join(', ');

/**
 * Adds the fields to `parent` through `field(parent, label, control, under, input)` (the editor's).
 * `allowWeight`: false for base models (Checkpoint / UNet / GGUF), hiding the LoRA strength input.
 * Returns { dirty(), request(), invalid() (the input to fix, or null), clear() (for Reset) }.
 */
export function loraWordsFields(parent, meta, field, { allowWeight = true } = {}) {
    const shown = wordPack({ ...meta, prompt_words: '' }).words;
    const wordsInput = el('textarea', 'anomalous-medit-input anomalous-medit-lora-words');
    wordsInput.rows = 2;
    wordsInput.maxLength = 1000;
    wordsInput.value = meta.prompt_words || '';
    wordsInput.placeholder = shown.length ? shown.join(', ') : t('loraWordsPlaceholder');
    const under = [];
    if (shown.length) {
        const take = el('button', 'anomalous-medit-fetch anomalous-medit-take-words', t('loraWordsTake'));
        take.type = 'button';
        take.onclick = () => {
            wordsInput.value = tidy([wordsInput.value, ...shown].join(','));
            wordsInput.focus();
        };
        under.push(take);
    }
    under.push(el('small', 'anomalous-medit-hint', t('loraWordsHint')));
    const more = wordPacks(meta).length - 1;
    under.push(el('small', 'anomalous-medit-hint anomalous-medit-lora-packs', more > 0 ? t('loraWordsEditorMore', { count: more }) : t('loraWordsEditorWhere')));
    field(parent, t('loraWordsField'), wordsInput, under);

    let weightInput = null;
    if (allowWeight) {
        weightInput = el('input', 'anomalous-medit-input anomalous-medit-lora-weight');
        weightInput.type = 'number';
        weightInput.step = '0.05';
        weightInput.min = '-10';
        weightInput.max = '10';
        weightInput.inputMode = 'decimal';
        weightInput.value = meta.prompt_weight ?? '';
        weightInput.placeholder = '0.8';
        field(parent, t('loraWeightField'), weightInput, [el('small', 'anomalous-medit-hint', t('loraWeightHint'))]);
    }

    const weight = () => (!weightInput || weightInput.value.trim() === '' ? null : Number(weightInput.value));
    const wordsChanged = () => tidy(wordsInput.value) !== tidy(meta.prompt_words || '');
    const weightChanged = () => Boolean(weightInput) && weight() !== (meta.prompt_weight ?? null);
    return {
        dirty: () => wordsChanged() || weightChanged(),
        invalid: () => {
            if (!weightInput) return null;
            const value = weight();
            return value === null || (Number.isFinite(value) && value >= -10 && value <= 10) ? null : weightInput;
        },
        request() {
            const sent = {};
            if (wordsChanged()) sent.prompt_words = tidy(wordsInput.value);
            if (weightChanged()) sent.prompt_weight = weight();
            if (Object.keys(sent).length) forgetLoraPacks();
            return sent;
        },
        clear: () => {
            forgetLoraPacks();
            return { prompt_words: '', prompt_weight: null, prompt_packs: [] };
        },
    };
}

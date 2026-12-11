/**
 * The model editor's standalone "Word packs" tab (ui_model_editor.js): manages ALL word packs
 * for a LoRA (words + optional recommended strength) or base model (Checkpoint / UNet / GGUF,
 * words only). Supports creating, editing, reordering default (first pack), removing packs,
 * and toggling/importing official trigger words — all staged in memory until Save writes
 * `prompt_packs` via POST /anomalous/update_metadata and invalidates `lora_words_data.js`.
 */

import { translate as t } from './locales_model_sources.js';
import { officialWords, splitWords, wordPacks } from './lora_words.js';
import { forgetLoraPacks } from './lora_words_data.js';

const PACKS_MAX = 12;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const tidy = text => splitWords(text).join(', ');
const packSnapshot = (items, allowWeight) => JSON.stringify(items.map(item => ({
    name: String(item.name || '').trim(),
    words: tidy(item.wordsText),
    weight: allowWeight ? parseWeight(item.weightText) : null,
})));

function parseWeight(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return null;
    const num = Number(text);
    return Number.isFinite(num) ? num : NaN;
}

/**
 * Renders the full multi-pack manager inside `parent`.
 * Returns { count(), dirty(), invalid() ({ message, focus } | null), request(), clear() }.
 */
export function loraWordsFields(parent, meta, _field, { allowWeight = true, onChange = null } = {}) {
    const official = officialWords(meta);
    const initialList = wordPacks(meta).map(pack => ({
        name: pack.name || '',
        wordsText: (pack.words || []).join(', '),
        weightText: allowWeight && pack.weight !== null && pack.weight !== undefined ? String(pack.weight) : '',
    }));
    const initialSig = packSnapshot(initialList, allowWeight);
    const drafts = initialList.map(item => ({ ...item }));

    const root = el('div', 'anomalous-medit-packs');
    const head = el('div', 'anomalous-medit-packs-head');
    head.append(el('p', 'anomalous-medit-hint', t('modelEditPacksIntro')));
    const addBtn = el('button', 'anomalous-medit-fetch anomalous-medit-packs-add', t('loraPackNew'));
    addBtn.type = 'button';
    head.append(addBtn);

    const listEl = el('div', 'anomalous-medit-packs-list');
    root.append(head, listEl);
    parent.append(root);

    let rowRefs = [];
    const notify = () => onChange?.({ count: drafts.length, dirty: dirty() });

    const addPack = (seedWords = '', focusWords = false) => {
        if (drafts.length >= PACKS_MAX) return;
        drafts.push({ name: '', wordsText: seedWords, weightText: '' });
        render();
        notify();
        const target = rowRefs.at(-1);
        (focusWords ? target?.wordsInput : target?.nameInput)?.focus?.();
    };
    addBtn.onclick = () => addPack('', false);

    function render() {
        listEl.replaceChildren();
        rowRefs = [];
        addBtn.hidden = drafts.length >= PACKS_MAX;

        if (!drafts.length) {
            const empty = el('div', 'anomalous-medit-packs-empty');
            empty.append(el('p', 'anomalous-medit-hint', t('modelEditPacksEmpty')));
            const acts = el('div', 'anomalous-source-actions');
            const fresh = el('button', 'anomalous-medit-fetch', t('loraPackCreate'));
            fresh.type = 'button';
            fresh.onclick = () => addPack('', false);
            acts.append(fresh);
            if (official.length) {
                const seed = el('button', 'anomalous-medit-fetch', t('modelEditPacksSeedOfficial'));
                seed.type = 'button';
                seed.onclick = () => addPack(official.join(', '), true);
                acts.append(seed);
            }
            empty.append(acts);
            listEl.append(empty);
            return;
        }

        drafts.forEach((draft, index) => {
            const card = el('div', `anomalous-medit-pack-card${index === 0 ? ' is-default' : ''}`);
            const top = el('div', 'anomalous-medit-pack-top');
            const badge = el('span', `anomalous-medit-pack-badge${index === 0 ? ' is-default' : ''}`,
                index === 0 ? t('loraPackDefault') : t('loraPackNth', { n: index + 1 }));

            const nameInput = el('input', 'anomalous-medit-input anomalous-medit-pack-name');
            nameInput.type = 'text';
            nameInput.maxLength = 40;
            nameInput.value = draft.name;
            nameInput.placeholder = t('loraPackNameHint');
            nameInput.setAttribute('aria-label', t('loraPackName'));
            nameInput.oninput = () => {
                draft.name = nameInput.value;
                notify();
            };

            let weightInput = null;
            if (allowWeight) {
                weightInput = el('input', 'anomalous-medit-input anomalous-medit-pack-weight');
                weightInput.type = 'number';
                weightInput.step = '0.05';
                weightInput.min = '-10';
                weightInput.max = '10';
                weightInput.inputMode = 'decimal';
                weightInput.value = draft.weightText;
                weightInput.placeholder = '0.8';
                weightInput.title = t('loraWeightField');
                weightInput.setAttribute('aria-label', t('loraWeightField'));
                weightInput.oninput = () => {
                    draft.weightText = weightInput.value;
                    notify();
                };
            }

            const acts = el('div', 'anomalous-medit-pack-acts');
            if (index > 0) {
                const makeDef = el('button', 'anomalous-medit-mini-btn', t('loraPackMakeDefault'));
                makeDef.type = 'button';
                makeDef.onclick = () => {
                    const [moved] = drafts.splice(index, 1);
                    drafts.unshift(moved);
                    render();
                    notify();
                };
                acts.append(makeDef);
            }
            const remove = el('button', 'anomalous-medit-icon-btn is-remove', '×');
            remove.type = 'button';
            remove.title = t('loraPackDelete');
            remove.setAttribute('aria-label', t('loraPackDelete'));
            remove.onclick = () => {
                drafts.splice(index, 1);
                render();
                notify();
            };
            acts.append(remove);

            top.append(badge, nameInput);
            if (weightInput) top.append(weightInput);
            top.append(acts);

            const wordsInput = el('textarea', 'anomalous-medit-input anomalous-medit-lora-words'); // scroll-clip: none
            wordsInput.rows = 2;
            wordsInput.maxLength = 1000;
            wordsInput.value = draft.wordsText;
            wordsInput.placeholder = official.length ? official.join(', ') : t('loraWordsPlaceholder');
            wordsInput.setAttribute('aria-label', t('loraPackWords'));

            const chipSyncs = [];
            const syncChips = () => chipSyncs.forEach(fn => fn());
            wordsInput.oninput = () => {
                draft.wordsText = wordsInput.value;
                syncChips();
                notify();
            };

            card.append(top, wordsInput);

            if (official.length) {
                const offRow = el('div', 'anomalous-medit-pack-official');
                const takeAll = el('button', 'anomalous-medit-mini-btn', t('loraPackTakeOfficial'));
                takeAll.type = 'button';
                takeAll.onclick = () => {
                    draft.wordsText = splitWords([...official, draft.wordsText].join(',')).join(', ');
                    wordsInput.value = draft.wordsText;
                    syncChips();
                    notify();
                    wordsInput.focus?.();
                };
                offRow.append(takeAll);
                official.forEach((word) => {
                    const chip = el('button', 'anomalous-pack-official-chip', word);
                    chip.type = 'button';
                    const sync = () => {
                        const has = splitWords(draft.wordsText).some(item => item.toLowerCase() === word.toLowerCase());
                        chip.classList.toggle('is-added', has);
                        chip.setAttribute('aria-pressed', String(has));
                    };
                    chip.onclick = () => {
                        const list = splitWords(draft.wordsText);
                        const has = list.some(item => item.toLowerCase() === word.toLowerCase());
                        draft.wordsText = (has ? list.filter(item => item.toLowerCase() !== word.toLowerCase()) : [...list, word]).join(', ');
                        wordsInput.value = draft.wordsText;
                        syncChips();
                        notify();
                    };
                    chipSyncs.push(sync);
                    offRow.append(chip);
                });
                syncChips();
                card.append(offRow);
            }

            rowRefs.push({ draft, nameInput, wordsInput, weightInput });
            listEl.append(card);
        });
    }

    const dirty = () => packSnapshot(drafts, allowWeight) !== initialSig;

    render();

    return {
        count: () => drafts.length,
        dirty,
        invalid() {
            for (const ref of rowRefs) {
                const weight = allowWeight ? parseWeight(ref.draft.weightText) : null;
                if (allowWeight && weight !== null && !(Number.isFinite(weight) && weight >= -10 && weight <= 10)) {
                    return { message: t('loraWeightInvalid'), focus: ref.weightInput };
                }
                const words = splitWords(ref.draft.wordsText);
                if (!words.length && weight === null) {
                    return { message: t('modelEditPackEmptyErr'), focus: ref.wordsInput };
                }
            }
            return null;
        },
        request() {
            if (!dirty()) return {};
            forgetLoraPacks();
            return {
                prompt_packs: drafts.map(draft => ({
                    name: String(draft.name || '').trim(),
                    words: tidy(draft.wordsText),
                    weight: allowWeight ? parseWeight(draft.weightText) : null,
                })),
            };
        },
        clear: () => {
            forgetLoraPacks();
            return { prompt_words: '', prompt_weight: null, prompt_packs: [] };
        },
    };
}

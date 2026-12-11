/**
 * What goes with a LoRA AMB just put on the canvas or swapped in (the model picker, Current node's Change),
 * done at once as two remembered ticks say (both on at first; shown in the picker and in Current node's
 * word packs): the new LoRA's default words into its positive prompt, the words of the LoRA swapped out
 * taken out (a word a LoRA still on uses stays), and its recommended strength. No bar to confirm: it is
 * part of the change, one Ctrl+Z step with it, and a toast says what was done, with an Undo for it. With
 * no connected positive box (lora_canvas.js) no word is written: the toast says so and offers to copy them,
 * and the strength is still set when ticked. A tick off leaves that part alone.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canvasLoras, canvasMainModels } from './lora_canvas.js';
import { loraPacks, WORD_PACK_FOLDERS } from './lora_words_data.js';
import { applyLoraChange, previewWords, weightEntries, wordsStillUsed } from './lora_sync.js';
import { glowNodes } from './ui_copilot_glow.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PREFS_KEY = 'anomalous_lora_auto_sync';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** { words, weight }: whether a LoRA change brings its words (and takes the old ones out) and its strength. */
export function loraSyncPrefs() {
    try {
        const kept = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {};
        return { words: kept.words !== false, weight: kept.weight !== false };
    } catch {
        return { words: true, weight: true };
    }
}

export function setLoraSyncPrefs(change) {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loraSyncPrefs(), ...change }));
}

/** The remembered auto-sync ticks; `showWeight` hides the LoRA strength tick for base models. */
export function loraSyncTicks({ showWeight = true } = {}) {
    const box = el('div', 'anomalous-lora-ticks');
    const prefs = loraSyncPrefs();
    const rows = showWeight ? [['words', 'loraAutoWords'], ['weight', 'loraAutoWeight']] : [['words', 'loraAutoWords']];
    for (const [key, label] of rows) {
        const row = el('label', 'anomalous-lora-tick');
        const input = el('input');
        input.type = 'checkbox';
        input.checked = prefs[key];
        input.dataset.pref = key;
        input.onchange = () => setLoraSyncPrefs({ [key]: input.checked });
        row.append(input, el('span', '', t(label)));
        box.append(row);
    }
    return box;
}

/** The packs a change needs, read before it is made (null when unread: nothing goes with it). */
export async function readLoraPacks(graph, names, { folderTypes = WORD_PACK_FOLDERS } = {}) {
    try {
        const onCanvas = [...canvasLoras(graph), ...canvasMainModels(graph)].map(item => item.name);
        return await loraPacks([...names, ...onCanvas], { folderTypes });
    } catch (error) {
        console.warn('[AMB] Word packs not read:', error);
        return null;
    }
}

function chosenPackFor(packs, name, packChoices) {
    const entry = packs.get(name);
    const picked = packChoices?.get?.(name);
    if (picked === -1) return { words: [], weight: null };
    if (typeof picked === 'number' && picked >= 0 && entry?.packs?.[picked]) return entry.packs[picked];
    return entry?.pack || { words: [], weight: null };
}

/**
 * Does it on `graph`, the change made: `added` [{ node, name }], `removed` [names] swapped out;
 * `packs` from readLoraPacks; optional `packChoices` (Map name → pack index or -1 for no words).
 */
export function syncLoraChange(graph, packs, { added = [], removed = [], packChoices = null }) {
    const prefs = loraSyncPrefs();
    if (!packs || !added.length || (!prefs.words && !prefs.weight)) return null;
    const add = prefs.words ? [...new Set(added.flatMap(item => chosenPackFor(packs, item.name, packChoices).words || []))] : [];
    const remove = prefs.words ? [...new Set(removed.flatMap(name => packs.get(name)?.every || []))] : [];
    const keep = wordsStillUsed(graph, packs);
    const preview = previewWords(graph, added[0].node, { add, remove, keep });
    const weights = prefs.weight ? added.flatMap(({ node, name }) => {
        const value = chosenPackFor(packs, name, packChoices).weight;
        return weightEntries(node, value).length ? [{ node, value }] : [];
    }) : [];
    const unwritten = preview.target ? [] : add;
    if (!preview.target && !weights.length) return unwritten.length ? { done: null, unwritten, reason: preview.reason } : null;
    try {
        const done = applyLoraChange(app, { target: preview.target, add, remove, keep, weights, record: false });
        if (!done.changed && !unwritten.length) return null;
        if (preview.target && (done.added.length || done.removed.length)) glowNodes([preview.target.node.id], { duration: 1600 });
        return { done: done.changed ? done : null, unwritten, reason: preview.reason, weight: weights[0]?.value };
    } catch (error) {
        return { error };
    }
}

/** The toast for syncLoraChange's result: what changed, with Undo (then `after()`); the words not written, with Copy. */
export function tellLoraSync(result, after = () => {}) {
    if (!result) return;
    if (result.error) {
        showWorkbenchToast(t('loraSyncFailed', { error: t(result.error.message) }));
        return;
    }
    const { done, unwritten } = result;
    const parts = [];
    if (done?.added.length) parts.push(t('loraAutoAdded', { words: done.added.join(', ') }));
    if (done?.removed.length) parts.push(t('loraAutoRemoved', { words: done.removed.join(', ') }));
    if (done?.weighted) parts.push(t('loraAutoWeighted', { weight: result.weight }));
    if (unwritten.length) parts.push(t('loraAutoNoTarget'));
    const actions = [];
    if (done) {
        actions.push({ label: t('loraSyncUndo'), run: () => {
            try {
                done.undo();
                showWorkbenchToast(t('loraSyncUndone'));
            } catch {
                showWorkbenchToast(t('materialUndoChanged'));
            }
            after();
        } });
    }
    if (unwritten.length) {
        actions.push({ label: t('loraSyncCopy'), run: () => {
            void navigator.clipboard?.writeText(unwritten.join(', ')).then(() => showWorkbenchToast(t('loraSyncCopied')), () => {});
        } });
    }
    showWorkbenchToast(parts.join(t('loraAutoJoin')) || t('loraSyncNothing'), actions);
}

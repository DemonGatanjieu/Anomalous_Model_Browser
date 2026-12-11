/**
 * What goes with a LoRA AMB just put on the canvas or swapped in (the model picker, Current node's Change),
 * done at once as two remembered ticks say (both on at first; shown in the picker and in Current node's
 * word packs): the new LoRA's default words into its positive prompt, the words of the LoRA swapped out
 * taken out (a word a LoRA still on uses stays), and its recommended strength. No bar to confirm: it is
 * part of the change, one Ctrl+Z step with it, and a toast says what was done, with an Undo for it. With
 * no single positive box (lora_canvas.js) no word is written: the toast says so and offers to copy them,
 * and the strength is still set when ticked. A tick off leaves that part alone.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canvasLoras } from './lora_canvas.js';
import { loraPacks } from './lora_words_data.js';
import { applyLoraChange, previewWords, weightEntries, wordsStillUsed } from './lora_sync.js';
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

/** The two ticks, each change remembered for every place that shows them. */
export function loraSyncTicks() {
    const box = el('div', 'anomalous-lora-ticks');
    const prefs = loraSyncPrefs();
    for (const [key, label] of [['words', 'loraAutoWords'], ['weight', 'loraAutoWeight']]) {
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

/** The packs a change needs, read before it is made: `names` and the canvas's LoRAs (null when unread: nothing goes with it). */
export async function readLoraPacks(graph, names) {
    try {
        return await loraPacks([...names, ...canvasLoras(graph).map(item => item.name)]);
    } catch (error) {
        console.warn('[AMB] LoRA words not read:', error);
        return null;
    }
}

/**
 * Does it on `graph`, the change made: `added` [{ node, name }] (the loaders, or the node holding the rows),
 * `removed` [names] swapped out; `packs` from readLoraPacks. Not recorded: the caller records the change
 * with it as one step. Returns what tellLoraSync says, or null when nothing went with it.
 */
export function syncLoraChange(graph, packs, { added = [], removed = [] }) {
    const prefs = loraSyncPrefs();
    if (!packs || !added.length || (!prefs.words && !prefs.weight)) return null;
    const words = names => [...new Set(names.flatMap(name => packs.get(name)?.pack.words || []))];
    const add = prefs.words ? words(added.map(item => item.name)) : [];
    const remove = prefs.words ? [...new Set(removed.flatMap(name => packs.get(name)?.every || []))] : [];
    const keep = wordsStillUsed(graph, packs);
    const preview = previewWords(graph, added[0].node, { add, remove, keep });
    const weights = prefs.weight ? added.flatMap(({ node, name }) => {
        const value = packs.get(name)?.pack.weight;
        return weightEntries(node, value).length ? [{ node, value }] : [];
    }) : [];
    const unwritten = preview.target ? [] : add;
    if (!preview.target && !weights.length) return unwritten.length ? { done: null, unwritten, reason: preview.reason } : null;
    try {
        const done = applyLoraChange(app, { target: preview.target, add, remove, keep, weights, record: false });
        if (!done.changed && !unwritten.length) return null;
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
    if (unwritten.length) parts.push(t(result.reason === 'many' ? 'loraAutoManyTargets' : 'loraAutoNoTarget'));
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

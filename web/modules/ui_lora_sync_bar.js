/**
 * The small bar after AMB put a LoRA on the canvas or swapped one (the model picker, Current node's
 * Change): what would go with it, each a tick — the new LoRA's words into its positive prompt, the
 * words the LoRA swapped out left there taken out (a word a LoRA still on uses stays), its strength
 * set to the one the user recommends. Nothing changes before Apply; × or "Not now" (or Esc on the bar)
 * leaves the canvas as it is. Shown only when there is something to do; with no single positive box
 * for it, the words can be copied instead. After Apply a toast offers Undo (Ctrl+Z works too).
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canvasLoras } from './lora_canvas.js';
import { loraPacks } from './lora_words_data.js';
import { applyLoraChange, previewWords, weightEntries, wordsStillUsed } from './lora_sync.js';
import { materialNodeHeading } from './material_inspector.js';
import { modelName } from './model_names.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

let current = null;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function tick(label, checked = true) {
    const row = el('label', 'anomalous-lorasync-option');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = checked;
    row.append(box, el('span', '', label));
    return { row, box };
}

const nameOf = (packs, name) => {
    const model = packs.get(name)?.model;
    return modelName(model?.metadata || {}, model?.filename || String(name).split(/[\\/]/).pop());
};

export function closeLoraSync() {
    current?.remove();
    current = null;
}

/**
 * Offers what goes with a LoRA change on `graph`: `added` [{ node, name }] (the loaders or the Power Lora
 * node now holding them), `removed` [names] swapped out. Resolves once the bar shows (or not).
 */
export async function offerLoraSync(graph, { added = [], removed = [] }) {
    closeLoraSync();
    if (!added.length) return;
    let packs;
    try {
        packs = await loraPacks([...added.map(item => item.name), ...removed, ...canvasLoras(graph).map(item => item.name)]);
    } catch (error) {
        console.warn('[AMB] LoRA words not read:', error);
        return;
    }
    if (app.graph !== graph) return;
    const words = names => [...new Set(names.flatMap(name => packs.get(name)?.pack.words || []))];
    const add = words(added.map(item => item.name));
    const remove = words(removed);
    const keep = wordsStillUsed(graph, packs);
    const carrier = added[0].node;
    const preview = previewWords(graph, carrier, { add, remove, keep });
    const weights = added.flatMap(({ node, name }) => {
        const value = packs.get(name)?.pack.weight;
        const entries = weightEntries(node, value);
        return entries.length ? [{ node, value, now: node.widgets[entries[0].index].value }] : [];
    });
    const wordsToShow = preview.target ? preview.added : add;
    if (!wordsToShow.length && !preview.removed.length && !weights.length) return;

    const bar = el('div', 'anomalous-lorasync');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('loraSyncTitle'));
    bar.tabIndex = -1;
    const head = el('div', 'anomalous-lorasync-head');
    head.append(el('strong', '', added.length === 1 ? t('loraSyncTitleOne', { name: nameOf(packs, added[0].name) }) : t('loraSyncTitle')));
    const shut = el('button', 'anomalous-lorasync-x', '×');
    shut.type = 'button';
    shut.setAttribute('aria-label', t('loraSyncSkip'));
    shut.onclick = closeLoraSync;
    head.append(shut);
    bar.append(head);

    const options = el('div', 'anomalous-lorasync-options');
    const addTick = preview.target && preview.added.length ? tick(t('loraSyncAdd', { words: preview.added.join(', ') })) : null;
    const removeTick = preview.removed.length ? tick(removed.length === 1
        ? t('loraSyncRemove', { name: nameOf(packs, removed[0]), words: preview.removed.join(', ') })
        : t('loraSyncRemoveMany', { words: preview.removed.join(', ') })) : null;
    const weightTick = weights.length ? tick(weights.length === 1
        ? t('loraSyncWeight', { weight: weights[0].value, now: weights[0].now })
        : t('loraSyncWeightMany', { count: weights.length })) : null;
    for (const item of [addTick, removeTick, weightTick]) if (item) options.append(item.row);
    bar.append(options);

    const where = el('p', preview.target ? 'anomalous-lorasync-where' : 'anomalous-lorasync-where is-warn');
    if (preview.target) {
        where.textContent = t('loraSyncTarget', { node: `${materialNodeHeading(preview.target.node) || preview.target.node.type} #${preview.target.node.id}` });
    } else if (add.length) {
        where.textContent = t(preview.reason === 'many' ? 'loraSyncManyTargets' : 'loraSyncNoTarget');
    }
    if (where.textContent) bar.append(where);

    const foot = el('div', 'anomalous-lorasync-foot');
    if (!preview.target && add.length) {
        const copy = el('button', 'anomalous-lorasync-copy', t('loraSyncCopy'));
        copy.type = 'button';
        copy.onclick = () => navigator.clipboard?.writeText(add.join(', ')).then(() => { copy.textContent = t('loraSyncCopied'); });
        foot.append(copy);
    }
    const skip = el('button', 'anomalous-lorasync-skip', t('loraSyncSkip'));
    skip.type = 'button';
    skip.onclick = closeLoraSync;
    foot.append(skip);
    if (addTick || removeTick || weightTick) {
        const apply = el('button', 'anomalous-btn-primary anomalous-lorasync-apply', t('loraSyncApply'));
        apply.type = 'button';
        apply.onclick = () => {
            closeLoraSync();
            try {
                const done = applyLoraChange(app, {
                    target: preview.target,
                    add: addTick?.box.checked ? add : [],
                    remove: removeTick?.box.checked ? remove : [],
                    keep,
                    weights: weightTick?.box.checked ? weights : [],
                });
                showWorkbenchToast(done.changed ? t('loraSyncDone') : t('loraSyncNothing'), done.changed ? {
                    label: t('loraSyncUndo'),
                    run: () => {
                        try {
                            done.undo();
                            showWorkbenchToast(t('loraSyncUndone'));
                        } catch {
                            showWorkbenchToast(t('materialUndoChanged'));
                        }
                    },
                } : null);
            } catch (error) {
                showWorkbenchToast(t('loraSyncFailed', { error: t(error.message) }));
            }
        };
        foot.append(apply);
    }
    bar.append(foot);
    bar.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        closeLoraSync();
    });
    document.body.append(bar);
    current = bar;
}

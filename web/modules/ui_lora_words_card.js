/**
 * Current node's card for a selected LoRA (ui_node_assistant.js): its words (the user's word pack, else
 * the trigger words), each marked when its positive prompt has it, the strength the user recommends,
 * and three buttons — put the missing words in, take its words out (a word a LoRA still on uses stays),
 * set the recommended strength. The prompt is the one box lora_canvas.js finds by the links; with none
 * or several the card says so and only copying is offered. Each press is one Ctrl+Z step, also undone
 * from its toast. A LoRA with no words and no recommended strength shows nothing.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canvasLoras, soleTarget } from './lora_canvas.js';
import { wordIn, wordPack } from './lora_words.js';
import { loraPacks } from './lora_words_data.js';
import { applyLoraChange, weightEntries, wordsStillUsed } from './lora_sync.js';
import { materialNodeHeading } from './material_inspector.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function action(label, onClick) {
    const node = el('button', 'anomalous-lorawords-btn', label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/**
 * The line a LoRA's card in the model picker carries when the user gave it words or a strength:
 * "专属词 a, b · 推荐 0.8", the whole list on hover; null otherwise (Civitai's words stay off the cards).
 */
export function loraWordsTag(meta = {}) {
    const pack = wordPack(meta);
    const own = pack.source === 'user' ? pack.words : [];
    if (!own.length && pack.weight === null) return null;
    const parts = [own.length ? `${t('loraWordsField')} ${own.join(', ')}` : '', pack.weight !== null ? t('loraWordsWeightIs', { weight: pack.weight }) : ''];
    const tag = el('div', 'anomalous-picker-lorawords', parts.filter(Boolean).join(' · '));
    tag.title = tag.textContent;
    return tag;
}

/** Adds the card for the LoRA `name` held by `node` to `zone`; returns whether it shows (false: nothing to show). */
export function renderLoraWordsCard(zone, { node, name, meta }) {
    const pack = wordPack(meta);
    if (!pack.words.length && pack.weight === null) return false;
    const card = el('section', 'anomalous-lorawords');
    zone.append(card);

    const draw = () => {
        if (!card.isConnected) return;
        const graph = node.graph || app.graph;
        const { target, reason } = soleTarget(graph, node);
        const text = String(target?.box.widget.value ?? '');
        card.replaceChildren();
        const head = el('div', 'anomalous-lorawords-head');
        head.append(el('span', 'anomalous-lorawords-title', t(pack.source === 'user' ? 'loraWordsField' : 'loraWordsTrigger')));
        if (pack.weight !== null) head.append(el('span', 'anomalous-lorawords-weight', t('loraWordsWeightIs', { weight: pack.weight })));
        card.append(head);

        if (pack.words.length) {
            const list = el('div', 'anomalous-lorawords-list');
            for (const word of pack.words) {
                const inside = Boolean(target) && wordIn(text, word);
                const chip = el('button', inside ? 'anomalous-lorawords-word is-in' : 'anomalous-lorawords-word', word);
                chip.type = 'button';
                chip.title = (inside ? t('loraWordsInPrompt') + ' · ' : '') + t('clickToCopy') + word;
                chip.onclick = () => navigator.clipboard?.writeText(word);
                list.append(chip);
            }
            card.append(list);
            card.append(el('p', target ? 'anomalous-lorawords-where' : 'anomalous-lorawords-where is-warn', target
                ? t('loraSyncTarget', { node: `${materialNodeHeading(target.node) || target.node.type} #${target.node.id}` })
                : t(reason === 'many' ? 'loraSyncManyTargets' : 'loraSyncNoTarget')));
        }

        const buttons = el('div', 'anomalous-lorawords-actions');
        const missing = target ? pack.words.filter(word => !wordIn(text, word)) : [];
        const present = target ? pack.words.filter(word => wordIn(text, word)) : [];
        if (missing.length) buttons.append(action(t('loraWordsPut'), () => run({ target, add: pack.words })));
        if (present.length) buttons.append(action(t('loraWordsTakeOut'), async () => {
            const packs = await loraPacks(canvasLoras(graph).map(item => item.name));
            const except = canvasLoras(graph).filter(item => item.node === node && item.name === name);
            run({ target, remove: pack.words, keep: wordsStillUsed(graph, packs, except) });
        }));
        if (weightEntries(node, pack.weight).length) {
            buttons.append(action(t('loraWordsUseWeight', { weight: pack.weight }), () => run({ weights: [{ node, value: pack.weight }] })));
        }
        if (!target && pack.words.length) buttons.append(action(t('loraSyncCopy'), () => navigator.clipboard?.writeText(pack.words.join(', '))));
        if (buttons.childElementCount) card.append(buttons);
    };

    const run = (change) => {
        try {
            const done = applyLoraChange(app, change);
            draw();
            showWorkbenchToast(done.changed ? t('loraSyncDone') : t('loraSyncNothing'), done.changed ? {
                label: t('loraSyncUndo'),
                run: () => {
                    try {
                        done.undo();
                        draw();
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
    draw();
    return true;
}

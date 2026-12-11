/**
 * Prompt Studio's "LoRAs on the canvas" (in the prompt column, under the boxes; ui_prompt_target.js):
 * each LoRA on the canvas that has words, grouped by LoRA, the words of its pack the prompt holds (the
 * default when none; a LoRA's packs are kept in Current node, ui_lora_words_card.js) marked when its
 * positive prompt (lora_canvas.js, by the links; the box the studio edits settles several) has them,
 * with "Add" and "Take out" (any pack's words). A LoRA muted, bypassed or switched off whose words are still in the prompt gets a quiet
 * line and "Clean up"; so does one taken off the canvas while the studio was open (seen here before),
 * when exactly one positive box still has its words. Nothing shows without such a LoRA. Looks at the
 * canvas once a second while the studio is open; each press is one Ctrl+Z step, undone from its toast.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { canvasLoras, soleTarget } from './lora_canvas.js';
import { activePack, wordIn } from './lora_words.js';
import { loraPacks } from './lora_words_data.js';
import { applyLoraChange, wordsStillUsed } from './lora_sync.js';
import { modelName } from './model_names.js';
import { activePositiveBoxes } from './prompt_boxes.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const POLL_MS = 1000;
const STATE_KEYS = { muted: 'loraDeckMuted', bypassed: 'loraDeckBypassed', off: 'loraDeckOff' };
const seenByGraph = new WeakMap(); // graph → Set of LoRA names seen on it while the studio was open

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function action(className, label, onClick) {
    const node = el('button', `anomalous-ps-loras-btn ${className}`, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

const nameOf = (packs, name) => {
    const model = packs.get(name)?.model;
    return modelName(model?.metadata || {}, model?.filename || String(name).split(/[\\/]/).pop());
};

/** { words: the pack `text` holds (else the default, else the trigger words), every: any pack's words } of a LoRA. */
function wordsOf(packs, name, text) {
    const read = packs.get(name);
    const sets = read?.packs?.length ? read.packs : [read?.pack || { words: [] }];
    return { words: sets[activePack(sets, text)].words, every: read?.every || read?.pack.words || [] };
}

/** The section, to put in the prompt column. `preferred()`: the node the studio edits now (or null). */
export function createPromptLoraDeck(scope, preferred = () => null) {
    const section = el('section', 'anomalous-ps-loras');
    section.hidden = true;
    let drawn = '';
    let asking = false;

    const run = (change) => {
        try {
            const done = applyLoraChange(app, change);
            drawn = '';
            void look();
            showWorkbenchToast(done.changed ? t('loraSyncDone') : t('loraSyncNothing'), done.changed ? {
                label: t('loraSyncUndo'),
                run: () => {
                    try {
                        done.undo();
                        showWorkbenchToast(t('loraSyncUndone'));
                    } catch {
                        showWorkbenchToast(t('materialUndoChanged'));
                    }
                    drawn = '';
                    void look();
                },
            } : null);
        } catch (error) {
            showWorkbenchToast(t('loraSyncFailed', { error: t(error.message) }));
        }
    };

    function group(packs, graph, entry) {
        const { target, reason } = soleTarget(graph, entry.node, preferred());
        const text = String(target?.box.widget.value ?? '');
        const { words, every } = wordsOf(packs, entry.name, text);
        const present = target ? every.filter(word => wordIn(text, word)) : [];
        const off = entry.state !== 'on';
        const kept = new Set(wordsStillUsed(graph, packs, [entry]).map(word => word.toLowerCase()));
        const left = off ? present.filter(word => !kept.has(word.toLowerCase())) : [];
        const box = el('div', left.length ? 'anomalous-ps-lora is-stale' : off ? 'anomalous-ps-lora is-off' : 'anomalous-ps-lora');
        const head = el('div', 'anomalous-ps-lora-head');
        head.append(el('span', 'anomalous-ps-lora-name', nameOf(packs, entry.name)));
        if (off) head.append(el('span', 'anomalous-ps-lora-state', t(STATE_KEYS[entry.state])));
        if (target && !off && words.some(word => !wordIn(text, word))) head.append(action('is-add', t('loraDeckAdd'), () => run({ target, add: words })));
        if (target && (off ? left.length : present.length)) {
            head.append(action(off ? 'is-clean' : 'is-out', t(off ? 'loraDeckClean' : 'loraDeckOut'), () => run({ target, remove: every, keep: [...kept] })));
        }
        box.append(head);
        const list = el('div', 'anomalous-ps-lora-words');
        for (const word of [...words, ...present.filter(word => !words.includes(word))]) list.append(el('span', present.includes(word) ? 'anomalous-ps-lora-word is-in' : 'anomalous-ps-lora-word', word));
        box.append(list);
        if (left.length) box.append(el('p', 'anomalous-ps-lora-note', t('loraDeckStaleNote')));
        else if (!target) box.append(el('p', 'anomalous-ps-lora-note', t(reason === 'many' ? 'loraSyncManyTargets' : 'loraSyncNoTarget')));
        return box;
    }

    /** A LoRA gone from the canvas whose words one positive box still has. */
    function gone(packs, graph, name) {
        const kept = new Set(wordsStillUsed(graph, packs).map(word => word.toLowerCase()));
        const words = wordsOf(packs, name, '').every.filter(word => !kept.has(word.toLowerCase()));
        const boxes = activePositiveBoxes(graph).filter(item => words.some(word => wordIn(String(item.widget.value ?? ''), word)));
        if (boxes.length !== 1) return null;
        const target = { node: boxes[0].node, box: { widget: boxes[0].widget, index: boxes[0].node.widgets.indexOf(boxes[0].widget) } };
        const box = el('div', 'anomalous-ps-lora is-stale');
        const head = el('div', 'anomalous-ps-lora-head');
        head.append(el('span', 'anomalous-ps-lora-name', nameOf(packs, name)), el('span', 'anomalous-ps-lora-state', t('loraDeckGone')),
            action('is-clean', t('loraDeckClean'), () => run({ target, remove: words })));
        box.append(head, el('p', 'anomalous-ps-lora-note', t('loraDeckStaleNote')));
        return box;
    }

    async function look() {
        const graph = app.graph;
        if (asking || scope.signal.aborted || !graph || !section.isConnected) return;
        const entries = canvasLoras(graph);
        const seen = seenByGraph.get(graph) || new Set();
        seenByGraph.set(graph, seen);
        for (const entry of entries) seen.add(entry.name);
        const away = [...seen].filter(name => !entries.some(entry => entry.name === name));
        const texts = activePositiveBoxes(graph).map(item => String(item.widget.value ?? ''));
        const key = JSON.stringify([entries.map(entry => [entry.node.id, entry.row, entry.name, entry.state]), away, texts, preferred()?.id ?? null]);
        if (key === drawn) return;
        asking = true;
        let packs;
        try {
            packs = await loraPacks([...entries.map(entry => entry.name), ...away], { signal: scope.signal });
        } catch {
            return;
        } finally {
            asking = false;
        }
        if (scope.signal.aborted || app.graph !== graph) return;
        drawn = key;
        const withWords = entry => wordsOf(packs, entry.name, '').every.length;
        const groups = entries.filter(withWords).map(entry => group(packs, graph, entry));
        const leftovers = away.filter(name => wordsOf(packs, name, '').every.length).map(name => gone(packs, graph, name)).filter(Boolean);
        section.replaceChildren();
        section.hidden = !groups.length && !leftovers.length;
        if (section.hidden) return;
        section.append(el('h4', 'anomalous-ps-loras-title', t('loraDeckTitle')), ...leftovers, ...groups);
    }

    const timer = setInterval(() => void look(), POLL_MS);
    scope.onDispose(() => clearInterval(timer));
    queueMicrotask(() => void look());
    return section;
}

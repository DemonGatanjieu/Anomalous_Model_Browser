/**
 * Prompt Studio's "This model" (a tab of ui_prompt_materials.js): the word packs of the main model and the LoRAs
 * that go with the positive prompt being edited (lora_canvas.js modelsFor), each pack one button: a press puts its
 * words in the box shown, another takes them out (a word a pack still in also has stays). A model with no pack yet
 * is one line, where one can be made (the same dialog as in Current node). A LoRA switched off, or taken off the
 * canvas while the studio was open, whose words are still in the box gets a line and "Clean up". The words of the
 * packs that are in are marked in the box (`onWords`). Looks at the canvas twice a second while the studio is open.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { modelsFor } from './lora_canvas.js';
import { everyWord, officialWords, wordPacks } from './lora_words.js';
import { loraPacks, PACKS_MAX, packsVersion, savePacks, WORD_PACK_FOLDERS } from './lora_words_data.js';
import { modelName } from './model_names.js';
import { hasSet, putSet, takeSet, wordSets, wordsIn } from './prompt_model_words.js';
import { tagKey } from './prompt_tags.js';
import { button, el } from './ui_dom.js';
import { openLoraPackDialog } from './ui_lora_pack_form.js';
import { packLabel } from './ui_pack_preview.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const POLL_MS = 500;
const MAIN_FOLDERS = WORD_PACK_FOLDERS.filter(folder => folder !== 'loras');
const STATE_KEYS = { muted: 'loraDeckMuted', bypassed: 'loraDeckBypassed', off: 'loraDeckOff', gone: 'loraDeckGone' };
const seenByGraph = new WeakMap(); // graph → the LoRAs' names seen on it while the studio was open

const setLabel = set => (set.index < 0 ? t('loraPackOfficial') : packLabel(set, set.index));

/**
 * `target` is the prompt side: `positive()` its positive box ({ value(), edit(change) }, null without one),
 * `reveal(box)` shows it and `node()` the canvas node of that box. `onWords(map)` hears the words of the packs that are in (tag → pack).
 * Returns { element, any() } (whether the canvas has a model to list).
 */
export function createModelWords(scope, { target, onWords }) {
    const element = el('div', 'anomalous-ps-models');
    const left = el('div', 'anomalous-ps-models-left');
    const list = el('div', 'anomalous-ps-models-list');
    element.append(left, list);
    let rows = []; // [{ node, said, set }] of the packs drawn
    let models = []; // [{ name, main, state, meta, model }] as last read
    let drawn = '';
    let marked = null; // the text and models the marks were drawn for
    let told = ''; // the words last given to `onWords`
    let asking = false;

    const graphNow = () => target.node()?.graph || app.canvas?.graph || app.graph;
    const textNow = () => target.positive()?.value() ?? '';
    const titleOf = model => modelName(model.meta, model.model?.filename || model.name.split(/[\\/]/).pop());
    const usedElsewhere = () => models.filter(model => model.state === 'on').flatMap(model => everyWord(model.meta));

    /** Changes the positive box by `change(text)`. */
    function edit(change) {
        const box = target.positive();
        if (!box) showWorkbenchToast(t('promptStudioNoBoxFor', { card: t('promptStudioPositive') }));
        else {
            target.reveal(box);
            box.edit(change);
        }
        mark();
    }

    function toggle(set) {
        edit(text => (hasSet(text, set.words)
            ? takeSet(text, set.words, rows.filter(row => row.set !== set && hasSet(text, row.set.words)).flatMap(row => row.set.words))
            : putSet(text, set.words)));
    }

    function newPack(model, anchor) {
        const { type, path_idx = 0, subfolder = '/', filename } = model.model;
        openLoraPackDialog({
            modelTitle: titleOf(model), official: officialWords(model.meta), allowWeight: !model.main, anchor,
            onSave: async (pack, put) => {
                try {
                    await savePacks({ type, path_idx, subfolder, filename }, [...wordPacks(model.meta), pack]);
                } catch (error) {
                    showWorkbenchToast(t('loraPackSaveFailed', { error: error.message }));
                    return false;
                }
                showWorkbenchToast(t('loraPackSaved'));
                if (scope.signal.aborted) return true;
                if (put) edit(text => putSet(text, pack.words));
                void look();
                return true;
            },
        });
    }

    function modelBlock(model) {
        const sets = wordSets(model.meta);
        const block = el('section', `anomalous-ps-model${sets.length ? '' : ' is-bare'}`);
        const head = el('div', 'anomalous-ps-model-head');
        const name = el('span', 'anomalous-ps-model-name', titleOf(model));
        name.title = model.name;
        head.append(el('span', 'anomalous-ps-model-kind', t(model.main ? 'promptWordsMain' : 'promptWordsLora')), name);
        if (!sets.length) head.append(el('span', 'anomalous-ps-model-none', t('promptWordsNone')));
        if (model.model && wordPacks(model.meta).length < PACKS_MAX) {
            const add = button('anomalous-ps-mini', t('promptWordsNew'), () => newPack(model, add), t('promptWordsNewHint'));
            head.append(add);
        }
        block.append(head);
        for (const set of sets) {
            const node = button('anomalous-ps-pack', '', () => toggle(set));
            const said = el('span', 'anomalous-ps-pack-said');
            const top = el('span', 'anomalous-ps-pack-top');
            top.append(el('span', 'anomalous-ps-pack-name', setLabel(set)), said);
            node.append(top, el('span', 'anomalous-ps-pack-words', set.words.join(', ')));
            rows.push({ node, said, set });
            block.append(node);
        }
        return block;
    }

    /** A LoRA doing nothing now whose words the box still has. */
    function leftover(model, words) {
        const block = el('section', 'anomalous-ps-model is-stale');
        const head = el('div', 'anomalous-ps-model-head');
        head.append(el('span', 'anomalous-ps-model-name', titleOf(model)), el('span', 'anomalous-ps-model-state', t(STATE_KEYS[model.state])),
            button('anomalous-ps-mini', t('loraDeckClean'), () => edit(text => takeSet(text, words, usedElsewhere()))));
        block.append(head, el('p', 'anomalous-ps-model-note', t('loraDeckStaleNote')), el('span', 'anomalous-ps-pack-words', words.join(', ')));
        return block;
    }

    /** What depends on the box's text: which packs are in, and what is left of models switched off. */
    function mark() {
        const text = textNow();
        if (marked === text) return;
        marked = text;
        const words = new Map();
        for (const { node, said, set } of rows) {
            const on = hasSet(text, set.words);
            if (on) for (const word of set.words) if (!words.has(tagKey(word))) words.set(tagKey(word), setLabel(set));
            node.setAttribute('aria-pressed', String(on));
            node.title = t(on ? 'promptWordsOutHint' : 'promptWordsAddHint');
            said.textContent = t(on ? 'promptWordsIn' : 'promptWordsAdd');
        }
        const kept = new Set(usedElsewhere().map(tagKey));
        left.replaceChildren(...models.filter(model => model.state !== 'on').flatMap(model => {
            const words = wordsIn(text, everyWord(model.meta)).filter(word => !kept.has(tagKey(word)));
            return words.length ? [leftover(model, words)] : [];
        }));
        const said = JSON.stringify([...words]);
        if (said === told) return;
        told = said;
        onWords(words);
    }

    function draw() {
        rows = [];
        marked = null;
        const on = models.filter(model => model.state === 'on');
        // Those with words first; the ones without, a line each, after them.
        const blocks = on.map(modelBlock);
        list.replaceChildren(...blocks.filter(block => !block.classList.contains('is-bare')), ...blocks.filter(block => block.classList.contains('is-bare')));
        if (!on.length) list.append(el('p', 'anomalous-ps-cards-empty', t('promptWordsNoModel')));
        mark();
    }

    async function look() {
        const graph = graphNow();
        if (asking || scope.signal.aborted || !graph) return;
        const found = new Map(); // one line for a model loaded twice, on when one of them is
        for (const entry of modelsFor(graph, target.node())) {
            const key = `${entry.main ? 'main' : 'lora'}\0${entry.name}`;
            if (!found.has(key) || entry.state === 'on') found.set(key, entry);
        }
        const seen = seenByGraph.get(graph) || new Set();
        seenByGraph.set(graph, seen);
        const here = modelsFor(graph).filter(entry => !entry.main).map(entry => entry.name);
        for (const name of here) seen.add(name);
        const entries = [...found.values(), ...[...seen].filter(name => !here.includes(name)).map(name => ({ name, main: false, state: 'gone' }))]
            .map(({ name, main, state }) => ({ name, main, state }));
        const key = JSON.stringify([entries, packsVersion()]);
        if (key === drawn) { mark(); return; }
        asking = true;
        try {
            const named = main => entries.filter(entry => entry.main === main).map(entry => entry.name);
            const [mains, loras] = await Promise.all([loraPacks(named(true), { signal: scope.signal, folderTypes: MAIN_FOLDERS }),
                loraPacks(named(false), { signal: scope.signal })]);
            if (scope.signal.aborted) return;
            models = entries.map(entry => {
                const { model } = (entry.main ? mains : loras).get(entry.name);
                return { ...entry, model, meta: model?.metadata || {} };
            });
            drawn = key;
            draw();
        } catch { /* asked again at the next look */ } finally {
            asking = false;
        }
    }

    const timer = setInterval(() => void look(), POLL_MS);
    scope.onDispose(() => clearInterval(timer));
    queueMicrotask(() => void look());
    return { element, any: () => modelsFor(graphNow() || app.graph).length > 0 };
}

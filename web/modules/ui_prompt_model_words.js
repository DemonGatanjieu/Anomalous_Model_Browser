/**
 * Prompt Studio's "This model" (a tab of ui_prompt_materials.js): the word packs of the main model and the LoRAs
 * that go with the positive prompt being edited (lora_canvas.js modelsFor), under each model's cover and name, each
 * pack one button: a press puts its words in the box shown, or those it misses, another takes them out (a word a pack
 * still in also has stays). A model with no pack yet is one line, where one can be made (the same dialog as in Current
 * node). A LoRA switched off, or taken out of this workflow while the studio was open, whose own words (not quality
 * words, which are anyone's) are still in the box gets a line and "Clean up". The box itself says which packs are in and frames them (`onPacks`, ui_prompt_pack_groups.js).
 * The row of covers (ui_prompt_model_covers.js) stands for it all where the studio is narrow, one model shown at a
 * time. Looks at the canvas twice a second while the studio is open.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { isLoraNamed, modelsFor, workflowLoras } from './lora_canvas.js';
import { officialWords, wordPacks } from './lora_words.js';
import { PACKS_MAX, packsVersion, savePacks } from './lora_words_data.js';
import { packsOf, readModels } from './prompt_model_packs.js';
import { isWhole, putSet, takeSet, wordSets, wordsIn } from './prompt_model_words.js';
import { isQualityTag } from './prompt_composition.js';
import { tagKey } from './prompt_tags.js';
import { button, el } from './ui_dom.js';
import { openLoraPackDialog } from './ui_lora_pack_form.js';
import { createModelCovers, smallCover } from './ui_prompt_model_covers.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const POLL_MS = 500;
const STATE_KEYS = { muted: 'loraDeckMuted', bypassed: 'loraDeckBypassed', off: 'loraDeckOff', gone: 'loraDeckGone' };
const seenByTab = new WeakMap(); // workflow tab → Map: its canvas's id → the LoRAs' names seen on it while the studio was open

/** The LoRAs seen on the workflow `graph` is in. ComfyUI opens every workflow on the one graph object, so that does not tell them apart. */
function seenOn(graph) {
    const root = graph.rootGraph || graph;
    const tab = app.extensionManager?.workflow?.activeWorkflow || root;
    const byCanvas = seenByTab.get(tab) || new Map();
    seenByTab.set(tab, byCanvas);
    if (!byCanvas.has(root.id)) byCanvas.set(root.id, new Set());
    return byCanvas.get(root.id);
}

/**
 * `target` is the prompt side: `positive()` its positive box (ui_prompt_box_editor.js, null without one), `reveal(box)`
 * shows it and `node()` the canvas node of that box. `onPacks(packs)` hears the packs of the models on now ([{ id,
 * label, model (its name), title (with the version), cover, words, loose }]), `onPick(key)` a cover of the row pressed,
 * '' when the model picked is gone.
 * Returns { element, covers (the row), any() (whether the canvas has a model to list), pick(key) (the one model shown
 * where it is narrow, '' for none) }.
 */
export function createModelWords(scope, { target, onPacks, onPick }) {
    const element = el('div', 'anomalous-ps-models');
    const left = el('div', 'anomalous-ps-models-left');
    const list = el('div', 'anomalous-ps-models-list');
    element.append(left, list);
    const covers = createModelCovers({ onPick });
    let rows = []; // [{ node, said, pack, key }] of the packs drawn (`key`: their model's)
    let models = []; // [{ key, name, main, state, meta, model, title, short, cover }] as last read
    let picked = '';
    let drawn = '';
    let marked = null; // the text and the packs in it the marks were drawn for
    let asking = false;

    const graphNow = () => target.node()?.graph || app.canvas?.graph || app.graph;
    const textNow = () => target.positive()?.value() ?? '';
    const wordsOf = model => wordSets(model.meta).flatMap(set => set.words);
    const usedElsewhere = () => models.filter(model => model.state === 'on').flatMap(wordsOf);

    /** Does `change(box)` with the positive box, shown. */
    function onBox(change) {
        const box = target.positive();
        if (!box) showWorkbenchToast(t('promptStudioNoBoxFor', { card: t('promptStudioPositive') }));
        else {
            target.reveal(box);
            change(box);
        }
        mark();
    }

    function newPack(model, anchor) {
        const { type, path_idx = 0, subfolder = '/', filename } = model.model;
        openLoraPackDialog({
            modelTitle: model.title, official: officialWords(model.meta), allowWeight: !model.main, anchor,
            onSave: async (pack, put) => {
                try {
                    await savePacks({ type, path_idx, subfolder, filename }, [...wordPacks(model.meta), pack]);
                } catch (error) {
                    showWorkbenchToast(t('loraPackSaveFailed', { error: error.message }));
                    return false;
                }
                showWorkbenchToast(t('loraPackSaved'));
                if (scope.signal.aborted) return true;
                if (put) onBox(box => box.edit(text => putSet(text, pack.words)));
                void look();
                return true;
            },
        });
    }

    /** A model's part of the list: { block, head } with its cover, `said` over its name. */
    function modelPart(model, className, said) {
        const block = el('section', `anomalous-ps-model ${className}`);
        block.dataset.model = model.key;
        block.classList.toggle('is-picked', model.key === picked);
        const head = el('div', 'anomalous-ps-model-head');
        const name = el('span', 'anomalous-ps-model-name', model.title);
        name.title = `${model.title}\n${model.name}`;
        const names = el('div', 'anomalous-ps-model-names');
        names.append(el('span', 'anomalous-ps-model-kind', said), name);
        head.append(smallCover(model.cover, model.title), names);
        block.append(head);
        return { block, head };
    }

    function modelBlock(model) {
        const packs = packsOf(model);
        const kind = t(model.main ? 'promptWordsMain' : 'promptWordsLora');
        const { block, head } = modelPart(model, packs.length ? '' : 'is-bare', packs.length ? kind : `${kind} · ${t('promptWordsNone')}`);
        if (model.model && wordPacks(model.meta).length < PACKS_MAX) {
            const add = button('anomalous-ps-mini', t('promptWordsNew'), () => newPack(model, add), t('promptWordsNewHint'));
            head.append(add);
        }
        for (const pack of packs) {
            const node = button('anomalous-ps-pack', '', () => onBox(box => box.togglePack(pack.id)));
            const said = el('span', 'anomalous-ps-pack-said');
            const top = el('span', 'anomalous-ps-pack-top');
            top.append(el('span', 'anomalous-ps-pack-name', pack.label), said);
            node.append(top, el('span', 'anomalous-ps-pack-words', pack.words.join(', ')));
            rows.push({ node, said, pack, key: model.key });
            block.append(node);
        }
        return block;
    }

    /** A LoRA doing nothing now whose words the box still has. */
    function leftover(model, words) {
        const { block, head } = modelPart(model, 'is-stale', t(STATE_KEYS[model.state]));
        head.append(button('anomalous-ps-mini', t('loraDeckClean'), () => onBox(box => box.edit(text => takeSet(text, words, usedElsewhere())))));
        block.append(el('p', 'anomalous-ps-model-note', t('loraDeckStaleNote')), el('span', 'anomalous-ps-pack-words', words.join(', ')));
        return block;
    }

    /** What depends on the box's text: which packs are in, what is left of models switched off, and so the covers. */
    function mark() {
        const text = textNow();
        const found = target.positive()?.packs() || [];
        const now = JSON.stringify([text, found.map(pack => [pack.id, pack.missing])]);
        if (marked === now) return;
        marked = now;
        const states = new Map(models.filter(model => model.state === 'on').map(model => [model.key, 'none']));
        for (const { node, said, pack: { id, words, loose }, key } of rows) {
            const missing = found.find(pack => pack.id === id)?.missing;
            states.set(key, target.positive() ? 'out' : 'unread');
            node.setAttribute('aria-pressed', missing?.length ? 'mixed' : String(Boolean(missing)));
            node.classList.toggle('is-short', Boolean(missing?.length && !loose));
            node.title = missing?.length ? t('promptPackFillHint', { words: missing.join(', ') }) : t(missing ? 'promptWordsOutHint' : 'promptWordsAddHint');
            said.textContent = !missing ? t('promptWordsAdd') : !missing.length ? t('promptWordsIn')
                : loose ? t('promptWordsSome', { count: words.length - missing.length, all: words.length }) : t('promptPackShort', { count: missing.length });
        }
        const inKey = new Map(models.map(model => [model.key, rows.filter(row => row.key === model.key).flatMap(row => found.filter(pack => pack.id === row.pack.id))]));
        for (const [key, packs] of inKey) if (packs.length) states.set(key, packs.some(isWhole) ? 'in' : 'short');
        const kept = new Set(usedElsewhere().map(tagKey));
        left.replaceChildren(...models.filter(model => model.state !== 'on').flatMap(model => {
            const words = wordsIn(text, wordsOf(model)).filter(word => !kept.has(tagKey(word)) && !isQualityTag(word));
            if (words.length) states.set(model.key, 'left');
            return words.length ? [leftover(model, words)] : [];
        }));
        // As in the list: those with words first.
        const shown = models.filter(model => states.has(model.key)).map(model => ({ ...model, state: states.get(model.key), packs: inKey.get(model.key) }));
        covers.show([...shown.filter(model => model.state !== 'none'), ...shown.filter(model => model.state === 'none')]);
        if (picked && !states.has(picked)) onPick('');
    }

    function draw() {
        rows = [];
        marked = null;
        const on = models.filter(model => model.state === 'on');
        // Those with words first; the ones without, a line each, after them.
        const blocks = on.map(modelBlock);
        list.replaceChildren(...blocks.filter(block => !block.classList.contains('is-bare')), ...blocks.filter(block => block.classList.contains('is-bare')));
        if (!on.length) list.append(el('p', 'anomalous-ps-cards-empty', t('promptWordsNoModel')));
        onPacks(rows.map(row => row.pack));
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
        const seen = seenOn(graph);
        const here = workflowLoras(graph);
        for (const name of here) seen.add(name);
        const gone = [...seen].filter(name => !here.includes(name) && !isLoraNamed(graph, name));
        const entries = [...found.values(), ...gone.map(name => ({ name, main: false, state: 'gone' }))]
            .map(({ name, main, state }) => ({ name, main, state }));
        const key = JSON.stringify([entries, packsVersion()]);
        if (key === drawn) { mark(); return; }
        asking = true;
        try {
            const read = await readModels(entries, scope.signal);
            if (scope.signal.aborted) return;
            models = read;
            drawn = key;
            draw();
        } catch { /* asked again at the next look */ } finally {
            asking = false;
        }
    }

    const timer = setInterval(() => void look(), POLL_MS);
    scope.onDispose(() => clearInterval(timer));
    queueMicrotask(() => void look());
    return {
        element,
        covers: covers.element,
        any: () => modelsFor(graphNow() || app.graph).length > 0,
        pick(key) {
            picked = key;
            covers.pick(key);
            for (const block of element.querySelectorAll('.anomalous-ps-model')) block.classList.toggle('is-picked', block.dataset.model === key);
        },
    };
}

/**
 * Current node's word packs for a selected LoRA (ui_node_assistant.js). For ComfyUI's own single-LoRA
 * loaders it always shows, a LoRA with no pack too: its packs as tabs (the default first; a tab marked
 * when its positive prompt holds all its words), the words of the one picked (each marked when the prompt
 * has it), its recommended strength, and Put in (or Switch to this pack, the other packs' words taken out
 * when the remembered tick says so; a word a LoRA still on uses stays), Take out, Use the strength, Edit,
 * Make default, Delete; a new pack from "+ New", its form in ui_lora_pack_form.js. The packs are the ones
 * every other place reads (POST /anomalous/update_metadata's prompt_packs; the first is the model editor's
 * fields). Other LoRA nodes (rgthree's rows, other loaders) only show the default's words, as before. The
 * prompt is chosen among the boxes connected to this loader. With none, copying is offered. Each change on the canvas is one Ctrl+Z step, also undone from its toast; a pack
 * deleted comes back from its toast's Undo.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales_model_sources.js';
import { canvasLoras, chooseTarget, isLoraLoader, soleTarget } from './lora_canvas.js';
import { activePack, officialWords, wordIn, wordPack, wordPacks } from './lora_words.js';
import { forgetLoraPacks, loraPacks } from './lora_words_data.js';
import { applyLoraChange, weightEntries, wordsStillUsed } from './lora_sync.js';
import { materialNodeHeading } from './material_inspector.js';
import { loraSyncPrefs, loraSyncTicks, tellLoraSync } from './ui_lora_auto_sync.js';
import { loraPackForm } from './ui_lora_pack_form.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PACKS_MAX = 12;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function action(label, onClick, extra = '') {
    const node = el('button', `anomalous-lorawords-btn ${extra}`.trim(), label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

const packLabel = (pack, index) => pack.name || (index === 0 ? t('loraPackDefault') : t('loraPackNth', { n: index + 1 }));

/**
 * The line a LoRA's card in the model picker carries when the user gave it words or a strength:
 * "专属词 a, b · 推荐 0.8 · 另 1 套", the whole of it on hover; null otherwise (Civitai's words stay off the cards).
 */
export function loraWordsTag(meta = {}) {
    const pack = wordPack(meta);
    const own = pack.source === 'user' ? pack.words : [];
    const more = Math.max(0, wordPacks(meta).length - 1);
    if (!own.length && pack.weight === null && !more) return null;
    const parts = [own.length ? `${t('loraWordsField')} ${own.join(', ')}` : '', pack.weight !== null ? t('loraWordsWeightIs', { weight: pack.weight }) : '',
        more ? t('loraPackAlsoMore', { count: more }) : ''];
    const tag = el('div', 'anomalous-picker-lorawords', parts.filter(Boolean).join(' · '));
    tag.title = tag.textContent;
    return tag;
}

async function savePacks(place, packs) {
    const response = await fetch('/anomalous/update_metadata', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...place, prompt_packs: packs.map(pack => ({ name: pack.name, words: pack.words.join(', '), weight: pack.weight })) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== 'success') throw new Error(data.message || `HTTP ${response.status}`);
    forgetLoraPacks();
    return data.prompt_packs || [];
}

/**
 * Adds the card for the LoRA `name` held by `node` to `zone`; `place` ({ type, path_idx, subfolder, filename })
 * is where its packs are saved. Returns whether it shows.
 */
export function renderLoraWordsCard(zone, { node, name, meta, place = null }) {
    const editable = Boolean(place) && isLoraLoader(node);
    const official = officialWords(meta);
    let packs = editable ? wordPacks(meta) : [];
    const legacy = wordPack(meta); // other nodes: the default's words (or the trigger words), as before
    if (!editable && !legacy.words.length && legacy.weight === null) return false;
    const card = el('section', 'anomalous-lorawords');
    zone.append(card);
    let picked = null; // the tab shown; null: the pack the prompt holds
    let editing = null; // { index } (-1: a new pack) while the form shows
    let busy = false;
    const graphOf = () => node.graph || app.graph;

    const keepWords = async graph => {
        const read = await loraPacks(canvasLoras(graph).map(item => item.name)).catch(() => null);
        return read && wordsStillUsed(graph, read, canvasLoras(graph).filter(item => item.node === node));
    };
    const run = (change, copy = []) => {
        try {
            const done = applyLoraChange(app, change);
            const unwritten = change.target ? [] : copy;
            draw();
            if (done.changed || unwritten.length) tellLoraSync({ done: done.changed ? done : null, unwritten, reason: change.reason, weight: change.weights?.[0]?.value }, draw);
            else showWorkbenchToast(t('loraSyncNothing'));
        } catch (error) {
            showWorkbenchToast(t('loraSyncFailed', { error: t(error.message) }));
        }
    };
    /** Puts `pack` in; `others`: the words the other packs have, taken out when the tick says so. */
    const putIn = async (pack, others = []) => {
        const graph = graphOf();
        const { target, reason } = soleTarget(graph, node);
        const prefs = loraSyncPrefs();
        const keep = others.length && prefs.words ? await keepWords(graph) : [];
        if (!card.isConnected || (target && soleTarget(graphOf(), node).target?.box.widget !== target.box.widget)) return;
        run({ target, reason, add: target ? pack.words : [], remove: target && prefs.words && keep ? others : [], keep: keep || [],
            weights: prefs.weight && pack.weight !== null ? [{ node, value: pack.weight }] : [] }, pack.words);
    };
    const takeOut = async (words) => {
        const graph = graphOf();
        const { target } = soleTarget(graph, node);
        const keep = await keepWords(graph);
        if (card.isConnected && target && keep && soleTarget(graphOf(), node).target?.box.widget === target.box.widget) run({ target, remove: words, keep });
    };
    const store = async (next, { told, undo = null, then = () => {} } = {}) => {
        if (busy) return false;
        busy = true;
        draw();
        try {
            const saved = await savePacks(place, next);
            meta.prompt_packs = saved;
            meta.prompt_words = saved[0]?.words || '';
            meta.prompt_weight = saved[0]?.weight ?? null;
            packs = wordPacks(meta);
            busy = false;
            then();
            draw();
            showWorkbenchToast(told, undo ? { label: t('loraSyncUndo'), run: () => void store(undo, { told: t('loraSyncUndone') }) } : null);
            return true;
        } catch (error) {
            busy = false;
            draw();
            showWorkbenchToast(t('loraPackSaveFailed', { error: error.message }));
            return false;
        }
    };

    const chips = (words, text, target) => {
        const list = el('div', 'anomalous-lorawords-list');
        for (const word of words) {
            const inside = Boolean(target) && wordIn(text, word);
            const chip = el('button', inside ? 'anomalous-lorawords-word is-in' : 'anomalous-lorawords-word', word);
            chip.type = 'button';
            chip.title = target ? t(inside ? 'loraWordsInPrompt' : 'loraPackPut') : t('clickToCopy') + word;
            chip.onclick = () => target ? run({ target, add: [word] }) : navigator.clipboard?.writeText(word);
            list.append(chip);
        }
        return list;
    };
    const where = (target, targets) => {
        const row = el('label', 'anomalous-lorawords-where');
        const label = item => `${materialNodeHeading(item.node) || item.node.type} #${item.node.id}`;
        if (targets.length < 2) {
            row.textContent = target ? t('loraSyncTarget', { node: label(target) }) : t('loraCopyOnly');
            return row;
        }
        const select = el('select');
        targets.forEach((item, index) => {
            const twin = targets.some(other => other !== item && other.node === item.node);
            const option = el('option', '', label(item) + (twin ? ' · ' + item.box.name : ''));
            option.value = String(index);
            option.selected = item === target;
            select.append(option);
        });
        select.onchange = () => { chooseTarget(node, targets[Number(select.value)]); draw(); };
        row.append(el('span', '', t('loraTargetBox')), select);
        return row;
    };

    /** The words of one set (a pack, or the trigger words when there is none) with what can be done with them. */
    const view = (words, weight, { target, targets, text }) => {
        const parts = [];
        if (words.length) parts.push(chips(words, text, target), where(target, targets));
        const buttons = el('div', 'anomalous-lorawords-actions');
        const missing = target ? words.filter(word => !wordIn(text, word)) : [];
        const present = target ? words.filter(word => wordIn(text, word)) : [];
        const others = packs.filter((_, index) => index !== picked).flatMap(pack => pack.words).filter(word => !words.some(own => own.toLowerCase() === word.toLowerCase()));
        const switching = target && others.some(word => wordIn(text, word));
        if (missing.length || switching) {
            buttons.append(action(t(switching ? 'loraPackSwitch' : 'loraPackPut'), () => void putIn({ words, weight }, others), 'is-main anomalous-lorawords-put'));
        }
        if (present.length) buttons.append(action(t('loraWordsTakeOut'), () => void takeOut(words), 'anomalous-lorawords-out'));
        if (weightEntries(node, weight).length) buttons.append(action(t('loraWordsUseWeight', { weight }), () => run({ weights: [{ node, value: weight }] }), 'anomalous-lorawords-use-weight'));
        if (!target && words.length) buttons.append(action(t('loraSyncCopy'), () => navigator.clipboard?.writeText(words.join(', '))));
        if (buttons.children.length) parts.push(buttons);
        return parts;
    };

    const tabs = (text) => {
        const row = el('div', 'anomalous-lorapack-tabs');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', t('loraPacksTitle'));
        packs.forEach((pack, index) => {
            const whole = pack.words.length && pack.words.every(word => wordIn(text, word));
            const tab = action(packLabel(pack, index), () => { picked = index; editing = null; draw(); },
                `anomalous-lorapack-tab${whole ? ' is-in' : ''}${index === 0 ? ' is-default' : ''}`);
            tab.setAttribute('aria-pressed', String(index === picked && !editing));
            tab.title = [index === 0 ? t('loraPackDefault') : '', whole ? t('loraWordsInPrompt') : ''].filter(Boolean).join(' · ');
            row.append(tab);
        });
        if (packs.length < PACKS_MAX) {
            const add = action(t('loraPackNew'), () => { editing = { index: -1 }; draw(); }, 'anomalous-lorapack-tab is-new');
            add.setAttribute('aria-pressed', String(editing?.index === -1));
            row.append(add);
        }
        return row;
    };

    const form = () => {
        const index = editing.index;
        return loraPackForm({
            pack: index >= 0 ? packs[index] : null, official,
            onCancel: () => { editing = null; draw(); },
            onSave: (pack, put) => {
                const next = index >= 0 ? packs.map((item, at) => (at === index ? pack : item)) : [...packs, pack];
                const at = index >= 0 ? index : next.length - 1;
                void store(next, { told: t('loraPackSaved'), then: () => { editing = null; picked = Math.min(at, packs.length - 1); } }).then((ok) => {
                    if (ok && put) void putIn(packs[picked], packs.filter((_, other) => other !== picked).flatMap(item => item.words));
                });
            },
        });
    };

    function draw() {
        if (!card.isConnected) return;
        const graph = graphOf();
        const { target, targets } = soleTarget(graph, node);
        const text = String(target?.box.widget.value ?? '');
        const state = { target, targets, text };
        card.replaceChildren();
        card.classList.toggle('is-busy', busy);
        const head = el('div', 'anomalous-lorawords-head');
        head.append(el('span', 'anomalous-lorawords-title', t(editable ? 'loraPacksTitle' : legacy.source === 'user' ? 'loraWordsField' : 'loraWordsTrigger')));
        card.append(head);
        if (editable) {
            const prefs = el('details', 'anomalous-lorapack-prefs');
            const summary = el('summary', '', '⚙');
            summary.title = t('loraPackPrefs');
            summary.setAttribute('aria-label', summary.title);
            prefs.append(summary, loraSyncTicks());
            head.append(prefs);
        }
        if (!editable) {
            if (legacy.weight !== null) head.append(el('span', 'anomalous-lorawords-weight', t('loraWordsWeightIs', { weight: legacy.weight })));
            card.append(...view(legacy.words, legacy.weight, state));
            return;
        }
        if (picked === null || picked >= packs.length) picked = packs.length ? activePack(packs, text) : 0;
        if (packs.length || editing) card.append(tabs(text));
        if (editing) {
            card.append(form());
        } else if (packs.length) {
            const pack = packs[picked];
            if (pack.weight !== null) head.append(el('span', 'anomalous-lorawords-weight', t('loraWordsWeightIs', { weight: pack.weight })));
            const extra = [action(t('loraPackEdit'), () => { editing = { index: picked }; draw(); }, 'anomalous-lorapack-edit')];
            if (picked > 0) {
                extra.push(action(t('loraPackMakeDefault'), () => {
                    const index = picked;
                    void store([packs[index], ...packs.filter((_, at) => at !== index)], { told: t('loraPackMadeDefault', { name: packLabel(packs[index], index) }), then: () => { picked = 0; } });
                }, 'anomalous-lorapack-default'));
            }
            extra.push(action(t('loraPackDelete'), () => {
                const index = picked;
                const before = packs;
                void store(packs.filter((_, at) => at !== index), { told: t('loraPackDeleted', { name: packLabel(before[index], index) }), undo: before, then: () => { picked = null; } });
            }, 'is-quiet anomalous-lorapack-delete'));
            card.append(...view(pack.words, pack.weight, state));
            const available = official.filter(word => !pack.words.some(own => own.toLowerCase() === word.toLowerCase()));
            if (available.length) card.append(el('span', 'anomalous-lorawords-title', t('loraPackOfficial')), chips(available, text, target));
            head.querySelector('details').append(...extra);
        } else {
            if (official.length) {
                card.append(el('span', 'anomalous-lorawords-title', t('loraPackOfficial')));
                card.append(chips(official, text, target), where(target, targets));
            }
            const actions = el('div', 'anomalous-lorawords-actions');
            actions.append(action(t('loraPackCreate'), () => { editing = { index: -1 }; draw(); }, 'is-main anomalous-lorapack-create'));
            card.append(actions);
        }
        card.querySelectorAll('button').forEach(button => { if (busy) button.disabled = true; });
    }

    draw();
    return true;
}

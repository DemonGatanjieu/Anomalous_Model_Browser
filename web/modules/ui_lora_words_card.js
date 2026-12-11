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
import { canvasLoras, canvasMainModels, chooseTarget, isBaseModelLoader, isLoraLoader, soleTarget } from './lora_canvas.js';
import { activePack, officialWords, wordIn, wordPack, wordPacks } from './lora_words.js';
import { forgetLoraPacks, loraPacks, WORD_PACK_FOLDERS } from './lora_words_data.js';
import { applyLoraChange, weightEntries, wordsStillUsed } from './lora_sync.js';
import { materialNodeHeading } from './material_inspector.js';
import { clearGlow, glowNodes, showNodes } from './ui_copilot_glow.js';
import { loraSyncPrefs, loraSyncTicks, tellLoraSync } from './ui_lora_auto_sync.js';
import { loraPackForm } from './ui_lora_pack_form.js';
import { bindPackPreview, hidePackPreview } from './ui_pack_preview.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const PACKS_MAX = 12;
const POLL_MS = 260;

function leftCovered() {
    const box = document.getElementById('anomalous-container');
    if (!box || box.style.display === 'none' || typeof box.getBoundingClientRect !== 'function') return 0;
    const rect = box.getBoundingClientRect();
    return rect.width > 0 && rect.left < 80 ? Math.max(0, Math.round(rect.right)) : 0;
}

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
export function loraWordsTag(meta = {}, { showWeight = true } = {}) {
    const pack = wordPack(meta);
    const own = pack.source === 'user' ? pack.words : [];
    const more = Math.max(0, wordPacks(meta).length - 1);
    const hasWeight = showWeight && pack.weight !== null;
    if (!own.length && !hasWeight && !more) return null;
    const parts = [own.length ? `${t('loraWordsField')} ${own.join(', ')}` : '', hasWeight ? t('loraWordsWeightIs', { weight: pack.weight }) : '',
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
 * Adds the word-packs card for `name` held by `node` (LoRA or base model) to `zone`; `place`
 * ({ type, path_idx, subfolder, filename }) is where its packs are saved. Returns whether it shows.
 */
export function renderLoraWordsCard(zone, { node, name, meta, place = null, allowWeight = true, signal = null }) {
    const editable = Boolean(place) && (allowWeight ? isLoraLoader(node) : isBaseModelLoader(node));
    const official = officialWords(meta);
    let packs = editable ? wordPacks(meta) : [];
    const legacy = wordPack(meta); // other nodes (e.g. rgthree Power Lora): default pack only
    if (!editable && !legacy.words.length && (!allowWeight || legacy.weight === null)) return false;
    const card = el('section', 'anomalous-lorawords');
    zone.append(card);
    let picked = null; // the tab shown; null: the pack the prompt holds
    let editing = null; // { index } (-1: a new pack) while the form shows
    let busy = false;
    let hoveringNodeId = null;
    const graphOf = () => node.graph || app.graph;

    const stopHoverGlow = () => {
        if (hoveringNodeId === null) return;
        clearGlow([hoveringNodeId]);
        hoveringNodeId = null;
    };
    const bindCanvasLocator = (control, targetNode) => {
        if (!targetNode) return;
        control.addEventListener('mouseenter', () => {
            hoveringNodeId = targetNode.id;
            glowNodes([targetNode.id], { duration: 60000 });
        });
        control.addEventListener('mouseleave', stopHoverGlow);
        control.addEventListener('focus', () => {
            hoveringNodeId = targetNode.id;
            glowNodes([targetNode.id], { duration: 60000 });
        });
        control.addEventListener('blur', stopHoverGlow);
        control.addEventListener('click', () => {
            hoveringNodeId = null; // keep the click-locate glow after mouse leaves
            showNodes([targetNode.id], leftCovered(), { side: 'left', duration: 3200 });
        });
    };

    const keepWords = async graph => {
        const namesOnCanvas = [...canvasLoras(graph), ...canvasMainModels(graph)].map(item => item.name);
        const read = await loraPacks(namesOnCanvas, { folderTypes: WORD_PACK_FOLDERS }).catch(() => null);
        return read && wordsStillUsed(graph, read, [...canvasLoras(graph), ...canvasMainModels(graph)].filter(item => item.node === node));
    };
    const run = (change, copy = []) => {
        try {
            const done = applyLoraChange(app, change);
            const unwritten = change.target ? [] : copy;
            if (change.target && (done.added.length || done.removed.length)) glowNodes([change.target.node.id], { duration: 1400 });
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
            weights: allowWeight && prefs.weight && pack.weight !== null ? [{ node, value: pack.weight }] : [] }, pack.words);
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
            chip.setAttribute('aria-pressed', String(inside));
            chip.title = target ? t(inside ? 'loraWordToggleIn' : 'loraWordToggleOut') : t('clickToCopy') + word;
            chip.onclick = () => {
                if (!target) { navigator.clipboard?.writeText(word); return; }
                if (inside) void takeOut([word]);
                else run({ target, add: [word] });
            };
            list.append(chip);
        }
        return list;
    };
    const where = (target, targets) => {
        const row = el('div', 'anomalous-lorawords-where');
        const label = item => `${materialNodeHeading(item.node) || item.node.type} #${item.node.id}`;
        if (!targets.length) {
            row.append(el('span', 'anomalous-lorawords-where-text', t('loraCopyOnly')));
            return row;
        }
        if (targets.length === 1) {
            const locate = el('button', 'anomalous-lorawords-target-btn', `⌖ ${t('loraSyncTarget', { node: label(target) })}`);
            locate.type = 'button';
            locate.title = t('loraPackLocateHint');
            bindCanvasLocator(locate, target.node);
            row.append(locate);
            return row;
        }
        const wrap = el('label', 'anomalous-lorawords-where-pick');
        const select = el('select');
        targets.forEach((item, index) => {
            const twin = targets.some(other => other !== item && other.node === item.node);
            const option = el('option', '', label(item) + (twin ? ' · ' + item.box.name : ''));
            option.value = String(index);
            option.selected = item === target;
            select.append(option);
        });
        select.onchange = () => {
            const next = targets[Number(select.value)];
            chooseTarget(node, next);
            glowNodes([next.node.id], { duration: 2400 });
            draw();
        };
        wrap.append(el('span', '', t('loraTargetBox')), select);
        const locate = el('button', 'anomalous-lorawords-locate', `⌖ ${t('loraPackLocate')}`);
        locate.type = 'button';
        locate.title = t('loraPackLocateHint');
        bindCanvasLocator(locate, target.node);
        row.append(wrap, locate);
        return row;
    };

    /** Status pill for a word set: in prompt, partial, or not in prompt. */
    const statusBadge = (words, text, target) => {
        if (!target || !words.length) return null;
        const have = words.filter(word => wordIn(text, word)).length;
        const kind = have === words.length ? 'is-in' : have > 0 ? 'is-partial' : 'is-out';
        const label = have === words.length ? t('loraPackStateIn') : have > 0 ? t('loraPackStatePartial', { have, total: words.length }) : t('loraPackStateOut');
        return el('span', `anomalous-lorapack-state ${kind}`, label);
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
        if (allowWeight && weightEntries(node, weight).length) buttons.append(action(t('loraWordsUseWeight', { weight }), () => run({ weights: [{ node, value: weight }] }), 'anomalous-lorawords-use-weight'));
        if (!target && words.length) buttons.append(action(t('loraSyncCopy'), () => navigator.clipboard?.writeText(words.join(', '))));
        if (buttons.children.length) parts.push(buttons);
        return parts;
    };

    const tabs = (text, hasTarget) => {
        const row = el('div', 'anomalous-lorapack-tabs');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', t('loraPacksTitle'));
        packs.forEach((pack, index) => {
            const have = hasTarget ? pack.words.filter(word => wordIn(text, word)).length : 0;
            const whole = hasTarget && pack.words.length > 0 && have === pack.words.length;
            const partial = hasTarget && have > 0 && !whole;
            const tab = action(packLabel(pack, index), () => { picked = index; editing = null; draw(); },
                `anomalous-lorapack-tab${whole ? ' is-in' : partial ? ' is-partial' : ''}${index === 0 ? ' is-default' : ''}`);
            tab.setAttribute('aria-pressed', String(index === picked && !editing));
            bindPackPreview(tab, () => ({ name: packLabel(pack, index), words: pack.words, weight: pack.weight, showWeight: allowWeight, text, hasTarget }));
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
            pack: index >= 0 ? packs[index] : null, official, allowWeight,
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

    const sampleState = () => {
        const { target, targets } = soleTarget(graphOf(), node);
        return JSON.stringify([targets.map(item => `${item.node.id}:${item.box.name}`), target?.node.id ?? null, String(target?.box.widget.value ?? '')]);
    };
    let lastSample = '';

    function draw() {
        if (!card.isConnected) return;
        hidePackPreview();
        stopHoverGlow();
        const graph = graphOf();
        const { target, targets } = soleTarget(graph, node);
        const text = String(target?.box.widget.value ?? '');
        const state = { target, targets, text };
        lastSample = sampleState();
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
            prefs.append(summary, loraSyncTicks({ showWeight: allowWeight }));
            head.append(prefs);
        }
        if (!editable) {
            if (allowWeight && legacy.weight !== null) head.append(el('span', 'anomalous-lorawords-weight', t('loraWordsWeightIs', { weight: legacy.weight })));
            card.append(...view(legacy.words, allowWeight ? legacy.weight : null, state));
            return;
        }
        if (picked === null || picked >= packs.length) picked = packs.length ? activePack(packs, text) : 0;
        if (packs.length || editing) card.append(tabs(text, Boolean(target)));
        if (editing) {
            card.append(form());
        } else if (packs.length) {
            const pack = packs[picked];
            if (allowWeight && pack.weight !== null) head.append(el('span', 'anomalous-lorawords-weight', t('loraWordsWeightIs', { weight: pack.weight })));
            const bar = el('div', 'anomalous-lorapack-bar');
            const badge = statusBadge(pack.words, text, target);
            if (badge) bar.append(badge);
            const manage = el('div', 'anomalous-lorapack-manage');
            manage.append(action(t('loraPackEdit'), () => { editing = { index: picked }; draw(); }, 'is-quiet anomalous-lorapack-edit'));
            if (picked > 0) {
                manage.append(action(t('loraPackMakeDefault'), () => {
                    const index = picked;
                    void store([packs[index], ...packs.filter((_, at) => at !== index)], { told: t('loraPackMadeDefault', { name: packLabel(packs[index], index) }), then: () => { picked = 0; } });
                }, 'is-quiet anomalous-lorapack-default'));
            }
            manage.append(action(t('loraPackDelete'), () => {
                const index = picked;
                const before = packs;
                void store(packs.filter((_, at) => at !== index), { told: t('loraPackDeleted', { name: packLabel(before[index], index) }), undo: before, then: () => { picked = null; } });
            }, 'is-quiet is-danger anomalous-lorapack-delete'));
            bar.append(manage);
            card.append(bar, ...view(pack.words, allowWeight ? pack.weight : null, state));
            const available = official.filter(word => !pack.words.some(own => own.toLowerCase() === word.toLowerCase()));
            if (available.length) card.append(el('span', 'anomalous-lorawords-title', t('loraPackOfficial')), chips(available, text, target));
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
    if (signal) {
        const timer = setInterval(() => {
            if (!card.isConnected || editing || busy) return;
            const next = sampleState();
            if (next !== lastSample) draw();
        }, POLL_MS);
        signal.addEventListener('abort', () => {
            clearInterval(timer);
            hidePackPreview();
            stopHoverGlow();
        }, { once: true });
    }
    return true;
}

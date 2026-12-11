/**
 * Current node's word packs for a selected LoRA or base model (ui_node_assistant.js).
 * Shows every saved pack as a scannable row (name, optional weight, live 1-line words preview,
 * active badge or 1-click Apply/Switch), expands the inspected pack below with clickable ON/OFF
 * word chips, visible Edit/Make default/Delete controls, and an interactive canvas target picker
 * (ui_lora_card_menus.js) plus centered pack creation/editing dialog (ui_lora_pack_form.js).
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales_model_sources.js';
import { canvasLoras, canvasMainModels, chooseTarget, isBaseModelLoader, isLoraLoader, soleTarget } from './lora_canvas.js';
import { activePack, officialWords, wordIn, wordPack, wordPacks } from './lora_words.js';
import { forgetLoraPacks, loraPacks, WORD_PACK_FOLDERS } from './lora_words_data.js';
import { applyLoraChange, weightEntries, wordsStillUsed } from './lora_sync.js';
import { clearGlow, glowNodes, showNodes } from './ui_copilot_glow.js';
import { loraSyncPrefs, tellLoraSync } from './ui_lora_auto_sync.js';
import { closeLoraCardPopovers, createAutoSyncButton, createTargetPicker } from './ui_lora_card_menus.js';
import { openLoraPackDialog } from './ui_lora_pack_form.js';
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
 * "专属词 a, b · 推荐 0.8 · 另 1 套", the whole of it on hover; null otherwise.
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
export function renderLoraWordsCard(zone, { node, name, modelTitle = '', meta, place = null, allowWeight = true, signal = null }) {
    const editable = Boolean(place) && (allowWeight ? isLoraLoader(node) : isBaseModelLoader(node));
    const official = officialWords(meta);
    let packs = editable ? wordPacks(meta) : [];
    const legacy = wordPack(meta); // other nodes (e.g. rgthree Power Lora): default pack only
    if (!editable && !legacy.words.length && (!allowWeight || legacy.weight === null)) return false;
    const card = el('section', 'anomalous-lorawords');
    zone.append(card);
    let picked = null; // the pack inspected below; null auto-picks the active one
    let busy = false;
    let hoveringNodeId = null;
    const graphOf = () => node.graph || app.graph;

    const stopHoverGlow = () => {
        if (hoveringNodeId === null) return;
        clearGlow([hoveringNodeId]);
        hoveringNodeId = null;
    };
    const hoverNode = (nodeId) => {
        if (hoveringNodeId !== null && hoveringNodeId !== nodeId) clearGlow([hoveringNodeId]);
        hoveringNodeId = nodeId;
        glowNodes([nodeId], { duration: 60000 });
    };
    const locateNode = (nodeId) => {
        hoveringNodeId = null;
        showNodes([nodeId], leftCovered(), { side: 'left', duration: 3200 });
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
    const otherPackWords = (index, words) => packs
        .filter((_, at) => at !== index)
        .flatMap(pack => pack.words)
        .filter(word => !words.some(own => own.toLowerCase() === word.toLowerCase()));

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

    const openEditor = (index, trigger) => {
        closeLoraCardPopovers();
        openLoraPackDialog({
            pack: index >= 0 ? packs[index] : null,
            modelTitle: modelTitle || name,
            official, allowWeight, anchor: trigger,
            onSave: async (pack, put) => {
                const next = index >= 0 ? packs.map((item, at) => (at === index ? pack : item)) : [...packs, pack];
                const at = index >= 0 ? index : next.length - 1;
                const ok = await store(next, { told: t('loraPackSaved'), then: () => { picked = Math.min(at, packs.length - 1); } });
                if (ok && put && packs[picked]) void putIn(packs[picked], otherPackWords(picked, packs[picked].words));
                return ok;
            },
        });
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

    const targetRow = (target, targets) => createTargetPicker({
        target, targets,
        onHoverNode: hoverNode,
        onLeaveNode: stopHoverGlow,
        onLocateNode: locateNode,
        onChoose: (next) => {
            chooseTarget(node, next);
            hoveringNodeId = null;
            glowNodes([next.node.id], { duration: 2400 });
            draw();
        },
    });

    const statusBadge = (words, text, target) => {
        if (!target || !words.length) return null;
        const have = words.filter(word => wordIn(text, word)).length;
        const kind = have === words.length ? 'is-in' : have > 0 ? 'is-partial' : 'is-out';
        const label = have === words.length ? t('loraPackStateIn') : have > 0 ? t('loraPackStatePartial', { have, total: words.length }) : t('loraPackStateOut');
        return el('span', `anomalous-lorapack-state ${kind}`, label);
    };

    const packList = (text, target) => {
        const list = el('div', 'anomalous-lorapack-list');
        list.setAttribute('role', 'group');
        list.setAttribute('aria-label', t('loraPacksTitle'));
        const hasTarget = Boolean(target);
        packs.forEach((pack, index) => {
            const have = hasTarget ? pack.words.filter(word => wordIn(text, word)).length : 0;
            const whole = hasTarget && pack.words.length > 0 && have === pack.words.length;
            const partial = hasTarget && have > 0 && !whole;
            const others = otherPackWords(index, pack.words);
            const switching = hasTarget && others.some(word => wordIn(text, word));

            const row = el('div', `anomalous-lorapack-row${index === picked ? ' is-selected' : ''}${whole ? ' is-in' : partial ? ' is-partial' : ''}`);
            const tab = el('button', `anomalous-lorapack-tab${whole ? ' is-in' : partial ? ' is-partial' : ''}${index === 0 ? ' is-default' : ''}`);
            tab.type = 'button';
            tab.setAttribute('aria-pressed', String(index === picked));
            const top = el('span', 'anomalous-lorapack-tab-top');
            top.append(el('span', 'anomalous-lorapack-tab-name', packLabel(pack, index)));
            if (allowWeight && pack.weight !== null) top.append(el('span', 'anomalous-lorapack-tab-weight', String(pack.weight)));
            tab.append(top);
            if (pack.words.length) tab.append(el('span', 'anomalous-lorapack-tab-sub', pack.words.join(', ')));
            tab.onclick = () => { picked = index; draw(); };
            bindPackPreview(tab, () => ({ name: packLabel(pack, index), words: pack.words, weight: pack.weight, showWeight: allowWeight, text, hasTarget }));
            row.append(tab);

            if (hasTarget) {
                const act = el('div', 'anomalous-lorapack-row-act');
                if (whole && !switching) {
                    act.append(el('span', 'anomalous-lorapack-active-pill', t('loraPackActiveNow')));
                } else {
                    const apply = action(t(switching ? 'loraPackSwitch' : 'loraPackApplyNow'), () => {
                        picked = index;
                        void putIn(pack, others);
                    }, 'is-main anomalous-lorapack-quick-apply');
                    act.append(apply);
                }
                row.append(act);
            }
            list.append(row);
        });
        return list;
    };

    const viewActions = (words, weight, index, { target, text }) => {
        const buttons = el('div', 'anomalous-lorawords-actions');
        const missing = target ? words.filter(word => !wordIn(text, word)) : [];
        const present = target ? words.filter(word => wordIn(text, word)) : [];
        const others = index >= 0 ? otherPackWords(index, words) : [];
        const switching = target && others.some(word => wordIn(text, word));
        if (missing.length || switching) {
            buttons.append(action(t(switching ? 'loraPackSwitch' : 'loraPackPut'), () => void putIn({ words, weight }, others), 'is-main anomalous-lorawords-put'));
        }
        if (present.length) buttons.append(action(t('loraWordsTakeOut'), () => void takeOut(words), 'anomalous-lorawords-out'));
        if (allowWeight && weightEntries(node, weight).length) buttons.append(action(t('loraWordsUseWeight', { weight }), () => run({ weights: [{ node, value: weight }] }), 'anomalous-lorawords-use-weight'));
        if (!target && words.length) buttons.append(action(t('loraSyncCopy'), () => navigator.clipboard?.writeText(words.join(', '))));
        return buttons.children.length ? buttons : null;
    };

    const sampleState = () => {
        const { target, targets } = soleTarget(graphOf(), node);
        return JSON.stringify([targets.map(item => `${item.node.id}:${item.box.name}`), target?.node.id ?? null, String(target?.box.widget.value ?? '')]);
    };
    let lastSample = '';

    function draw() {
        if (!card.isConnected) return;
        hidePackPreview();
        closeLoraCardPopovers();
        stopHoverGlow();
        const graph = graphOf();
        const { target, targets } = soleTarget(graph, node);
        const text = String(target?.box.widget.value ?? '');
        const state = { target, targets, text };
        lastSample = sampleState();
        card.replaceChildren();
        card.classList.toggle('is-busy', busy);

        const head = el('div', 'anomalous-lorawords-head');
        const titleWrap = el('span', 'anomalous-lorawords-title-wrap');
        titleWrap.append(el('span', 'anomalous-lorawords-title', t(editable ? 'loraPacksTitle' : legacy.source === 'user' ? 'loraWordsField' : 'loraWordsTrigger')));
        if (editable && packs.length >= 2) titleWrap.append(el('span', 'anomalous-lorawords-count', String(packs.length)));
        head.append(titleWrap);
        if (editable) {
            const headActs = el('div', 'anomalous-lorawords-head-acts');
            headActs.append(createAutoSyncButton({ allowWeight }));
            if (packs.length > 0 && packs.length < PACKS_MAX) {
                const add = action(t('loraPackNew'), () => openEditor(-1, add), 'anomalous-lorapack-add');
                headActs.append(add);
            }
            head.append(headActs);
        }
        card.append(head);

        if (!editable) {
            if (allowWeight && legacy.weight !== null) head.append(el('span', 'anomalous-lorawords-weight', t('loraWordsWeightIs', { weight: legacy.weight })));
            if (legacy.words.length) card.append(chips(legacy.words, text, target), targetRow(target, targets));
            const acts = viewActions(legacy.words, allowWeight ? legacy.weight : null, -1, state);
            if (acts) card.append(acts);
            return;
        }

        if (picked === null || picked >= packs.length) picked = packs.length ? activePack(packs, text) : 0;

        if (packs.length) {
            card.append(packList(text, target));
            const pack = packs[picked];
            const detail = el('div', 'anomalous-lorapack-detail');
            const bar = el('div', 'anomalous-lorapack-bar');
            const badge = statusBadge(pack.words, text, target);
            if (badge) bar.append(badge);
            const manage = el('div', 'anomalous-lorapack-manage');
            const editBtn = action(t('loraPackEdit'), () => openEditor(picked, editBtn), 'is-quiet anomalous-lorapack-edit');
            manage.append(editBtn);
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
            detail.append(bar);
            if (pack.words.length) detail.append(chips(pack.words, text, target));
            detail.append(targetRow(target, targets));
            const acts = viewActions(pack.words, allowWeight ? pack.weight : null, picked, state);
            if (acts) detail.append(acts);
            card.append(detail);

            const available = official.filter(word => !pack.words.some(own => own.toLowerCase() === word.toLowerCase()));
            if (available.length) card.append(el('span', 'anomalous-lorawords-title', t('loraPackOfficial')), chips(available, text, target));
        } else {
            if (official.length) {
                card.append(el('span', 'anomalous-lorawords-title', t('loraPackOfficial')));
                card.append(chips(official, text, target), targetRow(target, targets));
            }
            const actions = el('div', 'anomalous-lorawords-actions');
            const createBtn = action(t('loraPackCreate'), () => openEditor(-1, createBtn), 'is-main anomalous-lorapack-create');
            actions.append(createBtn);
            card.append(actions);
        }
        card.querySelectorAll('button').forEach(button => { if (busy) button.disabled = true; });
    }

    draw();
    if (signal) {
        const timer = setInterval(() => {
            if (!card.isConnected || busy) return;
            const next = sampleState();
            if (next !== lastSample) draw();
        }, POLL_MS);
        signal.addEventListener('abort', () => {
            clearInterval(timer);
            hidePackPreview();
            closeLoraCardPopovers();
            stopHoverGlow();
        }, { once: true });
    }
    return true;
}

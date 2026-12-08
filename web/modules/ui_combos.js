/**
 * The Combos page (搭配): each saved combo of a main model, LoRAs and a prompt (the files
 * GET /anomalous/notebooks keeps, formerly Prompt Notes), or of the model and text nodes saved
 * from the canvas with their links (ui_combo_structure.js), as a card with its model's cover
 * (a combo kept from an output image shows that image)
 * and the foot every saved-asset card has (asset_card_foot.js): Put on canvas (notebook_canvas.js: a new
 * group of nodes that follows the pointer) and ⋯ (hand it to an AI, ui_ai_handoff.js; delete). A card opens
 * the combo in its editor (ui_notebook_editor.js), and dragged onto the canvas becomes a new group of nodes
 * where it is dropped. New names one and opens it.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { assetCardFoot } from './asset_card_foot.js';
import { freeComboName, getCombo, listCombos, readCombos } from './image_keep.js';
import { bindMaterialDrag } from './material_drag.js';
import { STRUCTURED } from './combo_slots.js';
import { chooseNewCombo, saveSelectionAsCombo, structuredComboMeta } from './ui_combo_structure.js';
import { el, button, fillCover, ingredientName } from './ui_combo_recipe.js';
import { modelIndex, modelInFolder } from './model_names.js';
import { modelNameSwitch } from './ui_model_name_switch.js';
import { handComboToAi } from './ui_ai_handoff.js';

function cover(url, image, fallback) {
    const box = el('div', 'anomalous-combo-cover');
    if (image?.filename) box.title = t('comboFromImage');
    fillCover(box, url, image, fallback);
    return box;
}

/** A combo's picture as its card shows it: the output it was kept from, else its
 * main model's cover, a structure's own; an empty tinted box without one. Also the model details' Related combos. */
export function comboCover(data = {}) {
    const structured = data.kind === STRUCTURED ? structuredComboMeta(data) : null;
    return cover(structured ? structured.cover : data.mainModel?.preview_url, data.source_image);
}

function comboCard(owner, note, load, index) {
    const data = note.card;
    const card = el('article', 'anomalous-combo-card');
    card.tabIndex = 0;
    const open = () => load(card, note, full => owner.openCombo(full));
    const place = (position, graph) => load(card, note, full => {
        if (app.graph !== graph) throw new Error('materialTargetChanged');
        owner.currentNotebook = full;
        owner.sendNotebookToCanvas(position);
    }, Boolean(position));
    card.onclick = open;
    card.onkeydown = (event) => {
        if (event.target === card && ['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            open();
        }
    };
    const body = el('div', 'anomalous-combo-body');
    const refs = data.model_refs || [];
    const main = data.main_path ?? data.model;
    const featured = refs.find(([, path]) => path === main) || refs[0];
    const promptOnly = !featured && !main && data.kind !== STRUCTURED && data.prompt && !data.lora_count;
    const meta = el('span', 'anomalous-combo-meta');
    if (featured || main) meta.append(ingredientName(featured?.[1] || main, featured?.[0], data.main_meta));
    else if (promptOnly) meta.textContent = t('comboGroupPrompts');
    else meta.textContent = data.kind === STRUCTURED ? t('aiMapNodes', { count: data.node_count }) : t('comboNoMainModel');
    const facts = [data.lora_count && t('comboLoraCount', { count: data.lora_count }),
        !promptOnly && data.prompt && t('comboGroupPrompts'), data.open_inputs && t('comboOpenInputsCount', { count: data.open_inputs })].filter(Boolean);
    body.append(el('strong', 'anomalous-combo-name', note.name), meta);
    if (facts.length) body.append(el('span', 'anomalous-combo-facts', facts.join(' · ')));
    if (index) {
        const missing = new Set(refs.filter(([folder, path]) => !modelInFolder(index, path, folder)).map(ref => ref.join('/')));
        if (missing.size) body.append(el('span', 'anomalous-combo-hint', t('recipeStatusMissing', { count: missing.size })));
    }
    body.append(assetCardFoot({
        label: t('comboUse'),
        title: t('comboUseHint'),
        onUse: () => place(null, app.graph),
        menu: () => [
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => void handComboToAi(owner, note) },
            { label: t('deleteNotebook'), danger: true, run: () => void deleteCombo(owner, note) },
        ],
    }));
    card.append(cover(data.cover, data.source_image, data.prompt?.slice(0, 160) || (data.lora_count ? 'LoRA' : t('comboEyebrow'))), body);
    bindMaterialDrag(card, owner, {
        payload: () => ({ type: 'combo', filename: note.filename, dragHint: t('comboDragHint'), dragTargetHint: t('comboDragCanvas') }),
        accepts: () => false,
        dropOnCanvas: async (event, dragData, graph, position) => {
            if (!position) throw new Error('materialTargetChanged');
            await place(position, graph);
        },
    });
    return card;
}

/** Deletes a combo from its card, once asked (its file goes to the Recycle Bin), and draws the list again. */
async function deleteCombo(owner, note) {
    if (!await anomalousConfirm(t('comboDeleteConfirm', { name: note.name }))) return;
    try {
        const response = await fetch('/anomalous/delete_notebook', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: note.filename }),
        });
        if (!response.ok || (await response.json()).status !== 'success') throw new Error('combo delete failed');
    } catch (error) {
        console.error('[AMB] Could not delete combo:', error);
    }
    if (owner.comboList?.isConnected && !owner.comboList.hidden) await renderComboList(owner, owner.comboList);
}

/** Asks for a name, saves an empty combo and opens it. */
export async function newCombo(owner, loraNode = 'core') {
    const wanted = String(await anomalousPrompt(t('comboNewName'), '', t('comboNew')) || '').trim();
    if (!wanted) return;
    const name = freeComboName(wanted, await listCombos());
    const note = {
        filename: `${name}.json`,
        name,
        data: { name, baseModel: '', mainModel: null, loras: [], loraNode, promptEn: '', promptZh: '' },
    };
    owner.currentNotebook = note;
    if (await owner.saveCurrentNotebook()) owner.openCombo(note);
}

/**
 * Fills `host` with the search box, New, what a combo is (only while there are none) and a card per
 * combo matching the search.
 */
export async function renderComboList(owner, host) {
    const bar = el('div', 'anomalous-combo-bar');
    const search = el('input', 'anomalous-combo-search');
    search.type = 'search';
    search.placeholder = t('comboSearch');
    search.value = owner.comboQuery || '';
    search.setAttribute('aria-label', search.placeholder);
    bar.append(el('h2', 'amb-combo-list-title', t('comboEyebrow')), search, modelNameSwitch('amb-combo-name-switch'),
        button('anomalous-combo-secondary', t('comboFromSelectionTitle'), () => void saveSelectionAsCombo(owner)),
        button('anomalous-btn-primary', t('comboNew'), () => void chooseNewCombo(owner, newKind => newCombo(owner, newKind))));
    const grid = el('div', 'anomalous-combo-grid');
    host.replaceChildren(bar, grid);
    grid.append(el('p', 'anomalous-combo-empty', t('loading')));

    let combos, index;
    try {
        let skipped;
        [{ combos, skipped }, index] = await Promise.all([readCombos(true), modelIndex().catch(() => null)]);
        if (!grid.isConnected) return;
        // Combo files that could not be read: said here, where the combos are, not over every picture's Keep menu.
        if (skipped) bar.after(el('p', 'anomalous-combo-skipped', t('comboSkipped', { count: skipped.count, file: skipped.first_file })));
    } catch (error) {
        console.error('[AMB] Could not list combos:', error);
        grid.replaceChildren(el('p', 'anomalous-combo-empty', t('comboLoadError')));
        return;
    }
    let selection = 0;
    async function load(card, note, use, dropped = false) {
        const id = ++selection;
        const active = () => id === selection && card.isConnected && !host.hidden && Boolean(host.getClientRects().length)
            && (!owner.modal || owner.modal.classList.contains('visible'));
        try {
            const full = await getCombo(note.filename);
            if (!active()) {
                if (dropped) throw new Error('materialTargetChanged');
                return;
            }
            if (!full) throw new Error('comboLoadError');
            await use(full);
        } catch (error) {
            if (dropped) throw error; // The drag handler records an undo step only on success.
            if (active()) await anomalousAlert(t(error.message === 'materialTargetChanged' ? error.message : 'comboLoadError'));
        }
    }
    const draw = () => {
        const query = String(owner.comboQuery || '').trim().toLowerCase();
        const shown = combos.filter(({ name, card }) => {
            if (!query) return true;
            const words = [name, card.model, card.prompt];
            for (const [folder, path] of card.model_refs || []) {
                const hit = modelInFolder(index, path, folder);
                words.push(path, hit?.name, hit?.civitai_name, hit?.version_name);
            }
            return words.join(' ').toLowerCase().includes(query);
        });
        grid.replaceChildren(...shown.map(note => comboCard(owner, note, load, index)));
        if (!shown.length) grid.append(el('p', 'anomalous-combo-empty', t(query ? 'comboNoMatches' : 'comboEmpty')));
    };
    search.oninput = () => {
        owner.comboQuery = search.value;
        draw();
    };
    draw();
}

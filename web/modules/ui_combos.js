/**
 * The Combos page (搭配): what the user keeps to put on a canvas in one go, picked nodes or a model with its LoRAs and prompt
 * (the files GET /anomalous/notebooks keeps), each a card with one picture (ui_combo_cover.js), its name, the user's note on
 * it and the model it is for. The foot puts it on the canvas (notebook_canvas.js, asset_card_foot.js), as dragging the card
 * there does. A press opens the combo in its editor (ui_notebook_editor.js). New names one and opens it. One that is a
 * character, a style or a scene goes to the Characters page (ui_cast.js) from its ⋯, and stands there instead.
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { assetCardFoot } from './asset_card_foot.js';
import { isCast } from './cast_cards.js';
import { PARTS } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { fileCombo, freeComboName, getCombo, listCombos, readCombos } from './image_keep.js';
import { bindMaterialDrag } from './material_drag.js';
import { modelIndex, modelInFolder } from './model_names.js';
import { placeCombo } from './notebook_canvas.js';
import { comboCover, picturesWith, pickComboCover } from './ui_combo_cover.js';
import { ingredientName } from './ui_combo_recipe.js';
import { chooseNewCombo } from './ui_combo_structure.js';
import { modelNameSwitch } from './ui_model_name_switch.js';
import { handComboToAi } from './ui_ai_handoff.js';
import { button, el } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const EXCERPT = 90; // of the words, on a card without a note

/** What a card says of the models: the main one, how many LoRAs, what is not wired or not here. */
function modelLines(data, index) {
    const refs = data.model_refs || [];
    const main = data.main_path;
    const facts = el('span', 'anomalous-combo-facts');
    if (main) facts.append(ingredientName(main, refs.find(([, path]) => path === main)?.[0], data.main_meta));
    const more = [data.lora_count && t('comboLoraCount', { count: data.lora_count }), !refs.length && data.kind === STRUCTURED && t('aiMapNodes', { count: data.node_count }),
        data.open_inputs && t('comboOpenInputsCount', { count: data.open_inputs })].filter(Boolean).join(' · ');
    if (more) facts.append(el('span', '', (main ? ' · ' : '') + more));
    const missing = index ? new Set(refs.filter(([folder, path]) => !modelInFolder(index, path, folder)).map(ref => ref.join('/'))).size : 0;
    return [facts.childElementCount && facts, missing && el('span', 'anomalous-combo-hint', t('recipeStatusMissing', { count: missing }))].filter(Boolean);
}

function comboCard(owner, note, { load, index, filed }) {
    const data = note.card;
    const card = el('article', 'anomalous-combo-card');
    card.tabIndex = 0;
    card.dataset.file = note.filename;
    const open = () => load(card, note, full => owner.openCombo(full));
    const place = (position, graph) => load(card, note, full => {
        if (app.graph !== graph) throw new Error('materialTargetChanged');
        placeCombo(owner, full.data, position);
    }, Boolean(position));
    card.onclick = open;
    card.onkeydown = (event) => {
        if (event.target === card && ['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            open();
        }
    };
    const cover = comboCover(data, { index, words: t('deckNoCover') });
    const body = el('div', 'anomalous-combo-body');
    const line = data.note || (data.prompt || '').replace(/\s+/g, ' ').slice(0, EXCERPT);
    body.append(el('strong', 'anomalous-combo-name', note.name), ...(line ? [el('span', 'anomalous-combo-line', line)] : []), ...modelLines(data, index));
    body.append(assetCardFoot({
        label: t('comboUse'),
        title: t('comboUseHint'),
        onUse: () => place(null, app.graph),
        menu: () => [
            { label: t('coverChange'), run: () => void load(card, note, full => pickComboCover(full, picturesWith(full.data), () => owner.refreshNotebooks())) },
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => void handComboToAi(note) },
            { heading: t('castFile') },
            ...PARTS.map(about => ({ label: t(`castKind_${about}`), run: () => void filed(note, about) })),
            { label: t('deleteNotebook'), danger: true, run: async () => { if (await deleteCombo(note)) void owner.refreshNotebooks(); } },
        ],
    }));
    card.append(cover, body);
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

/** Deletes a combo from its card, once asked (its file goes to the Recycle Bin); whether it is gone. */
export async function deleteCombo(note) {
    if (!await anomalousConfirm(t('comboDeleteConfirm', { name: note.name }))) return false;
    try {
        const response = await fetch('/anomalous/delete_notebook', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: note.filename }),
        });
        if (!response.ok || (await response.json()).status !== 'success') throw new Error('combo delete failed');
        return true;
    } catch (error) {
        console.error('[AMB] Could not delete combo:', error);
        return false;
    }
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

/** Fills `host` with the search box, New and a card per combo that fits. */
export async function renderComboList(owner, host) {
    const createNew = () => void chooseNewCombo(owner, newKind => newCombo(owner, newKind));
    const bar = el('div', 'anomalous-combo-bar');
    const search = el('input', 'anomalous-combo-search');
    search.type = 'search';
    search.placeholder = t('comboSearch');
    search.value = owner.comboQuery || '';
    search.setAttribute('aria-label', search.placeholder);
    bar.append(search, modelNameSwitch('amb-combo-name-switch'), button('anomalous-btn-primary', t('comboNew'), createNew));
    const grid = el('div', 'anomalous-combo-grid');
    host.replaceChildren(bar, grid);
    grid.append(el('p', 'anomalous-combo-empty', t('loading')));

    let combos, index;
    try {
        let skipped;
        [{ combos, skipped }, index] = await Promise.all([readCombos(true), modelIndex().catch(() => null)]);
        if (!grid.isConnected) return;
        combos = combos.filter(({ card }) => !isCast(card)); // those are on the Characters page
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
    const filed = async (note, about) => {
        try {
            await fileCombo(note.filename, { about });
        } catch (error) {
            console.error('[AMB] Could not file the combo:', error);
            await anomalousAlert(t('deckFileFailed'));
            return;
        }
        combos = combos.filter(other => other !== note);
        draw();
        showWorkbenchToast(t('castFiled', { name: note.name }), { label: t('keepOpen'), run: () => owner.showCast({ file: note.filename }) });
    };
    const draw = () => {
        const query = String(owner.comboQuery || '').trim().toLowerCase();
        const shown = combos.filter(({ name, card }) => {
            if (!query) return true;
            const words = [name, card.model, card.prompt, card.note];
            for (const [folder, path] of card.model_refs || []) {
                const hit = modelInFolder(index, path, folder);
                words.push(path, hit?.name, hit?.civitai_name, hit?.version_name);
            }
            return words.join(' ').toLowerCase().includes(query);
        });
        grid.replaceChildren(...shown.map(note => comboCard(owner, note, { load, index, filed })));
        if (shown.length) return;
        const none = el('div', 'anomalous-combo-empty');
        none.append(el('p', '', t(query ? 'comboNoMatches' : 'comboEmpty')));
        if (!query) none.append(button('anomalous-combo-secondary', t('comboNew'), createNew));
        grid.append(none);
    };
    search.oninput = () => {
        owner.comboQuery = search.value;
        draw();
    };
    draw();
}

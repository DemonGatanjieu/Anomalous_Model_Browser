/**
 * The Combos page (搭配): each saved combo (the files GET /anomalous/notebooks keeps) as a card of what it draws, a
 * character, a style, a scene or something else: one large picture (ui_combo_cover.js), its name, the user's note on it and
 * the model it is for. The user files a card with the label on its picture or its ⋯; chips above the cards show one kind. A
 * card of the first three is picked for the tray at the bottom, where several go into one picture (ui_combo_tray.js); any
 * other is put on the canvas (notebook_canvas.js) from its foot (asset_card_foot.js), as every card is from its ⋯ or dragged
 * there. A press opens the combo in its editor (ui_notebook_editor.js). New names one and opens it; 「从图里存卡」 makes one
 * of what the user picks out of a picture (ui_card_from_picture.js).
 */

import { app } from '../../../scripts/app.js';
import { translate as t } from './locales.js';
import { anomalousAlert, anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { assetCardFoot } from './asset_card_foot.js';
import { ABOUTS, PARTS } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { fileCombo, freeComboName, getCombo, listCombos, readCombos } from './image_keep.js';
import { bindMaterialDrag } from './material_drag.js';
import { modelIndex, modelInFolder } from './model_names.js';
import { placeCombo } from './notebook_canvas.js';
import { cardFromGallery } from './ui_card_from_picture.js';
import { comboCover, picturesWith, pickComboCover } from './ui_combo_cover.js';
import { ingredientName } from './ui_combo_recipe.js';
import { chooseNewCombo } from './ui_combo_structure.js';
import { comboTray, dropPick, isPicked, pickCard } from './ui_combo_tray.js';
import { modelNameSwitch } from './ui_model_name_switch.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { handComboToAi } from './ui_ai_handoff.js';
import { button, el } from './ui_dom.js';

const EXCERPT = 90; // of the words, on a card without a note

/** One never filed stands with what is no card of a character, a style or a scene. */
const shownUnder = card => (PARTS.includes(card.about) ? card.about : 'other');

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

function comboCard(owner, note, { load, index, picked, filed }) {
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
    const isPart = PARTS.includes(data.about);
    const kinds = () => [{ heading: t('deckThisIs') }, ...ABOUTS.map(about => ({ label: t(`comboKind_${about}`), checked: data.about === about, run: () => void filed(note, about) }))];

    const cover = comboCover(data, { index, words: t('deckNoCover') });
    const label = button(`anomalous-combo-kind${data.about ? '' : ' is-ask'}`, t(data.about ? `comboKind_${data.about}` : 'deckFile'), (event) => {
        event.stopPropagation();
        openPopupMenu(label, kinds());
    }, t('deckFileHint'));
    label.onkeydown = event => event.stopPropagation();

    const body = el('div', 'anomalous-combo-body');
    const line = data.note || (data.prompt || '').replace(/\s+/g, ' ').slice(0, EXCERPT);
    body.append(el('strong', 'anomalous-combo-name', note.name), ...(line ? [el('span', 'anomalous-combo-line', line)] : []), ...modelLines(data, index));
    const put = { label: t('comboUse'), title: t('comboUseHint'), run: () => place(null, app.graph) };
    body.append(assetCardFoot({
        label: isPart ? t('deckPick') : put.label,
        title: isPart ? t('deckPickHint') : put.title,
        onUse: () => (isPart ? picked(note) : put.run()),
        menu: () => [
            ...(isPart ? [put] : []),
            { label: t('coverChange'), run: () => void load(card, note, full => pickComboCover(full, picturesWith(full.data), () => owner.refreshNotebooks())) },
            { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => void handComboToAi(note) },
            ...kinds(),
            { label: t('deleteNotebook'), danger: true, run: () => void deleteCombo(owner, note) },
        ],
    }));
    card.append(cover, body, label);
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
        dropPick(note.filename);
    } catch (error) {
        console.error('[AMB] Could not delete combo:', error);
    }
    if (owner.comboList?.isConnected && !owner.comboList.hidden) await renderComboList(owner, owner.comboList);
}

/** Asks for a name, saves an empty combo, of the kind the page shows, and opens it. */
export async function newCombo(owner, loraNode = 'core') {
    const wanted = String(await anomalousPrompt(t('comboNewName'), '', t('comboNew')) || '').trim();
    if (!wanted) return;
    const name = freeComboName(wanted, await listCombos());
    const note = {
        filename: `${name}.json`,
        name,
        data: { name, baseModel: '', mainModel: null, loras: [], loraNode, promptEn: '', promptZh: '', ...(ABOUTS.includes(owner.comboKind) && { about: owner.comboKind }) },
    };
    owner.currentNotebook = note;
    if (await owner.saveCurrentNotebook()) owner.openCombo(note);
}

/** Fills `host` with the search box, New, the kinds, a card per combo that fits, and the tray. */
export async function renderComboList(owner, host) {
    const fromPicture = () => void cardFromGallery(owner, PARTS.includes(owner.comboKind) ? owner.comboKind : PARTS[0]);
    const createNew = () => void chooseNewCombo(owner, newKind => newCombo(owner, newKind));
    const bar = el('div', 'anomalous-combo-bar');
    const search = el('input', 'anomalous-combo-search');
    search.type = 'search';
    search.placeholder = t('comboSearch');
    search.value = owner.comboQuery || '';
    search.setAttribute('aria-label', search.placeholder);
    bar.append(search, modelNameSwitch('amb-combo-name-switch'), button('anomalous-combo-secondary', t('deckFromPicture'), fromPicture, t('deckFromPictureHint')),
        button('anomalous-btn-primary', t('comboNew'), createNew));
    const kinds = el('div', 'anomalous-combo-kinds');
    kinds.setAttribute('role', 'group');
    kinds.setAttribute('aria-label', t('comboKinds'));
    kinds.hidden = true;
    const grid = el('div', 'anomalous-combo-grid');
    host.replaceChildren(bar, kinds, grid);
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
    const tray = comboTray(owner, { index, onDrop: () => markPicked() });
    host.append(tray.element);
    /** Which cards are in the tray, said on the cards; the tray itself reads them again. */
    const markPicked = () => {
        for (const card of grid.querySelectorAll('.anomalous-combo-card')) {
            const on = isPicked(card.dataset.file);
            const use = card.querySelector('.anomalous-asset-use');
            card.classList.toggle('is-picked', on);
            if (!PARTS.includes(combos.find(note => note.filename === card.dataset.file)?.card.about)) continue;
            use.textContent = t(on ? 'deckPicked' : 'deckPick');
            use.setAttribute('aria-pressed', String(on));
        }
    };
    const picked = (note) => {
        pickCard(note.card.about, note.filename);
        markPicked();
        void tray.update();
    };
    const filed = async (note, about) => {
        try {
            await fileCombo(note.filename, { about });
        } catch (error) {
            console.error('[AMB] Could not file the combo:', error);
            await anomalousAlert(t('deckFileFailed'));
            return;
        }
        note.card.about = about;
        dropPick(note.filename);
        draw();
        void tray.update();
    };
    const chips = ['all', ...ABOUTS].map((kind) => {
        const chip = button('anomalous-combo-kind-chip', '', () => {
            owner.comboKind = kind;
            draw();
        });
        chip.dataset.kind = kind;
        chip.append(el('span', '', t(`comboKind_${kind}`)), el('span', 'anomalous-combo-kind-count'));
        return chip;
    });
    kinds.replaceChildren(...chips);
    kinds.hidden = !combos.length;
    if (!['all', ...ABOUTS].includes(owner.comboKind)) owner.comboKind = 'all';
    const none = (query) => {
        const kind = owner.comboKind;
        const box = el('div', 'anomalous-combo-empty');
        box.append(el('p', '', t(query ? 'comboNoMatches' : !combos.length ? 'comboEmpty' : PARTS.includes(kind) ? `deckNone_${kind}` : 'comboNoMatches')));
        if (!query && kind !== 'other') box.append(button('anomalous-combo-secondary', t('deckFromPicture'), fromPicture), button('anomalous-combo-secondary', t('comboNew'), createNew));
        return box;
    };
    const draw = () => {
        const query = String(owner.comboQuery || '').trim().toLowerCase();
        for (const chip of chips) {
            const { kind } = chip.dataset;
            chip.setAttribute('aria-pressed', String(kind === owner.comboKind));
            chip.lastChild.textContent = String(kind === 'all' ? combos.length : combos.filter(({ card }) => shownUnder(card) === kind).length);
        }
        const shown = combos.filter(({ name, card }) => {
            if (owner.comboKind !== 'all' && shownUnder(card) !== owner.comboKind) return false;
            if (!query) return true;
            const words = [name, card.model, card.prompt, card.note];
            for (const [folder, path] of card.model_refs || []) {
                const hit = modelInFolder(index, path, folder);
                words.push(path, hit?.name, hit?.civitai_name, hit?.version_name);
            }
            return words.join(' ').toLowerCase().includes(query);
        });
        grid.replaceChildren(...shown.map(note => comboCard(owner, note, { load, index, picked, filed })));
        if (!shown.length) grid.append(none(query));
        markPicked();
    };
    search.oninput = () => {
        owner.comboQuery = search.value;
        draw();
    };
    draw();
    void tray.update();
}

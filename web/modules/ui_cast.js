/**
 * The Characters page (设定集, the second tab of Workflows): characters, styles and scenes as cards, a picture with a name, who it is
 * in a line or two, the base model it is for and what it has. A press opens one (ui_cast_sheet.js), to look at and to add to; the last
 * tile makes a new one from a picture and a name (ui_cast_make.js). They are combos the user made a card of (`about` in their
 * file), so what a combo does stays behind ⋯: on the canvas, its editor, a copy as a file, back among the combos, deleted.
 */

import { familyOfRefs, isCast } from './cast_cards.js';
import { PARTS } from './combo_cards.js';
import { fileCombo, getCombo, readCombos } from './image_keep.js';
import { translate as t } from './locales.js';
import { entryFamily } from './model_bases.js';
import { modelIndex, modelInFolder } from './model_names.js';
import { handComboToAi } from './ui_ai_handoff.js';
import { icon } from './ui_ai_icons.js';
import { makeCard } from './ui_cast_make.js';
import { placeCards, renderCastSheet } from './ui_cast_sheet.js';
import { comboCover, picturesWith, pickComboCover } from './ui_combo_cover.js';
import { deleteCombo } from './ui_combos.js';
import { anomalousAlert } from './ui_dialog.js';
import { button, el, namedButton } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';
import { backToModel, finishComboSave, openWorkspace } from './ui_notebooks.js';
import { openPopupMenu } from './ui_popup_menu.js';

const kindNow = owner => (PARTS.includes(owner.castKind) ? owner.castKind : PARTS[0]);

/** The rows of a card's ⋯ that file it: as one of the page's three, or back among the combos. */
function filing(filename, about, done) {
    const file = async (value) => {
        try {
            await fileCombo(filename, { about: value });
        } catch (error) {
            console.error('[AMB] Could not file the card:', error);
            return void anomalousAlert(t('deckFileFailed'));
        }
        done(value);
    };
    return [{ heading: t('deckThisIs') }, ...PARTS.map(part => ({ label: t(`castKind_${part}`), checked: about === part, run: () => void file(part) })),
        { label: t('castBackToCombos'), title: t('castBackToCombosHint'), run: () => void file('other') }];
}

/** A card of the page as its whole file, for what a press does with it; said when it cannot be read. */
async function whole(filename) {
    const note = await getCombo(filename).catch(() => null);
    if (!note) await anomalousAlert(t('comboLoadError'));
    return note;
}

function castCard(owner, { filename, name, card }, index, again) {
    const node = el('article', 'amb-cast-card');
    node.dataset.file = filename;
    const open = namedButton('amb-cast-card-open', '', () => void owner.showCast({ file: filename }), name);
    open.append(comboCover(card, { index, words: name }));
    const base = card.ecosystem || (index ? familyOfRefs(card.model_refs || [], (folder, path) => entryFamily(modelInFolder(index, path, folder))) : '');
    if (base) open.append(el('span', 'amb-cast-card-base', base));
    const has = [...['outfits', 'poses', 'styles'].map(kind => [`castCount_${kind}`, card[kind]]), ['castCount_loras', card.lora_count]].filter(([, count]) => count).map(([key, count]) => t(key, { count })).join(' · ');
    const copy = el('div', 'amb-cast-card-copy');
    copy.append(el('strong', '', name), ...(card.note ? [el('span', '', card.note)] : []), ...(has ? [el('small', '', has)] : []));
    const more = namedButton('amb-cast-card-more', '⋯', () => openPopupMenu(more, [
        { label: t('coverChange'), run: async () => { const note = await whole(filename); if (note) pickComboCover(note, picturesWith(note.data), again); } },
        { label: t('comboUse'), title: t('comboUseHint'), run: async () => { const note = await whole(filename); if (note) await placeCards(owner, { cards: [{ about: note.data.about, name, data: note.data }], extra: [] }, base); } },
        { label: `✦ ${t('aiHand')}`, title: t('aiHandHint'), run: () => void handComboToAi({ filename, name }) },
        ...filing(filename, card.about, again),
        { label: t('deleteNotebook'), danger: true, run: async () => { if (await deleteCombo({ filename, name })) again(); } },
    ]), t('notebookMore'));
    more.setAttribute('aria-haspopup', 'menu');
    node.append(open, copy, more);
    return node;
}

/** Fills `host` with the cards of the kind the page shows. */
async function renderList(owner, host, scope) {
    const again = () => { if (!scope.signal.aborted) void renderList(owner, host, scope); };
    let combos, index;
    try {
        [{ combos }, index] = await Promise.all([readCombos(true), modelIndex(scope.signal).catch(() => null)]);
    } catch (error) {
        if (scope.signal.aborted) return;
        console.error('[AMB] Could not read the cards:', error);
        return void host.replaceChildren(el('p', 'anomalous-combo-empty', t('comboLoadError')));
    }
    if (scope.signal.aborted) return;
    const cards = combos.filter(({ card }) => isCast(card));
    const of = kind => cards.filter(({ card }) => card.about === kind);
    const create = () => makeCard({ about: kindNow(owner), made: ({ filename }) => void owner.showCast({ file: filename }) });

    const kinds = el('div', 'anomalous-combo-kinds');
    kinds.setAttribute('role', 'group');
    kinds.setAttribute('aria-label', t('shellCast'));
    kinds.append(...PARTS.map((kind) => {
        const chip = button('anomalous-combo-kind-chip', '', () => {
            owner.castKind = kind;
            draw();
        });
        chip.dataset.kind = kind;
        chip.append(el('span', '', t(`castKind_${kind}`)), el('span', 'anomalous-combo-kind-count', String(of(kind).length)));
        return chip;
    }));
    const search = el('input', 'anomalous-combo-search');
    search.type = 'search';
    search.placeholder = t('castSearch');
    search.setAttribute('aria-label', search.placeholder);
    search.oninput = () => draw();
    const bar = el('div', 'anomalous-combo-bar');
    bar.append(kinds, search);
    const grid = el('div', 'amb-cast-grid');
    host.replaceChildren(bar, grid);

    const draw = () => {
        const kind = kindNow(owner), all = of(kind);
        for (const chip of kinds.children) chip.setAttribute('aria-pressed', String(chip.dataset.kind === kind));
        search.hidden = !cards.length;
        const query = search.value.trim().toLowerCase();
        const shown = all.filter(({ name, card }) => `${name} ${card.note || ''} ${card.prompt || ''}`.toLowerCase().includes(query));
        if (!all.length) {
            const none = el('div', 'amb-cast-none');
            const start = button('anomalous-draw-go', t(`castNew_${kind}`), create);
            none.append(el('strong', '', t(`castNone_${kind}`)), el('p', '', t(`castNoneHint_${kind}`)), start);
            if (combos.length > cards.length) none.append(el('p', 'amb-cast-none-more', t('castNoneCombos')));
            return void grid.replaceChildren(none);
        }
        const plus = button('amb-cast-card is-plus', '', create);
        plus.append(icon('plus', 26), el('span', '', t(`castNew_${kind}`)));
        grid.replaceChildren(...shown.map(note => castCard(owner, note, index, again)), ...(query ? [] : [plus]));
        if (query && !shown.length) grid.append(el('p', 'anomalous-combo-empty', t('comboNoMatches')));
    };
    draw();
}

/** Saves card `note` as a file of the user's, everything in it but the pictures it only names. */
function exportCard({ name, data }) {
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify({ name, ...data }, null, 2)], { type: 'application/json' }));
    link.download = `${name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 60) || 'card'}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
}

/**
 * Fills the page's bar over the opened card `note`: back, its two tabs, the two ways out of it (the canvas and an AI), and ⋯ with the rest.
 * `from`: { modelName, go() }, the model it was opened from, where back goes then.
 */
function sheetHead(owner, note, sheet, from) {
    const head = el('div', 'amb-cast-head');
    const back = button('anomalous-wfd-back anomalous-nb-back', from ? t('modelComboBack', { name: from.modelName }) : t('castBack'), async () => {
        back.disabled = true;
        const kept = await finishComboSave(owner, note);
        back.disabled = false;
        if (kept && back.getClientRects().length) void (from ? from.go() : owner.showCast());
    });
    const more = namedButton('anomalous-wf-icon-btn', '⋯', () => openPopupMenu(more, [
        { label: t('coverChange'), run: () => sheet.pickCover() },
        { label: t('castExport'), title: t('castExportHint'), run: () => exportCard(note) },
        ...filing(note.filename, note.data.about, (about) => {
            note.data.about = about;
            if (PARTS.includes(about)) owner.castKind = about;
            void owner.showCast(PARTS.includes(about) ? { file: note.filename } : {});
        }),
        { label: t('deleteNotebook'), danger: true, run: async () => {
            await finishComboSave(owner, note);
            if (await deleteCombo(note)) void owner.showCast();
        } },
    ]), t('notebookMore'));
    more.setAttribute('aria-haspopup', 'menu');
    const ends = el('div', 'amb-cast-head-ends');
    ends.append(button('amb-cast-tool is-large', t('comboUse'), () => void sheet.place(), t('deckPlaceHint')),
        button('amb-cast-tool is-large is-main', `✦ ${t('aiHand')}`, () => void sheet.toAi(), t('castWithAiHint')), more);
    head.append(back, sheet.tabs, ends);
    return head;
}

/** Shows the page, or with `file` that card opened, back going to the model `modelName` it came from with `returnToModel` (called with the browser as `this`). */
export async function showCast({ file = '', returnToModel, modelName = '' } = {}) {
    const outer = this.workspaceReturnState;
    openWorkspace(this, 'cast');
    this.currentNotebook = null;
    this.comboScope?.dispose();
    const scope = this.comboScope = createViewScope();
    const [note, index] = file ? await Promise.all([whole(file), modelIndex(scope.signal).catch(() => null)]) : [];
    if (scope.signal.aborted) return;
    this.castPage.hidden = Boolean(note);
    this.castSheet.hidden = !note;
    if (!note) return renderList(this, this.castPage, scope);
    this.currentNotebook = note;
    this.castKind = note.data.about;
    const view = el('div', 'amb-cast-view');
    const from = returnToModel && { modelName, go: () => backToModel(this, note, { outer, returnToModel }) };
    this.castSheet.replaceChildren(view);
    this.castSheet.prepend(sheetHead(this, note, renderCastSheet(this, view, note, { index, scope }), from));
}

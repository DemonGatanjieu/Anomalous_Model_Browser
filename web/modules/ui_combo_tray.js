/**
 * Cards put together at the bottom of the Combos page (ui_combos.js): one character, one style, one scene as picked on their
 * cards, a few words more, and 「画一张」 draws them (draw_here.js) or 「放到画布」 puts them down as one wired group. What
 * they are together is combo_cards.js's. It says what draws, the cards' own main model by itself, and what may not go well: a LoRA of
 * another base, words tried on another, a model that is not here. What is picked and drawn lasts as long as the page.
 */

import { openActionMenu } from './action_menu.js';
import { PARTS, aboutOf, clashes, modelAt, partsOf, putTogether, wordsOf } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { draw, drawRun, drawing, readWays, stopDrawing, watchDrawing, wayNow, wayOn } from './draw_here.js';
import { getCombo } from './image_keep.js';
import { translate as t } from './locales.js';
import { baseFamily } from './model_bases.js';
import { indexedModel, modelInFolder, nameForValue } from './model_names.js';
import { placeCombo } from './notebook_canvas.js';
import { picturePreview } from './ai_task_view.js';
import { icon } from './ui_ai_icons.js';
import { openPictures } from './ui_ai_images.js';
import { paintComboCover } from './ui_combo_cover.js';
import { modelPath, samePath } from './ui_combo_recipe.js';
import { button, el } from './ui_dom.js';
import { paintWay, runLine, wayMenu } from './ui_draw_parts.js';
import { readRecipes } from './ui_workflow_pick.js';

const MADE_KEPT = 12;

const picks = new Map(); // what a card is of → its file, at most one of a kind
let extra = ''; // the user's own words beside the cards'
let chosen = null; // { main, way }: what the user wants drawn with, while the cards' main model is `main`
let mine = null; // the run started here
const made = []; // its pictures, the newest first

export const isPicked = filename => [...picks.values()].includes(filename);
export const dropPick = (filename) => { for (const [about, file] of picks) if (file === filename) picks.delete(about); };

/** Picks the card in `filename` as the one of `about`, or lets go of it. */
export function pickCard(about, filename) {
    if (picks.get(about) === filename) picks.delete(about);
    else picks.set(about, filename);
}

const familyOf = entry => baseFamily({ metadata: { baseModel: entry?.base, base_guess: entry?.base_guess } });

/** The tray for the page; `index`: modelIndex's; `onDrop()` hears that a card was let go of here. { element, update() }. */
export function comboTray(owner, { index, onDrop }) {
    const root = el('section', 'amb-combo-tray');
    root.setAttribute('aria-label', t('deckTray'));
    root.hidden = true;
    let cards = []; // { filename, name, about, data }
    let ways = null;
    let recipes = new Map();
    let asked = 0;

    const chips = el('div', 'amb-combo-tray-cards');
    const field = el('input', 'amb-combo-tray-words');
    field.type = 'text';
    field.value = extra;
    field.placeholder = t('deckExtra');
    field.setAttribute('aria-label', field.placeholder);
    field.oninput = () => { extra = field.value; };
    field.onkeydown = (event) => {
        if (event.key !== 'Escape') event.stopPropagation(); // the page's number keys
        if (event.key === 'Enter' && !event.isComposing && !go.disabled && !drawing()) go.click();
    };
    const way = button('anomalous-draw-way', '', () => openActionMenu(way, wayMenu(ways, wayHere(), way, (picked) => {
        chosen = { main: mainPath(), way: picked };
        paint();
    })));
    const place = button('anomalous-draw-hand', t('comboUse'), putDown, t('deckPlaceHint'));
    const go = button('anomalous-draw-go', '', () => (drawing() ? stopDrawing() : void drawThem()));
    const doing = el('div', 'anomalous-draw-doing');
    doing.append(place, go);
    const bar = el('div', 'amb-combo-tray-bar');
    bar.append(way, field, doing);
    const notes = el('div', 'amb-combo-tray-notes');
    const say = el('div', 'anomalous-draw-say');
    say.setAttribute('role', 'status');
    const newest = button('amb-combo-tray-picture', '', () => openPictures(owner, made, made[0]), t('drawSee'));
    newest.setAttribute('aria-label', t('drawSee'));
    root.append(newest, chips, bar, notes, say);

    const together = () => putTogether(cards, extra);
    const mainPath = () => { const { mainModel } = together(); return mainModel ? modelPath(mainModel) : ''; };

    /** What draws them: the user's choice, else their own main model, else what Home draws with; null: nothing here can. */
    function wayHere() {
        if (!ways) return null;
        const main = mainPath();
        if (chosen && samePath(chosen.main, main)) return wayNow(ways, chosen.way);
        return main ? wayOn(ways, main, recipes) : wayNow(ways);
    }

    /** AMB's entry of the main model `now` draws with, when it is known. */
    function drawnOn(now) {
        if (now?.kind === 'model') return { ...now.model.model, base: now.model.base || now.model.model?.base };
        return now?.kind === 'recipe' ? indexedModel(index, recipes.get(now.file)?.data?.params?.baseModel) : null;
    }

    function putDown() {
        const [only] = cards;
        const parts = partsOf(only.data);
        // One card alone goes down as it was kept, whatever nodes it has.
        if (cards.length === 1 && !extra.trim() && (only.data.kind === STRUCTURED || parts.main || !parts.loras.length)) return placeCombo(owner, only.data);
        const data = together();
        const now = wayHere();
        if (!data.mainModel && now?.kind === 'model') data.mainModel = modelAt(now.model.model?.type || 'checkpoints', now.value);
        return placeCombo(owner, data);
    }

    async function drawThem() {
        const words = wordsOf(cards, extra);
        const now = wayHere();
        if (!now) return;
        if (!words.length) return void field.focus();
        const data = together();
        const going = draw({ words, negative: data.promptNegative, loras: partsOf(data).loras, way: now });
        mine = drawRun();
        await going;
    }

    function paintCards() {
        chips.replaceChildren(...cards.map((card) => {
            const chip = el('div', 'amb-combo-tray-card');
            const cover = paintComboCover(el('div', 'amb-combo-tray-cover'), card.data, { index });
            const copy = el('div', 'amb-combo-tray-copy');
            copy.append(el('span', 'amb-combo-tray-kind', t(`comboKind_${card.about}`)), el('strong', '', card.name));
            const out = button('amb-combo-tray-out', '', () => {
                dropPick(card.filename);
                onDrop();
                void update();
            }, t('deckDrop'));
            out.append(icon('close', 12));
            out.setAttribute('aria-label', t('deckDrop'));
            chip.append(cover, copy, out);
            return chip;
        }));
    }

    function paint() {
        const now = wayHere();
        way.hidden = !ways || !(ways.models.length || ways.workflows.length || ways.canvas);
        if (now) paintWay(way, now);
        else way.replaceChildren(icon('box', 18), el('span', 'anomalous-draw-with', t('deckPickWay')));
        const main = mainPath();
        const family = familyOf(drawnOn(now));
        const told = clashes(cards, family, { find: (folder, path) => modelInFolder(index, path, folder), familyOf });
        const lines = index ? told.map(({ kind, ...said }) => t(`deckClash_${kind}`, { ...said, main: family })) : [];
        if (ways && !now) lines.push(main ? t('deckNoWay', { model: nameForValue(index, main) || main.split('/').pop() }) : t(ways.any ? 'drawNoFit' : 'drawNoModels'));
        notes.replaceChildren(...lines.map(line => el('p', '', line)));
        paintRun();
    }

    /** The run started here, told as it goes; a run of Home's shows only as one that can be stopped. */
    function paintRun() {
        const run = mine && drawRun() === mine ? mine : null;
        if (run?.state === 'done' && !run.told) {
            run.told = true;
            made.unshift(...run.pictures);
            made.length = Math.min(made.length, MADE_KEPT);
        }
        say.replaceChildren(...runLine(run), ...(run?.sent ? [el('span', 'anomalous-draw-sent', t('drawSent', { words: run.sent }))] : []));
        say.hidden = !say.childElementCount;
        say.classList.toggle('is-bad', run?.state === 'failed');
        say.setAttribute('aria-live', drawing() ? 'off' : 'polite');
        go.replaceChildren(icon(drawing() ? 'stop' : 'pencil', 16), el('span', '', t(drawing() ? 'drawStop' : made.length ? 'drawAgain' : 'deckDraw')));
        go.classList.toggle('is-stop', drawing());
        go.disabled = !drawing() && !wayHere();
        newest.hidden = !made.length;
        if (!made.length || newest.shows === made[0]) return;
        newest.shows = made[0];
        const img = el('img');
        img.alt = '';
        img.src = picturePreview(made[0]);
        newest.replaceChildren(img, ...(made.length > 1 ? [el('span', 'amb-combo-tray-count', String(made.length))] : []));
    }

    /** Reads the picked cards again: one may have been changed in its editor, filed elsewhere or deleted. */
    async function update() {
        const turn = ++asked;
        const found = await Promise.all(PARTS.filter(about => picks.has(about)).map(async (about) => {
            const note = await getCombo(picks.get(about)).catch(() => null);
            return note && aboutOf(note.data) === about ? { ...note, about } : null;
        }));
        if (turn !== asked) return;
        cards = found.filter(Boolean);
        root.hidden = !cards.length;
        if (!cards.length) return;
        paintCards();
        paint();
        if (ways) return;
        const read = await Promise.all([readWays(), readRecipes().catch(() => new Map())]);
        [ways, recipes] = read;
        paint();
    }

    watchDrawing(root, () => (root.hidden ? undefined : paintRun()));
    return { element: root, update };
}

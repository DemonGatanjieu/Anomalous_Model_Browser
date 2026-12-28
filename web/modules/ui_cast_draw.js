/**
 * The bar at the foot of an opened card (ui_cast_sheet.js): what is chosen, a few words more, and one button that draws it
 * (draw_here.js). Under it, quietly, what it is drawn with (the cards' own main model by itself) and what may not go well: a LoRA of
 * another base, words tried on another, a model that is not here. What is chosen can go on the canvas instead, as one wired group.
 */

import { openActionMenu } from './action_menu.js';
import { clashes, modelAt, partsOf, putTogether, wordsOf } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { draw, drawRun, drawing, readWays, stopDrawing, watchDrawing, wayNow, wayOn } from './draw_here.js';
import { translate as t } from './locales.js';
import { baseFamily } from './model_bases.js';
import { indexedModel, modelInFolder, nameForValue } from './model_names.js';
import { placeCombo } from './notebook_canvas.js';
import { icon } from './ui_ai_icons.js';
import { modelPath, samePath } from './ui_combo_recipe.js';
import { button, el } from './ui_dom.js';
import { paintWay, runLine, wayMenu } from './ui_draw_parts.js';
import { readRecipes } from './ui_workflow_pick.js';

const NAME_FITS = 10; // characters of a name the button still says

const typed = new Map(); // a card's file → the user's own words beside it, as long as the page
const chosen = new Map(); // a card's file → { main, way }: what to draw with, while the main model of what is chosen is `main`
let mine = null; // the last run started here: { file, run }

const familyOf = entry => baseFamily({ metadata: { baseModel: entry?.base, base_guess: entry?.base_guess } });

/**
 * The bar for the card in `file`; `called()`: the name its button says, '' for none. `now()`: what is chosen, { cards: [{ name, about, data }], extra: words that go in
 * after the character's, names }; `index`: modelIndex's; `drawn(pictures)` hears the new ones. { element, paint(), place() }.
 */
export function castDraw(owner, { index, file, called, now, drawn }) {
    let ways = null;
    let recipes = new Map();
    const root = el('section', 'amb-cast-draw');
    const what = el('div', 'amb-cast-draw-what');
    const field = el('input', 'amb-cast-draw-words');
    field.type = 'text';
    field.value = typed.get(file) || '';
    field.placeholder = t('castExtra');
    field.setAttribute('aria-label', field.placeholder);
    field.oninput = () => typed.set(file, field.value);
    field.onkeydown = (event) => {
        if (event.key !== 'Escape') event.stopPropagation(); // the page's number keys
        if (event.key === 'Enter' && !event.isComposing && !go.disabled && !drawing()) go.click();
    };
    const go = button('anomalous-draw-go', '', () => (drawing() ? stopDrawing() : void drawIt()));
    const line = el('div', 'amb-cast-draw-line');
    line.append(what, field, go);
    const way = button('anomalous-draw-way', '', () => openActionMenu(way, wayMenu(ways, wayHere(), way, (picked) => {
        chosen.set(file, { main: mainPath(), way: picked });
        paint();
    })));
    const notes = el('div', 'amb-cast-draw-notes');
    const say = el('div', 'anomalous-draw-say');
    say.setAttribute('role', 'status');
    const under = el('div', 'amb-cast-draw-under');
    under.append(way, notes, say);
    root.append(line, under);

    const extra = () => [...now().extra, field.value.trim()].filter(Boolean);
    const together = () => putTogether(now().cards, extra());
    const mainPath = () => { const { mainModel } = together(); return mainModel ? modelPath(mainModel) : ''; };

    /** What draws it: the user's choice, else its own main model, else what Home draws with; null: nothing here can. */
    function wayHere() {
        if (!ways) return null;
        const main = mainPath(), said = chosen.get(file);
        if (said && samePath(said.main, main)) return wayNow(ways, said.way);
        return main ? wayOn(ways, main, recipes) : wayNow(ways);
    }

    /** AMB's entry of the main model `way` draws with, when it is known. */
    function drawnOn(way) {
        if (way?.kind === 'model') return { ...way.model.model, base: way.model.base || way.model.model?.base };
        return way?.kind === 'recipe' ? indexedModel(index, recipes.get(way.file)?.data?.params?.baseModel) : null;
    }

    async function drawIt() {
        const { cards } = now();
        const words = wordsOf(cards, extra()), with_ = wayHere();
        if (!with_) return;
        if (!words.length) return void field.focus();
        const data = together();
        const going = draw({ words, negative: data.promptNegative, loras: partsOf(data).loras, way: with_ });
        mine = { file, run: drawRun() };
        await going;
    }

    /** Puts what is chosen on the canvas; the card alone goes down as it was kept, whatever nodes it has. */
    function place() {
        const { cards } = now(), [only] = cards;
        const parts = partsOf(only.data);
        const alone = cards.length === 1 && !extra().length && !only.data.traits;
        if (alone && (only.data.kind === STRUCTURED || parts.main || !parts.loras.length)) return placeCombo(owner, only.data);
        const data = together(), with_ = wayHere();
        if (!data.mainModel && with_?.kind === 'model') data.mainModel = modelAt(with_.model.model?.type || 'checkpoints', with_.value);
        return placeCombo(owner, data);
    }

    function paint() {
        const { cards, names } = now();
        what.textContent = names.join(' · ');
        what.hidden = !names.length;
        const with_ = wayHere();
        way.hidden = !ways || !(ways.models.length || ways.workflows.length || ways.canvas);
        if (with_) paintWay(way, with_);
        else way.replaceChildren(icon('box', 18), el('span', 'anomalous-draw-with', t('deckPickWay')));
        const main = mainPath(), family = familyOf(drawnOn(with_));
        const told = clashes(cards, family, { find: (folder, path) => modelInFolder(index, path, folder), familyOf });
        const lines = index ? told.map(({ kind, ...said }) => t(`deckClash_${kind}`, { ...said, main: family })) : [];
        if (ways && !with_) lines.push(main ? t('deckNoWay', { model: nameForValue(index, main) || main.split('/').pop() }) : t(ways.any ? 'drawNoFit' : 'drawNoModels'));
        notes.replaceChildren(...lines.map(text => el('p', '', text)));
        paintRun();
    }

    /** The run of this card, told as it goes; any other shows only as one that can be stopped. */
    function paintRun() {
        const run = mine?.file === file && drawRun() === mine.run ? mine.run : null;
        if (run?.state === 'done' && !run.told) {
            run.told = true;
            if (run.pictures.length) drawn(run.pictures);
        }
        say.replaceChildren(...runLine(run), ...(run?.sent ? [el('span', 'anomalous-draw-sent', t('drawSent', { words: run.sent }))] : []));
        say.hidden = !say.childElementCount;
        say.classList.toggle('is-bad', run?.state === 'failed');
        say.setAttribute('aria-live', drawing() ? 'off' : 'polite');
        const name = called();
        const label = drawing() ? t('drawStop') : name && name.length <= NAME_FITS ? t('castDraw', { name }) : t('deckDraw');
        go.replaceChildren(icon(drawing() ? 'stop' : 'pencil', 16), el('span', '', label));
        go.classList.toggle('is-stop', drawing());
        go.disabled = !drawing() && !wayHere();
    }

    paint();
    watchDrawing(root, paintRun);
    Promise.all([readWays(), readRecipes().catch(() => new Map())]).then((read) => {
        [ways, recipes] = read;
        if (root.isConnected) paint();
    }, error => console.error('[AMB] Could not read what can draw:', error));
    return { element: root, paint, place };
}

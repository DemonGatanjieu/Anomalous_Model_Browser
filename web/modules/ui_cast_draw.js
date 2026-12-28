/**
 * The bar at the foot of an opened card (ui_cast_sheet.js): what is put together, a few words more, and one button that draws it
 * (draw_here.js), a pose with the skeleton, depth map or draft it is bound to. Beside it what it is drawn with (the cards' own main
 * model by itself) and whether all of it is of one base model: a LoRA of another, words tried on another, a model that is not
 * here are said and stop nothing. It can go on the canvas instead, as one wired group, or to the user's AI.
 */

import { openActionMenu } from './action_menu.js';
import { chosenFamily, familyOfRefs } from './cast_cards.js';
import { clashes, modelAt, modelRefs, partsOf, putTogether, wordsOf } from './combo_cards.js';
import { STRUCTURED } from './combo_slots.js';
import { draw, drawRun, drawing, readWays, stopDrawing, watchDrawing, wayFor, wayNow, wayOn } from './draw_here.js';
import { translate as t } from './locales.js';
import { entryFamily } from './model_bases.js';
import { indexedModel, modelInFolder, nameForValue } from './model_names.js';
import { placeCombo } from './notebook_canvas.js';
import { controlDraft } from './control_draft.js';
import { icon } from './ui_ai_icons.js';
import { castTag, writtenIn } from './ui_cast_tiles.js';
import { modelPath, samePath } from './ui_combo_recipe.js';
import { button, el } from './ui_dom.js';
import { lackButton, paintWay, runLine, wayMenu } from './ui_draw_parts.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { readRecipes } from './ui_workflow_pick.js';

const NAME_FITS = 10; // characters of a name the button still says

const typed = new Map(); // a card's file → the user's own words beside it, as long as the page
const chosen = new Map(); // a card's file → { main, way }: what to draw with, while the main model of what is chosen is `main`
let mine = null; // the last run started here: { file, run }

/**
 * The bar for card `note`; `now()`: what is chosen (cast_choice.js); `index`: modelIndex's; `drawn(pictures)` hears the new ones, `toAi()`
 * takes it to an AI. { element, paint(), place(), words(): the user's own, family(): the base model that draws }.
 */
export function castDraw(owner, note, { index, now, drawn, toAi }) {
    const { filename: file, data: card } = note;
    let ways = null;
    let recipes = new Map();
    const root = el('section', 'amb-cast-draw');
    const track = el('div', 'amb-cast-draw-track');
    const what = el('div', 'amb-cast-draw-what');
    what.setAttribute('role', 'group');
    what.setAttribute('aria-label', t('castPutTitle'));
    const field = writtenIn(el('input', 'amb-cast-draw-words'));
    field.type = 'text';
    field.value = typed.get(file) || '';
    field.placeholder = t('castExtra');
    field.setAttribute('aria-label', field.placeholder);
    field.oninput = () => typed.set(file, field.value);
    field.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing && !go.disabled && !drawing()) go.click(); });
    const go = button('anomalous-draw-go', '', () => (drawing() ? stopDrawing() : void drawIt()));
    const line = el('div', 'amb-cast-draw-line');
    line.append(what, field);
    const way = button('anomalous-draw-way', '', () => openActionMenu(way, wayMenu(ways, wayHere(), way, (picked) => {
        chosen.set(file, { main: mainPath(), way: picked });
        paint();
    })));
    const notes = el('div', 'amb-cast-draw-notes');
    const say = el('div', 'anomalous-draw-say');
    say.setAttribute('role', 'status');
    const does = el('div', 'amb-cast-draw-does');
    does.append(button('anomalous-draw-small', t('comboUse'), () => void place(), t('deckPlaceHint')), button('anomalous-draw-small is-ai', `✦ ${t('castWithAi')}`, toAi, t('castWithAiHint')), go);
    const under = el('div', 'amb-cast-draw-under');
    under.append(way, notes, does);
    root.append(track, line, say, under);

    const extra = () => [...now().extra, field.value.trim()].filter(Boolean);
    const together = () => putTogether(now().cards, extra());
    const mainPath = () => { const { mainModel } = together(); return mainModel ? modelPath(mainModel) : ''; };

    /** The base model what is chosen is for: the card's own, else the one its LoRAs or those beside it agree on. */
    function familyHere() {
        const of = data => familyOfRefs(modelRefs(data), (folder, path) => entryFamily(modelInFolder(index, path, folder)));
        return chosenFamily(card) || (index ? [card, ...now().cards.map(({ data }) => data)].map(of).find(Boolean) || '' : '');
    }

    /** What draws it: the user's choice, else its own main model, else one of the base model it is for, else what Home draws with; null: nothing here can. */
    function wayHere() {
        if (!ways) return null;
        const main = mainPath(), said = chosen.get(file);
        if (said && samePath(said.main, main)) return wayNow(ways, said.way);
        return main ? wayOn(ways, main, recipes) : wayFor(ways, familyHere(), way => entryFamily(drawnOn(way)));
    }

    /** AMB's entry of the main model `way` draws with, when it is known. */
    function drawnOn(way) {
        if (way?.kind === 'model') return { ...way.model.model, base: way.model.base || way.model.model?.base };
        return way?.kind === 'recipe' ? indexedModel(index, recipes.get(way.file)?.data?.params?.baseModel) : null;
    }

    async function drawIt() {
        const { cards, control } = now();
        const words = wordsOf(cards, extra()), with_ = wayHere();
        if (!with_ || go.disabled) return;
        if (!words.length) return void field.focus();
        const data = together();
        let draft = null;
        if (control) {
            go.disabled = true;
            try {
                draft = await controlDraft(control);
            } catch (error) {
                console.error('[AMB] Could not read the control library:', error);
                paintRun();
                return void showWorkbenchToast(t('castControlFailed'));
            }
            if (drawing() || !root.isConnected) return;
        }
        const going = draw({ words, negative: data.promptNegative, loras: partsOf(data).loras, draft, way: with_ });
        mine = { file, run: drawRun(), control };
        paintRun();
        await going;
    }

    /** Puts what is chosen on the canvas; the card alone goes down as it was kept, whatever nodes it has. */
    function place() {
        const { cards, control } = now(), [only] = cards;
        if (control) showWorkbenchToast(t('castPlaceNoControl'));
        const parts = partsOf(only.data);
        const alone = cards.length === 1 && !extra().length && !only.data.traits;
        if (alone && (only.data.kind === STRUCTURED || parts.main || !parts.loras.length)) return placeCombo(owner, only.data);
        const data = together(), with_ = wayHere();
        if (!data.mainModel && with_?.kind === 'model') data.mainModel = modelAt(with_.model.model?.type || 'checkpoints', with_.value);
        return placeCombo(owner, data);
    }

    function paint() {
        const { cards, chips } = now();
        what.replaceChildren(...chips.flatMap(({ name, control }, at) => [...(at ? [el('span', 'amb-cast-draw-plus', '+')] : []),
            castTag(control ? `${name} [${t(`castControl_${control.kind}`)}]` : name)]));
        const with_ = wayHere();
        way.hidden = !ways || !(ways.models.length || ways.workflows.length || ways.canvas);
        if (with_) paintWay(way, with_);
        else way.replaceChildren(icon('box', 18), el('span', 'anomalous-draw-with', t('deckPickWay')));
        const main = mainPath(), family = entryFamily(drawnOn(with_)), find = (folder, path) => modelInFolder(index, path, folder);
        const told = index ? clashes(cards, family, { find, familyOf: entryFamily }) : [];
        const lines = told.map(({ kind, ...said }) => t(`deckClash_${kind}`, { ...said, main: family }));
        const said = chosenFamily(card);
        if (said && family && said !== family) lines.push(t('castEcoOther', { family: said, main: family }));
        if (ways && !with_) lines.push(main ? t('deckNoWay', { model: nameForValue(index, main) || main.split('/').pop() }) : t(ways.any ? 'drawNoFit' : 'drawNoModels'));
        // One base model for all: said only where every LoRA is known to be of the one that draws.
        const loras = cards.flatMap(({ data }) => modelRefs(data)).filter(([folder]) => folder === 'loras');
        const one = !lines.length && family && loras.length && loras.every(ref => entryFamily(find(...ref)) === family);
        notes.replaceChildren(...lines.map(text => castTag(`⚠ ${text}`, 'warn')), ...(one ? [castTag(`✓ ${t('castEcoSame', { family })}`, 'ok')] : []));
        paintRun();
    }

    /** The run of this card, told as it goes; any other shows only as one that can be stopped. */
    function paintRun() {
        const run = mine?.file === file && drawRun() === mine.run ? mine.run : null;
        if (run?.state === 'done' && !run.told) {
            run.told = true;
            if (run.pictures.length) drawn(run.pictures);
        }
        const told = runLine(run), share = told.filter(node => node.classList.contains('anomalous-draw-track'));
        track.replaceChildren(...share);
        say.replaceChildren(...told.filter(node => !share.includes(node)), ...(run?.state === 'failed' && run.lack && mine.control ? [lackButton(owner, mine.control.kind, run.lack)] : []),
            ...(run?.sent ? [el('span', 'anomalous-draw-sent', t('drawSent', { words: run.sent }))] : []));
        say.hidden = !say.childElementCount;
        say.classList.toggle('is-bad', run?.state === 'failed');
        say.setAttribute('aria-live', drawing() ? 'off' : 'polite');
        const name = card.about === 'character' && note.name.length <= NAME_FITS ? note.name : '';
        go.replaceChildren(icon(drawing() ? 'stop' : 'play', 15), el('span', '', drawing() ? t('drawStop') : name ? t('castDraw', { name }) : t('castDrawOne')));
        go.classList.toggle('is-stop', drawing());
        go.disabled = !drawing() && !wayHere();
    }

    paint();
    watchDrawing(root, paintRun);
    Promise.all([readWays(), readRecipes().catch(() => new Map())]).then((read) => {
        [ways, recipes] = read;
        if (root.isConnected) paint();
    }, error => console.error('[AMB] Could not read what can draw:', error));
    return { element: root, paint, place, words: () => field.value.trim(), family: () => entryFamily(drawnOn(wayHere())) };
}

/**
 * The canvas and the saved workflow it came from (canvas_source.js): once a value, a model or a node is changed,
 * a bar under the canvas (ui_save_back_bar.js) says what, and saves it back, as a preset more, or, where a preset
 * cannot hold it, as a workflow of its own; or puts the canvas back. Unchanged, or changed back, there is no bar;
 * nothing is written until a button is pressed. A canvas ComfyUI has saved in a file of its own is left alone: its
 * changes are saved there. Loaded with the first canvas that comes from a card (watchCanvasSource).
 */

import { app } from '../../../scripts/app.js';
import { api } from '../../../scripts/api.js';
import { recordCanvasStep } from './canvas_history.js';
import { canvasSource, onCardSaved, openedAs, setOpenedAs } from './canvas_source.js';
import { readDetached } from './detached_graph.js';
import { translate as t } from './locales.js';
import { modelIndex } from './model_names.js';
import { filesBetween } from './preset_changes.js';
import { putEdits } from './page_edits.js';
import { paramLabel } from './reading_view.js';
import { workflowWithValues } from './recipe_actions.js';
import { readFlow } from './recipe_flow.js';
import { captureRecipeDraft } from './recipe_parser.js';
import { putInPlace, readWhole, sameModelElsewhere, valuesMark, wholeChanges } from './save_back_changes.js';
import { canvasHolds, hasPictures, keepingValues, presetsLeftOn, readCard, readPresets, renamePreset, savePreset, saveToCard, saveToPreset, swapInPresets } from './save_back.js';
import { canvasDock } from './ui_canvas_dock.js';
import { anomalousConfirm, anomalousPrompt } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { listedSets } from './ui_recipe_sets.js';
import { changesInWords, drawSaveBackBar, keepQuestion, savingWays } from './ui_save_back_bar.js';
import { layAsStep } from './ui_snapshot_bar.js';

const FOLDED_KEY = 'anomalous_saveback_folded';
const SETTLED_MS = 200; // ComfyUI reports a canvas while it is still laying it

let browser = () => null;
let base = null; // what the canvas came from: { key, card, preset: { filename, name } | null, data, workflow, made, whole, flow } (made: whether it has pictures); { key } alone when it is gone
let found = null; // wholeChanges from it to the canvas now
let live = null; // the canvas's values as `found` read them
let index = null; // the model files here (model_names.js), once read
let asked = 0;
let timer = null;
let open = false;
let busy = false;
let folded = false;
let bar = null;
let drawn = '';

const canvasGraph = () => app.rootGraph || app.graph;
/** The card's name and its preset's; a preset named after the card (nextSetName) says both. */
const cardName = () => (base.preset?.name?.startsWith(base.data.name) ? base.preset.name : [base.data.name, base.preset?.name].filter(Boolean).join(' · '));

/** What the canvas came from, read whole: the card, with its preset's values on it when it was opened with one. */
async function readBase({ card, preset }) {
    const data = await readCard(card);
    const set = preset ? (await readPresets(card)).find(item => item.filename === preset) : null;
    let workflow = data.workflow;
    if (set) {
        try {
            workflow = workflowWithValues(workflow, set.data.workflow);
        } catch (error) { // its nodes are not the card's any more: opening it filled nothing in either
            console.warn('[AMB] Save back: the preset does not fit its workflow.', error);
            return { card, preset: null, data, workflow, made: false };
        }
    }
    return { card, preset: set ? { filename: preset, name: set.name } : null, data, workflow, made: await hasPictures(set ? set.data : data) };
}

/** Compares the canvas with what it came from and draws the bar. */
async function look() {
    const source = canvasSource();
    const own = app.extensionManager?.workflow?.activeWorkflow?.isPersisted;
    const key = source.card && !own ? `${source.card}#${source.preset}` : '';
    const turn = ++asked;
    if (key && base?.key !== key) {
        let read = { key };
        try {
            read = { ...read, ...await readBase(source) };
            read.whole = readDetached(read.workflow, readWhole);
            read.flow = readFlow(read.workflow);
        } catch (error) {
            console.warn('[AMB] Save back: could not read the workflow this canvas came from.', error);
            read = { key };
        }
        if (turn !== asked) return;
        base = read;
        open = false;
    }
    if (!key) base = null;
    found = null;
    if (base?.whole) {
        live = readWhole(canvasGraph());
        const files = filesBetween({ workflow: base.workflow, params: base.data.params }, { workflow: { extra: canvasGraph().extra } }, [base.data], index);
        found = wholeChanges(base.whole, live, { labelOf: (node, widget) => paramLabel(base.flow, node.id, widget), files });
        const mark = valuesMark(live);
        if (!found.changes.length && openedAs() !== mark) setOpenedAs(mark);
        if (openedAs() === mark) found = null; // as it was opened: its card may be another by now, the user changed nothing here
    }
    draw();
}

function lookSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => void look(), SETTLED_MS);
}

/** Runs what a button does, one at a time; a failure is said, the bar stays. */
async function act(run) {
    if (busy) return;
    busy = true;
    draw();
    try {
        await run();
    } catch (error) {
        console.error('[AMB] Save back:', error);
        showWorkbenchToast(t('saveBackFailed', { why: String(error?.message || error).slice(0, 200) }));
    } finally {
        busy = false;
        await look();
    }
}

async function canvasDraft() {
    await window.anomalous_hashes_ready; // saved with every model's fingerprint
    return captureRecipeDraft(canvasGraph());
}

/** The canvas is what is saved from now on: its base is read again, and the Workflows page lists it as it is. */
function saved(message, action = null) {
    base = null;
    open = false;
    void browser()?.refreshRecipes?.();
    showWorkbenchToast(message, action);
}

/** Over the workflow, or the preset it was opened with; with nodes changed too, those go to the workflow and the values to the preset. */
const saveBack = () => act(async () => {
    const draft = await canvasDraft();
    const { card, preset, data } = base;
    const fits = found?.fits !== false; // null: as it was opened
    if (!preset) {
        await saveToCard(card, draft);
        const left = found ? presetsLeftOn(listedSets(data, await readPresets(card)), found) : [];
        const done = t('saveBackDone', { name: data.name });
        if (!left.length) return saved(done, { label: t('saveBackSeeVersions'), run: () => showVersions(card) });
        return saved(`${done} · ${t('saveBackPresetsLeft', { count: left.length })}`, { label: t('saveBackSwapThere'), run: () => void act(async () => {
            await swapInPresets(left);
            saved(t('saveBackPresetsToo', { count: left.length }));
        }) });
    }
    if (!fits) {
        const workflow = keepingValues(draft.workflow, data.workflow);
        await saveToCard(card, { ...readDetached(workflow, captureRecipeDraft), workflow });
    }
    await saveToPreset(preset.filename, draft);
    return saved(t(fits ? 'saveBackDonePreset' : 'saveBackDoneBoth', { name: preset.name }));
});

const saveMore = () => act(async () => {
    const { card, data } = base;
    const { filename, name } = await savePreset(card, data, await canvasDraft());
    canvasHolds(canvasGraph(), card, filename);
    saved(t('saveBackDoneMore', { name }), { label: t('recipeParameterRename'), run: () => void rename(filename, name) });
});

function showVersions(card) {
    const owner = browser();
    owner.show({ page: 'recipes' });
    void owner.openRecipeByFilename(card);
    owner.recipeReturnState = { activeTab: 'versions' };
}

async function rename(filename, old) {
    const name = (await anomalousPrompt(t('recipeParameterRenamePrompt'), old))?.trim();
    if (!name || name === old) return;
    await act(async () => {
        await renamePreset(filename, name);
        saved(t('saveBackRenamed', { name }));
    });
}

const saveNew = () => void browser()?.handleSaveRecipe?.();

const discard = () => act(async () => {
    if (!await anomalousConfirm(t('saveBackDropAsk', { name: cardName(), count: found.changes.length }), undefined, { okLabel: t('saveBackDrop') })) return;
    await layAsStep({ ...base.workflow, id: canvasGraph().id, extra: { ...base.workflow.extra, ...marksOf(canvasGraph().extra) } });
    open = false;
});

const marksOf = extra => Object.fromEntries(Object.entries(extra || {}).filter(([key]) => /^anomalous_(card|preset|opened|saved|saves)$/.test(key)));

/** Writes at `places` of the canvas as one Ctrl+Z step. */
const write = (places, value) => act(async () => {
    putInPlace(app, canvasGraph(), places, value);
    recordCanvasStep(app);
});

function fold(value) {
    folded = value;
    try {
        localStorage.setItem(FOLDED_KEY, value ? '1' : '0');
    } catch { /* it folds for this page anyway */ }
    draw();
}

/** 比一比 on the workflow's page: what was changed here goes along as changed there, not saved. */
function compareOnPage() {
    const { card, preset } = base;
    putEdits(card, preset?.filename, [...found.places.values()].flat().map(({ scope, node, row }) => ({ scope, node, type: (scope ? live.inner.get(scope) : live.root).get(node).type, index: row.index, name: row.name, value: row.b })));
    const owner = browser();
    owner.show({ page: 'recipes' });
    void owner.openRecipeByFilename(card);
    owner.recipeReturnState = { activeTab: 'compare', filename: preset?.filename || null, readingMode: 'params' };
}

/** The ways to save; with nodes changed too it can be no preset, but a new workflow. */
function choices(ask) {
    const [back, more] = savingWays({ ask, preset: base.preset, name: cardName(), back: () => void saveBack(), more: () => void saveMore() });
    return [back, found.fits ? more : { label: t('saveBackNew'), title: t('saveBackNewHint'), run: saveNew }];
}

/** Messages at the bottom of the page stay clear of the bar's buttons (.anomalous-mixer-toast). */
const makeRoom = () => document.documentElement.style.setProperty('--amb-canvas-bar', `${bar?.offsetHeight || 0}px`);

/** The bar as things stand; drawn again only when what it says is other, so a press on it is never lost to a redraw. */
function draw() {
    if (!found?.changes.length) {
        bar?.remove();
        bar = null;
        drawn = '';
        makeRoom();
        return;
    }
    const others = change => sameModelElsewhere(live, change).length;
    const ask = keepQuestion(found, index, base.made);
    const now = JSON.stringify([ask, base.key, cardName(), found, found.changes.map(others), open, busy, folded, document.documentElement.lang, t('saveBack')]);
    if (bar?.isConnected && now === drawn) return;
    drawn = now;
    bar ||= el('div');
    if (bar.parentElement !== canvasDock()) canvasDock().prepend(bar);
    bar.className = `anomalous-saveback is-canvas${folded ? ' is-folded' : ''}`;
    if (folded) {
        bar.replaceChildren(button('anomalous-saveback-unfold', `${changesInWords(found.changes)} ⌃`, () => fold(false), t('saveBackUnfold')));
        makeRoom();
        return;
    }
    drawSaveBackBar(bar, {
        name: cardName(), found, open, busy, ask, elsewhere: others,
        toggle: () => { open = !open; draw(); },
        undo: change => void write(found.places.get(change)),
        swapThere: change => void write(sameModelElsewhere(live, change), change.to),
        actions: [...choices(ask), ...(found.fits ? [{ label: t('compareOpenPage'), title: t('compareOpenHint'), run: compareOnPage }] : []), { label: t('saveBackDrop'), title: t('saveBackDropHint'), run: () => void discard() }],
        fold: () => fold(true),
    });
    makeRoom();
}

/**
 * What the Workflows page's save button does with a canvas that came from a saved workflow: that one again or a new
 * one, asked under `anchor`; false when there is nothing to choose and the canvas is simply saved as a new one.
 */
export function offerSave(anchor) {
    if (!base?.whole) return false;
    openPopupMenu(anchor, [
        { label: t('saveBackTo', { name: cardName() }), note: t(base.preset ? 'saveBackPresetHint' : 'saveBackHint', { name: cardName() }), run: () => void saveBack() },
        { label: t('saveBackNew'), note: t('saveBackNewHint'), run: saveNew },
    ]);
    return true;
}

/** Starts following the canvas; `getBrowser` gives AMB's window. */
export function followCanvas(getBrowser) {
    browser = getBrowser;
    try {
        folded = localStorage.getItem(FOLDED_KEY) === '1';
    } catch { /* unfolded then */ }
    api.addEventListener('graphChanged', lookSoon);
    app.extensionManager?.workflow?.$onAction?.(({ name, after }) => {
        if (['openWorkflow', 'saveWorkflow'].includes(name)) after(lookSoon);
    });
    onCardSaved(() => {
        base = null;
        lookSoon();
    });
    window.addEventListener('anomalous-language-change', draw);
    modelIndex().then((read) => { index = read; lookSoon(); }, error => console.warn('[AMB] Save back: the model names could not be read.', error));
    lookSoon();
}

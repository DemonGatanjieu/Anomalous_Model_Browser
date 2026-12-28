/**
 * The bar at the bottom of a workflow's page (ui_recipe_detail.js) once a value or a model is changed there
 * (ui_value_edit.js): the same as the canvas's (ui_save_back_bar.js), what was changed and saving it back, as a preset
 * more, running it once first (page_try.js), or dropping it. The changes are kept apart from what is saved
 * (page_edits.js) and lie over it on the page.
 */

import { translate as t } from './locales.js';
import { dropEdits, editsOf, putEdits, savedNode } from './page_edits.js';
import { stopTry, tryOf, trying, tryOnce, watchTries } from './page_try.js';
import { paramLabel } from './reading_view.js';
import { draftFrom, presetsLeftOn, savePreset, saveToCard, saveToPreset, swapInPresets } from './save_back.js';
import { sameModelElsewhere, wholeChanges } from './save_back_changes.js';
import { el } from './ui_dom.js';
import { filesOf, newestPicture } from './ui_preset_cards.js';
import { wholeParams } from './ui_param_set_keys.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { shownFlow } from './ui_recipe_flow.js';
import { listedSets, renameSet } from './ui_recipe_sets.js';
import { drawSaveBackBar, keepQuestion, savingWays } from './ui_save_back_bar.js';

/** What the changed values `draft` were changed from: its preset's, or the workflow's own. */
export const savedData = (ctx, draft) => (draft.saved ? draft.saved.data : ctx.recipe);

/** The changes from values `was` to `now` of this workflow (save_back_changes.js wholeChanges). */
export function changesIn(ctx, was, now) {
    const { flow } = shownFlow(ctx, { data: now });
    return wholeChanges(wholeParams(was.workflow), wholeParams(now.workflow), { labelOf: (node, widget) => paramLabel(flow, node.id, widget), files: filesOf(ctx, was, now) });
}

/** The values changed on the page now as shown, and what they change; null when nothing is. */
export function pageChanges(ctx) {
    const draft = ctx.view.kind === 'set' && !ctx.reading.edit ? ctx.notebook : null;
    if (!draft?.draft) return null;
    const found = changesIn(ctx, savedData(ctx, draft), draft.data);
    return found.changes.length ? { draft, found } : null;
}

/** The edits that set `places` of `draft` to `value`, or back to what is saved. */
function editsAt(draft, places, value) {
    return places.map((place) => {
        const { scope, row, part } = place;
        const node = savedNode(draft.data.workflow, place);
        const put = value === undefined ? (part ? row.a[part] : row.a) : value;
        return { scope, node: node.id, type: node.type, index: row.index, name: row.name, value: part ? { ...node.widgets_values[row.index], [part]: put } : put };
    });
}

/** Says why what was asked for could not be done. */
export function sayFailed(error) {
    console.error('[AMB] Save back from the page:', error);
    showWorkbenchToast(t('saveBackFailed', { why: String(error?.message || error).slice(0, 200) }));
}

/** Saves the values `data`, made of what was changed as `draft`, where they were changed: into the preset, or as a new version of the workflow, offering the presets still on a model that was taken out. */
export async function saveValuesBack(ctx, draft, data) {
    const found = changesIn(ctx, savedData(ctx, draft), data);
    const values = await draftFrom(data);
    const fresh = ctx.loose;
    if (draft.saved) {
        await saveToPreset(draft.filename, values);
        dropEdits(ctx.filename, draft.filename);
        await ctx.parameterState.refresh?.(true);
        return showWorkbenchToast(t('saveBackDonePreset', { name: draft.name }));
    }
    await saveToCard(await ctx.cardFile(), values);
    dropEdits(ctx.filename, draft.filename);
    const left = presetsLeftOn(listedSets(ctx.recipe, ctx.parameterState.notebooks), found);
    await ctx.reopen('set');
    const said = fresh ? t('comfyCardKept') : t('saveBackDone', { name: ctx.recipe.name });
    if (!left.length) return showWorkbenchToast(said, { label: t('saveBackSeeVersions'), run: () => ctx.showVersions() });
    return showWorkbenchToast(`${said} · ${t('saveBackPresetsLeft', { count: left.length })}`, { label: t('saveBackSwapThere'), run: async () => {
        try {
            await swapInPresets(left);
            await ctx.reopen();
            showWorkbenchToast(t('saveBackPresetsToo', { count: left.length }));
        } catch (error) {
            sayFailed(error);
        }
    } });
}

/** Saves the values `data` as one preset more; its file. */
export async function saveAnother(ctx, data) {
    const fresh = ctx.loose;
    const { filename, name } = await savePreset(await ctx.cardFile(), ctx.recipe, await draftFrom(data));
    await ctx.parameterState.refresh?.(true);
    const made = ctx.parameterState.notebooks.find(set => set.filename === filename);
    showWorkbenchToast(t('saveBackDoneMore', { name }) + (fresh ? ` · ${t('comfyCardKept')}` : ''), made && { label: t('recipeParameterRename'), run: () => void renameSet(ctx, made) });
    return filename;
}

/** Goes back to what is saved; the changes can be asked back. */
export function dropChanges(ctx, draft) {
    const edits = editsOf(ctx.filename, draft.filename);
    dropEdits(ctx.filename, draft.filename);
    ctx.edited();
    showWorkbenchToast(t('saveBackDropped'), { label: t('saveBackDropBack'), run: () => {
        dropEdits(ctx.filename, draft.filename, edits);
        ctx.edited();
    } });
}

export function createPageBar(ctx) {
    const bar = el('div', 'anomalous-saveback is-page');
    bar.hidden = true;
    let open = false;
    let busy = false;

    async function act(run) {
        if (busy) return;
        busy = true;
        draw();
        try {
            await run();
        } catch (error) {
            sayFailed(error);
        } finally {
            busy = false;
            draw();
        }
    }

    const saveBack = ({ draft }) => act(async () => {
        open = false;
        await saveValuesBack(ctx, draft, draft.data);
    });

    const saveMore = ({ draft }) => act(async () => {
        const filename = await saveAnother(ctx, draft.data);
        open = false;
        dropEdits(ctx.filename, draft.filename);
        ctx.select('set', filename);
    });

    const drop = ({ draft }) => {
        open = false;
        dropChanges(ctx, draft);
    };

    const beside = draft => newestPicture(ctx, draft.saved);
    const run = ({ draft }) => void tryOnce({ card: ctx.filename, preset: draft.filename, workflow: draft.data.workflow, edits: editsOf(ctx.filename, draft.filename), beside: beside(draft) });

    function tryAction(now, going) {
        if (!trying(going)) return { label: t('pageTry'), title: t(beside(now.draft) ? 'pageTryHint' : 'pageTryHintNew'), run: () => run(now) };
        const share = Number.isFinite(going.share) ? ` ${Math.round(going.share * 100)}%` : '';
        return { label: `${t(going.state === 'drawing' ? 'pageTryDrawing' : 'pageTryWaiting')}${share} · ${t('pageTryStop')}`, title: t('pageTryStopHint'), run: () => stopTry(going) };
    }

    function draw() {
        const now = pageChanges(ctx);
        bar.hidden = !now;
        requestAnimationFrame(makeRoom);
        if (!now) return bar.replaceChildren();
        const { draft, found } = now;
        const going = tryOf(ctx.filename, draft.filename);
        const name = draft.saved ? draft.name : ctx.recipe.name;
        const ask = ctx.loose ? '' : keepQuestion(found, ctx.modelIndex, beside(draft));
        return drawSaveBackBar(bar, {
            name, found, open, busy, ask,
            problem: going?.state === 'failed' ? going.why || t('pageTryFailed') : '',
            toggle: () => { open = !open; draw(); },
            elsewhere: change => sameModelElsewhere(wholeParams(draft.data.workflow), change).length,
            undo: change => put(editsAt(draft, found.places.get(change))),
            swapThere: change => put(editsAt(draft, sameModelElsewhere(wholeParams(draft.data.workflow), change), change.to)),
            actions: [
                ...savingWays({ ask, preset: draft.saved, name, fresh: ctx.loose, back: () => void saveBack(now), more: () => void saveMore(now) }),
                tryAction(now, going),
                { label: t('compareOpenPage'), title: t('compareOpenHint'), run: () => { ctx.reading.mode = 'params'; ctx.select('compare'); } },
                { label: t('saveBackDrop'), title: t('saveBackDropPageHint'), run: () => drop(now) },
            ],
        });
    }

    /** Messages at the bottom stay clear of the buttons (.anomalous-mixer-toast). */
    const makeRoom = () => document.documentElement.style.setProperty('--amb-page-bar', bar.offsetHeight ? `${Math.max(0, window.innerHeight - bar.getBoundingClientRect().top - 12)}px` : '0px');

    const put = (edits) => {
        putEdits(ctx.filename, ctx.notebook.filename, edits);
        ctx.edited();
    };

    let had = null; // the run that had ended when the page was last drawn
    watchTries(bar, () => {
        draw();
        const going = ctx.notebook && tryOf(ctx.filename, ctx.notebook.filename);
        if (going?.state === 'done' && going !== had) {
            had = going;
            ctx.edited(); // its picture stands beside the values
        }
    });
    return { bar, draw, gone: makeRoom };
}

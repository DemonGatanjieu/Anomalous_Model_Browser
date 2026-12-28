/**
 * The 比一比 page of a workflow's details: two to six sets of values side by side, each with its picture from the
 * same seed and over it only what differs. The sets are the workflow's own values, its presets, and what was
 * changed on the page: all of it and each change alone (compare_plan.js). Nothing runs until 开始跑 is pressed,
 * which says how many pictures that is; those made before are there already (compare_runs.js). The one preferred
 * is saved from under its picture, or found without knowing which is which, two at a time (ui_compare_blind.js).
 */

import { outputUrl } from './ai_task_view.js';
import { translate as t } from './locales.js';
import { MAX_SETS, SEVERAL, chosenSets, firstChoice, seedsAt, setsOf, valuesUnder } from './compare_plan.js';
import { cellKey, cellOf, comparing, firstSeeds, forgetPicture, missingOf, newSeeds, runMissing, stopCompare, watchCompare } from './compare_runs.js';
import { openCompareBoard } from './ui_ai_compare_board.js';
import { renderBlind } from './ui_compare_blind.js';
import { button, el } from './ui_dom.js';
import { shownUrl } from './ui_gallery_viewer.js';
import { changesIn, dropChanges, saveAnother, saveValuesBack, savedData, sayFailed } from './ui_page_save_back.js';
import { appendChanges, lookUpPictures, newestPicture, paintShort } from './ui_preset_cards.js';
import { listedSets } from './ui_recipe_sets.js';
import { wordOf } from './ui_save_back_bar.js';

const states = new Map(); // card#preset → { picked, several, seeds, refused, blind, changed: the changed values it began with }, while ComfyUI's page is open

const pageOf = ctx => `${ctx.filename}#${ctx.view.filename || ''}`;

/** The sets of this workflow there are to compare. */
function setsHere(ctx) {
    const draft = ctx.notebook?.draft ? ctx.notebook : null;
    const presets = listedSets(ctx.recipe, ctx.parameterState.notebooks).map(set => ({ ...set, name: set.name || t('recipeParameterUntitled') }));
    const from = draft && savedData(ctx, draft);
    const found = draft && changesIn(ctx, from, draft.data);
    return setsOf({
        own: ctx.recipe, ownName: t('workflowOwnValues'), presets, draft, savedData: from, found,
        draftName: t(found?.changes.length > 1 ? 'compareAllChanges' : 'compareChanged'),
        words: change => t('compareOnly', { what: wordOf(change).replace(/^[!-~]/, ' $&') }),
    });
}

/** What this page remembers while it is open: which sets are chosen, how many seeds, and the seeds. A changed page begins anew. */
function stateOf(ctx, sets) {
    const page = pageOf(ctx);
    const there = new Set(sets.map(set => set.id));
    let state = states.get(page);
    const changed = sets.find(set => set.id === 'draft')?.data || null;
    if (!state || state.changed !== changed || !state.picked.every(id => there.has(id))) {
        state = { several: state?.several || false, seeds: null, refused: [], blind: null, changed, picked: firstChoice(sets, ctx.view.filename) };
        states.set(page, state);
    }
    return state;
}

const imageUrl = image => shownUrl(outputUrl(image));

/** The box of one picture: made, under way, refused, or not made yet. Drawn again in place as its run goes. */
function cellBox(cell, open) {
    const box = el('div', 'anomalous-cmp-cell');
    let drawn = '';
    const draw = () => {
        const { image, state, share, why } = cellOf(cell.key);
        const now = JSON.stringify([image, state, Math.round((share || 0) * 100), why]);
        if (now === drawn) return;
        drawn = now;
        if (image) {
            const press = button('anomalous-cmp-picture', null, open, t('compareOpen'));
            const picture = el('img');
            picture.loading = 'lazy';
            picture.src = imageUrl(image);
            picture.alt = cell.name;
            picture.onerror = () => forgetPicture(cell.key);
            press.append(picture);
            return box.replaceChildren(press);
        }
        const words = state === 'failed' ? why || t('pageTryFailed') : t({ waiting: 'pageTryWaiting', drawing: 'pageTryDrawing' }[state] || 'compareNotMade');
        const note = el('div', `anomalous-cmp-none${state === 'failed' ? ' is-failed' : ''}`, `${words}${share ? ` ${Math.round(share * 100)}%` : ''}`);
        return box.replaceChildren(note);
    };
    draw();
    return { box, draw };
}

/** 用这一套 and 多存一套预设 under a set's pictures: a change is saved where it was made, a preset or the own values are gone to, and with those the changes were made to, the changes are dropped. */
function actionsOf(ctx, set) {
    const draft = ctx.notebook?.draft ? ctx.notebook : null;
    const act = run => async (event) => {
        const pressed = event.currentTarget;
        pressed.disabled = true;
        await run().catch(sayFailed);
        pressed.disabled = false;
    };
    const show = (file) => {
        ctx.reading.mode = 'params';
        ctx.select('set', file);
    };
    if (!set.change) {
        const before = draft && draft.filename === set.preset;
        return [button('anomalous-saveback-btn', t('compareUse'), () => {
            show(set.preset);
            if (before) dropChanges(ctx, draft);
        }, before ? t('compareUseBefore') : t('compareUseSaved', { name: set.name }))];
    }
    const name = draft.saved ? draft.name : ctx.recipe.name;
    const saveBack = act(async () => {
        ctx.reading.mode = 'params'; // the page this ends on
        await saveValuesBack(ctx, draft, set.data);
        if (draft.saved) show(draft.filename);
    });
    return [button('anomalous-saveback-btn', t('compareUse'), saveBack, t(ctx.loose ? 'comfySaveHint' : draft.saved ? 'saveBackPresetHint' : 'saveBackHint', { name })),
        button('anomalous-saveback-btn', t('saveBackMore'), act(() => saveAnother(ctx, set.data)), t('saveBackMoreHint'))];
}

/** A set's name and what it has unlike the first one (the first: its own values of those). */
function setWords(set, changes, first) {
    const words = el('div', 'anomalous-cmp-words');
    words.append(el('strong', 'anomalous-cmp-name', set.name));
    const list = el('div', `anomalous-cmp-values${first ? '' : ' is-changed'}`);
    for (const change of changes) if (change.kind !== 'text') paintShort(list, change);
    if (!changes.length && !first) list.append(el('span', 'anomalous-wfd-muted', t('compareSame')));
    words.append(list);
    const texts = changes.filter(change => change.kind === 'text');
    if (texts.length) appendChanges(words, texts); // which words of the prompt differ
    return words;
}

/** The sets one can put side by side, each a button that is on or off. */
function choices(ctx, state, sets, locked) {
    const row = el('div', 'anomalous-cmp-sets');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', t('compareWhich'));
    for (const set of sets) {
        const on = state.picked.includes(set.id);
        const chip = button(`anomalous-cmp-set${on ? ' is-on' : ''}`, set.name, () => {
            state.picked = on ? state.picked.filter(id => id !== set.id) : [...state.picked, set.id];
            state.refused = [];
            ctx.rerender();
            document.querySelector(`[data-amb-set="${CSS.escape(set.id)}"]`)?.focus({ preventScroll: true });
        });
        chip.dataset.ambSet = set.id;
        chip.setAttribute('aria-pressed', String(on));
        chip.disabled = locked || (!on && state.picked.length >= MAX_SETS);
        row.append(chip);
    }
    return row;
}

/** A workflow with one set of values: how to come by another. */
function nothingYet(panel, ctx) {
    const box = el('div', 'anomalous-cmp-nothing');
    box.append(el('h3', 'anomalous-rv-heading', t('compareNothing')), el('p', 'anomalous-wfd-muted', t('compareNothingHint')), button('anomalous-saveback-btn is-main', t('compareGoChange'), () => {
        ctx.reading.mode = 'params';
        ctx.select('set', null);
    }));
    panel.append(box);
}

/** A picture pressed: large, over the one it is compared with; alone, in a browser tab. */
function openLarge(cell, cells) {
    const imageOf = one => cellOf(one.key).image;
    const row = cells.map(list => list[cell.time]).filter(imageOf);
    const other = row.find(one => one !== cell);
    if (!other) return void window.open(outputUrl(imageOf(cell)), '_blank', 'noopener');
    const [left, right] = cell === row[0] ? [cell, other] : [row[0], cell];
    const item = one => ({ ...imageOf(one), label: one.name });
    openCompareBoard({ left: item(left), right: item(right), leftLabel: left.name, rightLabel: right.name, others: row.filter(one => one !== left && one !== right).map(item) });
}

/** The sets side by side; `draw()` draws their pictures again as the runs go. */
function boardOf(ctx, shown, cells, values) {
    const board = el('div', 'anomalous-cmp-board');
    board.style.setProperty('--cmp-sets', String(Math.max(2, shown.length)));
    const boxes = [];
    shown.forEach((set, at) => {
        const own = (cells[at] || []).map(cell => cellBox(cell, () => openLarge(cell, cells)));
        boxes.push(...own);
        const pictures = el('div', 'anomalous-cmp-pictures');
        pictures.append(...own.map(({ box }) => box));
        const actions = el('div', 'anomalous-cmp-actions');
        actions.append(...actionsOf(ctx, set));
        const column = el('section', 'anomalous-cmp-column');
        column.append(setWords(set, values[at], at === 0), pictures, actions);
        board.append(column);
    });
    return { board, draw: () => boxes.forEach(box => box.draw()) };
}

/** Draws the page into `panel`. */
export function renderCompare(panel, ctx) {
    lookUpPictures(ctx, [ctx.recipe, ...ctx.parameterState.notebooks.map(set => set.data)]);
    if (ctx.parameterState.status === 'loading' || ctx.pictures.waiting) return void panel.append(el('p', 'anomalous-wfd-muted', t('recipeGalleryLoading')));
    const sets = setsHere(ctx);
    if (sets.length < 2) return void nothingYet(panel, ctx);
    const state = stateOf(ctx, sets);
    const shown = chosenSets(sets, state.picked);
    const [first] = shown;
    const between = (a, b) => changesIn(ctx, a, b).changes;
    const values = valuesUnder(shown, between);
    const page = pageOf(ctx);
    const main = panel.parentElement;
    const turn = () => {
        ctx.rerender();
        main.scrollTop = 0;
    };

    if (first && !state.seeds) {
        const made = first.id === 'own' ? null : ctx.parameterState.notebooks.find(set => set.filename === first.preset);
        firstSeeds(page, first.data.workflow, first.change ? null : newestPicture(ctx, made)).then((seeds) => {
            state.seeds = seeds;
        }, (error) => {
            console.error('[AMB] Compare: the workflow could not be read for its seeds.', error);
            state.seeds = [];
            state.refused = [{ name: first.name, why: String(error?.message || error) }];
        }).then(() => ctx.rerender());
    }
    const seeds = state.seeds || [];
    const times = state.several && seeds.length ? SEVERAL : 1;
    const cells = state.seeds ? shown.map(set => Array.from({ length: times }, (_, time) => {
        const from = seedsAt(seeds, time);
        return { set, time, name: set.name, workflow: set.data.workflow, seeds: from, key: cellKey(set.data.workflow, from) };
    })) : [];
    const all = cells.flat();
    const running = () => comparing(all);

    if (missingOf(all).length) state.blind = null; // a picture was deleted meanwhile
    if (state.blind) {
        renderBlind(panel, { setWords, state, shown, cells, values, imageOf: cell => cellOf(cell.key).image, imageUrl, actions: set => actionsOf(ctx, set), rerender: turn });
        return;
    }

    const head = el('div', 'anomalous-cmp-head');
    head.append(el('h3', 'anomalous-rv-heading', t('compareWhich')), el('span', 'anomalous-wfd-muted', t('compareWhichHint', { count: MAX_SETS })));
    panel.append(head, choices(ctx, state, sets, running()));

    const tools = el('div', 'anomalous-cmp-tools');
    panel.append(tools);
    for (const { name, why } of state.refused) panel.append(el('p', 'anomalous-saveback-problem', [name, why].filter(Boolean).join('\n')));

    const { board, draw } = boardOf(ctx, shown, cells, values);
    panel.append(board);

    let ran = running();
    const drawTools = () => {
        const missing = missingOf(all);
        const mine = running();
        const others = !mine && comparing();
        const several = el('div', 'anomalous-cmp-times');
        for (const [on, label] of [[false, 'compareOnce'], [true, 'compareSeveral']]) {
            const choice = button(`anomalous-cmp-set${state.several === on ? ' is-on' : ''}`, t(label), () => { state.several = on; ctx.rerender(); }, t(on ? 'compareSeveralHint' : 'compareOnceHint'));
            choice.setAttribute('aria-pressed', String(state.several === on));
            choice.disabled = mine || (on && !seeds.length);
            several.append(choice);
        }
        const go = mine
            ? button('anomalous-saveback-btn', `${t('compareGoing', { done: all.length - missing.length, count: all.length })} · ${t('pageTryStop')}`, stopCompare, t('compareStopHint'))
            : button('anomalous-saveback-btn is-main', t('compareStart', { count: missing.length }), async () => {
                state.refused = [];
                state.refused = await runMissing(all);
                if (state.refused.length) ctx.rerender();
            });
        go.disabled = !mine && (others || shown.length < 2 || !missing.length);
        const made = all.length - missing.length;
        const note = shown.length < 2 ? t('compareTwo') : others ? t('compareOthers') : mine || !state.seeds ? '' : !seeds.length ? t('compareNoSeed') : !missing.length ? t('compareAllMade') : made ? t('compareSomeMade', { count: made }) : t('compareSameSeed');
        const ready = shown.length > 1 && all.length && !missing.length && !mine;
        const blind = button(`anomalous-saveback-btn${ready ? ' is-main' : ''}`, t('compareBlind'), () => { state.blind = {}; turn(); }, t('compareBlindHint'));
        blind.disabled = !ready;
        const fresh = button('anomalous-saveback-btn', t('compareNewSeeds'), () => { newSeeds(page); state.seeds = null; ctx.rerender(); }, t('compareNewSeedsHint'));
        fresh.disabled = mine || !seeds.length;
        tools.replaceChildren(several, ...(ready ? [] : [go]), blind, fresh, el('span', 'anomalous-wfd-muted', note));
    };
    drawTools();
    watchCompare(board, () => {
        draw();
        drawTools();
        if (ran && !running()) ctx.rerender(); // the choices can be pressed again
        ran = running();
    });
}

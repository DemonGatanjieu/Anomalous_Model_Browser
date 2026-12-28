/**
 * Editing a workflow's reading view as an assembly table (ui_reading_view.js hands it over on 编辑):
 * 保存 · 取消 · 按当前工作流重新起稿 on a bar that stays in view, then the paper on the left (the
 * blocks as they read, words typed in place: ui_reading_paper.js) and the parts tray on the right
 * (what the workflow offers: ui_reading_tray.js), staying beside the paper as it scrolls; on a narrow
 * window the tray sits over the paper as one strip. A part clicked goes where it fits best, a part or
 * a grip dragged goes where it is let go (reading_compose.js works out every change, ui_reading_drag.js
 * the drag), and the place it landed flashes. Every change writes the copy being edited
 * (ctx.reading.edit) and nothing else; 保存 sends it tidied (tidyReadingView) to
 * /anomalous/recipe_reading_view, which checks it again and keeps it in the recipe; 取消 drops it.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { LIMITS, tidyReadingView } from './reading_view.js';
import { addPart, applyDrop } from './reading_compose.js';
import { shownFlow } from './ui_recipe_flow.js';
import { anomalousAlert } from './ui_dialog.js';
import { cardFile } from './ui_recipe_metadata.js';
import { cancelDrag } from './ui_reading_drag.js';
import { renderPaper } from './ui_reading_paper.js';
import { renderTray } from './ui_reading_tray.js';

async function saveView(ctx, view) {
    const response = await fetch('/anomalous/recipe_reading_view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: await cardFile(ctx.owner), reading_view: view }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.status !== 'success') throw new Error(payload.message || `HTTP ${response.status}`);
    ctx.recipe.reading_view_ai = payload.reading_view_ai || {}; // saved by hand: the page is the user's, an AI's still waits
    return payload.reading_view || null;
}

/** Stops watching the details' size for the tray (the editor closing or drawing again). */
export function stopEditing(ctx) {
    cancelDrag();
    ctx.reading.watch?.disconnect();
    ctx.reading.watch = null;
}

function toolbar(main, ctx, redraw, writeDraft) {
    const bar = appendText(main, 'div', '', 'anomalous-rv-edit-bar');
    const save = button(bar, t('readingSave'), 'anomalous-wfd-primary');
    const cancel = button(bar, t('readingCancel'), 'anomalous-rv-button');
    const again = button(bar, t('readingRedraft'), 'anomalous-rv-button anomalous-rv-redraft');
    again.title = t('readingRedraftHint');
    const note = appendText(bar, 'span', ctx.reading.note || '', 'anomalous-rv-edit-note');
    note.setAttribute('role', 'status');
    ctx.reading.note = '';
    cancel.onclick = () => {
        stopEditing(ctx);
        ctx.reading.edit = null;
        ctx.rerender();
    };
    again.onclick = async () => {
        again.disabled = true;
        try {
            ctx.reading.edit = await writeDraft();
        } finally {
            redraw();
        }
    };
    save.onclick = async () => {
        save.disabled = true;
        try {
            const kept = await saveView(ctx, tidyReadingView(ctx.reading.edit));
            if (kept) ctx.recipe.reading_view = kept;
            else delete ctx.recipe.reading_view;
            stopEditing(ctx);
            ctx.reading.edit = null;
            ctx.reading.draft = null;
            ctx.rerender();
        } catch (error) {
            console.error('Could not save the reading view:', error);
            save.disabled = false;
            await anomalousAlert(`${t('readingSaveError')}\n${error.message || ''}`);
        }
    };
    return bar;
}

/** The block or entry at `at` ({ block, index }) on the paper, to flash or focus. */
function landedElement(paper, at) {
    const block = paper.querySelector(`:scope > [data-amb-rv-block="${at.block}"]`);
    if (!block || at.index < 0) return block;
    return block.querySelector(`[data-amb-rv-entry="${at.index}"]`) || block;
}

/** Draws the editor for ctx.reading.edit into `main`. `writeDraft()`: a fresh draft from the workflow. */
export function renderReadingEditor(main, ctx, { writeDraft }) {
    stopEditing(ctx);
    const flow = shownFlow(ctx, null).flow;
    const redraw = () => {
        const top = main.scrollTop;
        ctx.rerender();
        main.scrollTop = top;
    };
    const bar = toolbar(main, ctx, redraw, writeDraft);
    // the compose box is the width the layout asks about (a container), its grid the two columns
    const compose = appendText(main, 'div', '', 'anomalous-rv-compose');
    const grid = appendText(compose, 'div', '', 'anomalous-rv-compose-grid');
    const aside = appendText(grid, 'aside', '', 'anomalous-rv-tray');
    aside.setAttribute('aria-label', t('readingTrayLabel'));
    const paper = appendText(grid, 'div', '', 'anomalous-rv anomalous-rv-paper');
    const live = appendText(compose, 'span', '', 'anomalous-rv-live');
    live.setAttribute('aria-live', 'polite');

    /** Takes `view` as the copy being edited and draws again: focus on grip `focusKey`, `at` flashed, `said` read out. */
    const change = (view, focusKey, said = '', at = null) => {
        ctx.reading.edit = view;
        redraw();
        const shown = main.querySelector('.anomalous-rv-paper');
        if (!shown) return;
        const handle = focusKey === null || focusKey === undefined ? null : shown.querySelector(`[data-amb-rv-grip="${focusKey}"]`);
        const target = at ? landedElement(shown, at) : handle?.closest('[data-amb-rv-entry], [data-amb-rv-block]');
        target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        if (handle) handle.focus({ preventScroll: true });
        if (at && target) {
            target.classList.add('is-landed');
            setTimeout(() => target.classList.remove('is-landed'), 900);
        }
        if (said) setTimeout(() => { main.querySelector('.anomalous-rv-live')?.replaceChildren(said); }, 120);
    };
    const refuse = (why) => {
        ctx.reading.note = why === 'blocks' ? t('readingTooManyBlocks', { count: LIMITS.blocks }) : '';
        redraw();
    };
    const table = {
        paper, scroller: main, root: compose, view: () => ctx.reading.edit, top: () => bar.getBoundingClientRect().bottom,
        onDrop: (drag, target) => {
            const result = applyDrop(ctx.reading.edit, drag, target);
            if (result.refused) refuse(result.refused);
            else change(result.view, null, t('readingPlaced', { n: result.at.block + 1 }), result.at);
        },
    };
    const add = (part) => {
        const result = addPart(ctx.reading.edit, part.kind, part.item);
        if (result.refused) refuse(result.refused);
        else change(result.view, null, result.placed ? '' : t('readingPlaced', { n: result.at.block + 1 }), result.at);
    };
    renderTray(aside, { ctx, flow, view: ctx.reading.edit, table, add, redraw });
    renderPaper(paper, { ctx, flow, table, view: () => ctx.reading.edit, change });

    // Pin a tray that fits below the toolbar. Long groups scroll with the paper.
    const fit = () => {
        if (!main.isConnected) {
            stopEditing(ctx);
            return;
        }
        const top = bar.offsetHeight + 8;
        compose.style.setProperty('--amb-rv-bar-height', `${top}px`);
        aside.classList.toggle('is-tall', aside.offsetHeight + top + 16 > main.clientHeight);
    };
    fit();
    ctx.reading.watch = new ResizeObserver(fit);
    ctx.reading.watch.observe(main);
    ctx.reading.watch.observe(bar);
    ctx.reading.watch.observe(aside);
}

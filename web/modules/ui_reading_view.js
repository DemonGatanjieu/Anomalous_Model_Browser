/**
 * The top row of a workflow's details (ui_recipe_detail.js), 阅读 | 参数 | all its pictures | its versions, and
 * 阅读, its reading view: the pictures at the left (ui_recipe_side.js), the blocks of the saved view beside
 * them like a recipe page (ui_reading_blocks.js). The details open on 阅读 or 参数 as last chosen (kept in
 * this browser), before any choice on 阅读 when a reading view is saved, else on 参数; 阅读 without a saved
 * view shows a draft written from the workflow (not saved until 编辑 saves it). 编辑 hands the view to
 * ui_reading_edit.js; 交给 AI 整理 / 让 AI 润色 beside it and an AI's view waiting or shown: ui_reading_ai.js.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { draftReadingView } from './reading_view.js';
import { shortName } from './recipe_flow.js';
import { modelIndex, nameForValue } from './model_names.js';
import { shownFlow } from './ui_recipe_flow.js';
import { renderFrame } from './ui_recipe_side.js';
import { renderReadingBlocks } from './ui_reading_blocks.js';
import { renderReadingEditor, stopEditing } from './ui_reading_edit.js';
import { aiShownView, renderAiBar, renderAiHand } from './ui_reading_ai.js';

const MODE_KEY = 'anomalous_wfd_mode'; // 阅读 or 参数, as the person last chose it on any workflow

/** The mode this browser last chose with the switch ('read' | 'params'), or null when none was chosen yet. */
export function rememberedMode() {
    try {
        const mode = localStorage.getItem(MODE_KEY);
        return mode === 'read' || mode === 'params' ? mode : null;
    } catch (error) {
        return null;
    }
}

function rememberMode(mode) {
    try {
        localStorage.setItem(MODE_KEY, mode);
    } catch (error) {
        console.warn('Could not remember the workflow details mode:', error);
    }
}

/**
 * The reading state of a details page: on the mode last chosen with the switch (阅读 drafts a view for a
 * workflow that has none saved); before any choice, on 阅读 when `recipe` has a saved reading view, else on 参数.
 */
export function createReading(recipe) {
    // extra: references asked about for models the recipe's own references lack (asked once each)
    return { mode: rememberedMode() || (recipe?.reading_view ? 'read' : 'params'), edit: null, draft: null, drafting: false, extra: [] };
}

/** The draft for ctx's workflow from its own values (models by AMB's names once the index is read). */
export async function writeDraft(ctx) {
    const found = await modelIndex().catch(() => null);
    return draftReadingView({
        recipe: ctx.recipe, flow: shownFlow(ctx, null).flow, references: ctx.references,
        // the newest picture of its own values before one a preset made
        images: [...(ctx.view.filename ? [] : ctx.parameterGallery.images), ...ctx.gallery.images],
        nameOf: file => nameForValue(found, file) || shortName(file),
    });
}

const shownView = ctx => aiShownView(ctx) || ctx.recipe.reading_view || ctx.reading.draft;

/** The row over the details: 阅读 | 参数 | all pictures | versions | 比一比, each a page of it, with 编辑 on the right while reading. */
export function renderDetailTabs(main, ctx) {
    const { reading, view: shown, gallery, history } = ctx;
    const row = appendText(main, 'div', '', 'anomalous-rv-switch');
    const modes = appendText(row, 'div', '', 'anomalous-rv-modes');
    modes.setAttribute('role', 'tablist');
    const now = reading.mode === 'read' ? 'read' : shown.kind === 'set' ? 'params' : shown.kind;
    const count = list => (list?.length ? ` (${list.length})` : '');
    for (const [page, label] of [
        ['read', t('readingModeRead')], ['params', t('readingModeParams')],
        ['gallery', t('workflowAllPictures') + (gallery.status === 'ready' ? count(gallery.images) : '')],
        ...(ctx.loose ? [] : [['versions', t('recipeDetailVersions') + count(history)]]), ['compare', t('compareOpenPage')],
    ]) {
        const item = button(modes, label, `anomalous-rv-mode${now === page ? ' is-active' : ''}`);
        item.setAttribute('role', 'tab');
        item.setAttribute('aria-selected', String(now === page));
        item.onclick = () => {
            if (now === page) return;
            stopEditing(ctx);
            reading.edit = null;
            reading.mode = page === 'read' ? 'read' : 'params';
            if (page === 'read' || page === 'params') rememberMode(page);
            ctx.select(page === 'read' || page === 'params' ? 'set' : page);
        };
    }
    if (reading.mode !== 'read' || reading.edit) return;
    const view = shownView(ctx);
    if (!ctx.recipe.reading_view && view) appendText(row, 'span', t('readingDraftNote'), 'anomalous-rv-draft-note');
    const edit = button(row, t('readingEdit'), 'anomalous-rv-button anomalous-rv-edit-open');
    edit.disabled = !view || Boolean(aiShownView(ctx));
    edit.onclick = () => {
        reading.edit = structuredClone(view);
        ctx.rerender();
    };
    renderAiHand(row, ctx);
}

/** Draws 阅读 into `main`: the editor while editing, else the blocks of the saved view or the draft. */
export function renderReading(main, ctx) {
    const { reading } = ctx;
    if (reading.edit) {
        renderReadingEditor(main, ctx, { writeDraft: () => writeDraft(ctx) });
        return;
    }
    stopEditing(ctx);
    const view = shownView(ctx);
    if (!view) {
        appendText(main, 'p', t('readingDrafting'), 'anomalous-wfd-muted');
        // the draft waits for the workflow's pictures (the details draw again once they are read) to pick one
        if (!reading.drafting && ![ctx.gallery.status, ctx.parameterGallery.status].some(status => status === 'idle' || status === 'loading')) {
            reading.drafting = true;
            writeDraft(ctx).then((draft) => {
                reading.draft = draft;
            }, (error) => {
                console.error('Could not draft the reading view:', error);
                reading.draft = { version: 1, blocks: [] };
            }).finally(() => {
                reading.drafting = false;
                ctx.rerender();
            });
        }
        return;
    }
    renderAiBar(main, ctx);
    const article = appendText(renderFrame(main, ctx, view), 'article', '', `anomalous-rv is-page${aiShownView(ctx) ? ' is-ai-peek' : ''}`);
    if (!view.blocks.length) appendText(article, 'p', t('readingEmpty'), 'anomalous-wfd-muted');
    renderReadingBlocks(article, view, ctx, shownFlow(ctx, ctx.notebook));
}

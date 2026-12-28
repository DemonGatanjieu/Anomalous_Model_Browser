/**
 * The AI's part in a workflow's reading view (ui_reading_view.js), from the recipe's `reading_view_ai`
 * (api/reading_view_ai.py): beside 编辑, 交给 AI 整理 (only a draft shows) or 让 AI 润色 (a view is saved)
 * starts a task about this workflow (ui_ai_handoff.js startTask, `about` a reading_view; the co-pilot
 * opening puts the details away, and the AI's panel card opens them again on the new page). Above the page: an AI's view waiting beside the user's own (看看 AI 写的 / 换上 / 不要了), or the
 * line saying an AI wrote the page shown (换回原来的). Each decision is POST /anomalous/recipe_reading_view
 * {filename, ai}; 换上 can be undone from its toast.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { startTask } from './ui_ai_handoff.js';
import { cardFile } from './ui_recipe_metadata.js';

const aiState = recipe => recipe?.reading_view_ai || {};
const recipeName = ctx => ctx.recipe.name || ctx.owner.recipeDetailFilename;

/** The view shown on 阅读: the AI's waiting one while the user peeks at it. */
export function aiShownView(ctx) {
    return ctx.reading.peekAi && aiState(ctx.recipe).proposal?.view || null;
}

function apply(ctx, data) {
    if (data.reading_view) ctx.recipe.reading_view = data.reading_view;
    else delete ctx.recipe.reading_view;
    ctx.recipe.reading_view_ai = data.reading_view_ai || {};
    ctx.reading.draft = null;
    ctx.reading.peekAi = false;
}

async function decide(ctx, action) {
    const response = await fetch('/anomalous/recipe_reading_view', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: ctx.owner.recipeDetailFilename, ai: action }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== 'success') throw new Error(data.message || `HTTP ${response.status}`);
    apply(ctx, data);
    ctx.rerender();
}

function act(ctx, action, said, undo = null) {
    return async (event) => {
        event.currentTarget.disabled = true;
        try {
            await decide(ctx, action);
            showWorkbenchToast(t(said), undo && { label: t('readingAiUndoToast'), run: () => void act(ctx, undo, 'readingAiUndone')({ currentTarget: {} }) });
        } catch (error) {
            console.error('Could not change the reading view:', error);
            showWorkbenchToast(t('readingAiFailed', { message: error.message }));
            ctx.rerender();
        }
    };
}

/** 交给 AI 整理 / 让 AI 润色, in the switch row beside 编辑. */
export function renderAiHand(row, ctx) {
    const saved = Boolean(ctx.recipe.reading_view);
    const hand = button(row, `✦ ${t(saved ? 'readingAiPolish' : 'readingAiHand')}`, 'anomalous-rv-button anomalous-rv-ai-hand');
    hand.title = t('readingAiHandHint');
    hand.onclick = async () => {
        hand.disabled = true;
        const name = recipeName(ctx);
        try {
            await cardFile(ctx.owner); // an AI finds a workflow among the cards
            await startTask(ctx.owner, { title: t(saved ? 'readingAiTaskPolish' : 'readingAiTaskWrite', { name }), about: [{ type: 'reading_view', name, label: name }] });
        } catch (error) {
            console.error('Could not hand the reading view to the AI:', error);
            showWorkbenchToast(t('readingAiFailed', { message: error.message }));
        }
        hand.disabled = false;
    };
}

/** Above the page: the AI's view waiting beside the user's, or the line that an AI wrote the one shown. */
export function renderAiBar(main, ctx) {
    const state = aiState(ctx.recipe);
    if (state.proposal) {
        const bar = appendText(main, 'div', '', 'anomalous-rv-ai-bar is-waiting');
        bar.setAttribute('role', 'status');
        appendText(bar, 'span', t(ctx.reading.peekAi ? 'readingAiPeeking' : 'readingAiWaiting'), 'anomalous-rv-ai-words');
        const peek = button(bar, t(ctx.reading.peekAi ? 'readingAiPeekMine' : 'readingAiPeek'), 'anomalous-rv-button');
        peek.onclick = () => {
            ctx.reading.peekAi = !ctx.reading.peekAi;
            ctx.rerender();
        };
        button(bar, t('readingAiAccept'), 'anomalous-wfd-primary anomalous-rv-ai-accept').onclick = act(ctx, 'accept', 'readingAiAccepted', 'undo');
        button(bar, t('readingAiDrop'), 'anomalous-rv-button anomalous-rv-ai-drop').onclick = act(ctx, 'drop', 'readingAiDropped');
    } else if (state.by_ai) {
        const bar = appendText(main, 'div', '', 'anomalous-rv-ai-bar');
        appendText(bar, 'span', t('readingAiByAi'), 'anomalous-rv-ai-words');
        if (state.previous) button(bar, t('readingAiUndo'), 'anomalous-rv-button anomalous-rv-ai-undo').onclick = act(ctx, 'undo', 'readingAiUndone');
    }
}

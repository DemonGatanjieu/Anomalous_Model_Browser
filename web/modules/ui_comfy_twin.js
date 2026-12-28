/**
 * On the 版本 page of a card (ui_recipe_versions.js): that ComfyUI's own list has the workflow too (comfy_twins.js), whether it
 * is as the card is now, the button that opens that file, and, when it was changed in ComfyUI, what is different there and
 * the button that puts it in the card, whose present state stays among its versions.
 */

import { translate as t } from './locales.js';
import { cardName, readComfyPage } from './comfy_card.js';
import { twinsOf } from './comfy_twins.js';
import { saveToCard } from './save_back.js';
import { openFromComfy, refreshComfyFlows } from './ui_comfy_workflows.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { appendChanges } from './ui_preset_cards.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { appendText, button } from './ui_recipe_detail_dom.js';

const WORDS = { same: 'comfyTwinSame', before: 'comfyTwinBefore', apart: 'comfyTwinApart' };

async function take(ctx, row, press) {
    const name = cardName(row.name);
    if (!await anomalousConfirm(t('comfyTwinTakeConfirm', { name }), t('comfyTwinTake'), { okLabel: t('comfyTwinTake'), okClass: 'anomalous-btn-primary' })) return;
    press.disabled = true;
    try {
        const { recipe } = await readComfyPage(row.path, row.name); // as it is at this moment
        await saveToCard(ctx.filename, { metadata: recipe.params, workflow: recipe.workflow, workflowScope: 'complete' });
        await ctx.owner.refreshRecipes();
        showWorkbenchToast(t('comfyTwinTaken'));
        await ctx.showVersions();
    } catch (error) {
        console.error('[AMB] ComfyUI\'s workflow could not be put in the card:', error);
        press.disabled = false;
        await anomalousAlert(t('recipeUpdateError'));
    }
}

/** Draws them at the end of `section`; `changesTo(data)`: what is different in `data` (a card's or a page's), for appendChanges. */
export function renderTwins(section, ctx, changesTo) {
    const { owner } = ctx;
    if (!owner.comfyFlows && !ctx.comfyAsked) {
        ctx.comfyAsked = true;
        void refreshComfyFlows(owner, ctx.rerender);
    }
    for (const { row, state } of twinsOf(owner.recipeRecords, owner.comfyFlows, ctx.filename)) {
        const bar = appendText(section, 'div', '', `anomalous-ver-twin is-${state}`);
        const words = appendText(bar, 'span', t(WORDS[state], { name: cardName(row.name) }));
        words.title = row.path;
        const open = button(bar, t('comfyTwinOpen'), 'anomalous-ver-button');
        open.title = t('comfyFlowOpenTip');
        open.onclick = () => void openFromComfy(owner, row.path);
        if (state !== 'apart') continue;
        const put = button(bar, t('comfyTwinTake'), 'anomalous-ver-button');
        put.title = t('comfyTwinTakeTip');
        put.onclick = () => void take(ctx, row, put);
        const pages = ctx.comfyPages ||= new Map();
        const page = pages.get(row.path);
        if (page?.recipe) {
            const changes = changesTo(page.recipe);
            if (changes.length) appendChanges(appendText(bar, 'div', '', 'anomalous-wfd-changes'), changes);
        } else if (!page) {
            pages.set(row.path, {});
            readComfyPage(row.path, row.name).then((read) => {
                pages.set(row.path, read);
                ctx.rerender();
            }, error => console.warn('[AMB] What is different in ComfyUI could not be read:', error));
        }
    }
}

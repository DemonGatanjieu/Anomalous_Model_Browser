/**
 * A reading_view block in an AI's panel (ui_ai_panel.js): the reading page it wrote for a saved workflow,
 * saved as that workflow's page or waiting beside the one the user saved (api/reading_view_ai.py), and
 * 打开看看, the workflow's details on 阅读 (ui_recipes.js openRecipeByFilename), where the user decides.
 */

import { translate as t } from './locales.js';

export function readingViewCard(block, ctx) {
    const box = document.createElement('div');
    box.className = `anomalous-ai-panel-reading is-${block.outcome === 'waiting' ? 'waiting' : 'saved'}`;
    const words = document.createElement('p');
    words.className = 'anomalous-ai-panel-reading-words';
    words.textContent = t(block.outcome === 'waiting' ? 'aiReadingWaiting' : 'aiReadingSaved', { name: block.workflow });
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'anomalous-ai-panel-reading-open';
    open.textContent = t('aiReadingOpen');
    open.onclick = () => {
        const owner = ctx.owner;
        if (!owner?.openRecipeByFilename) return;
        owner.show?.({ page: 'recipes' });
        const opening = owner.openRecipeByFilename(block.filename); // it goes to the Workflows page at once, which forgets a state to return to
        owner.recipeReturnState = { readingMode: 'read' };
        void opening;
    };
    box.append(words, open);
    return box;
}

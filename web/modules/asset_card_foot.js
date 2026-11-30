/**
 * The foot every saved-asset card shares (the Workflows and Combos pages): one quiet button that puts
 * it on the canvas, always in the same place, and ⋯ with the rest (hand to AI, edit, export, delete).
 * A press anywhere else on the card opens its details, so neither button lets that press through.
 * Styles: 28-workflows.css (.anomalous-asset-foot).
 */

import { translate as t } from './locales.js';
import { openPopupMenu } from './ui_popup_menu.js';

function button(className, label) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.textContent = label;
    return node;
}

/**
 * `label` / `title`: the canvas button's words; `onUse(button)`: what it does; `menu()`: the ⋯ rows
 * (ui_popup_menu.js items), built when it opens.
 */
export function assetCardFoot({ label, title = '', onUse, menu }) {
    const foot = document.createElement('div');
    foot.className = 'anomalous-asset-foot';
    const use = button('anomalous-asset-use', label);
    if (title) use.title = title;
    use.onclick = (event) => {
        event.stopPropagation();
        void onUse(use);
    };
    const more = button('anomalous-asset-more', '⋯');
    more.title = t('notebookMore');
    more.setAttribute('aria-label', t('notebookMore'));
    more.setAttribute('aria-haspopup', 'menu');
    more.onclick = (event) => {
        event.stopPropagation();
        openPopupMenu(more, menu());
    };
    for (const node of [use, more]) node.addEventListener('keydown', event => event.stopPropagation());
    foot.append(use, more);
    return foot;
}

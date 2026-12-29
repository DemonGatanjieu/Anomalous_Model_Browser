/**
 * Workflows, Characters, Combos and Saves as one place: four tabs in the header, where other pages have their title.
 * All of them keep something to draw with again. Each is a page of its own (ui_recipe_catalog.js, ui_cast.js,
 * ui_notebooks.js, ui_saves_list.js); the rail has one entry for them, Workflows (ui_shell_nav.js).
 */

import { translate as t } from './locales.js';

const TABS = [['recipes', 'recipeTitle'], ['cast', 'shellCast'], ['combos', 'shellCombos'], ['saves', 'snapshotTitle']]; // page, its name's key
const TRIED = 'cast'; // still being tried out, its tab says so
export const WORKFLOW_PAGES = Object.freeze(TABS.map(([page]) => page));

/** The tabs: `root`, and `show(page)`, which marks that tab, or hides them all for another page. */
export function createWorkflowTabs(owner) {
    const root = document.createElement('div');
    root.className = 'anomalous-page-tabs';
    root.setAttribute('role', 'tablist');
    const buttons = TABS.map(([page]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'anomalous-tooltip-target';
        button.dataset.ambTooltipPos = 'bottom';
        button.dataset.page = page;
        button.setAttribute('role', 'tab');
        button.onclick = () => owner.goTo(page);
        button.append(document.createElement('span'));
        if (page === TRIED) {
            const tag = document.createElement('small');
            tag.className = 'anomalous-beta';
            tag.textContent = 'Beta';
            button.append(tag);
        }
        return button;
    });
    root.append(...buttons);
    return {
        root,
        show(page) {
            root.hidden = !WORKFLOW_PAGES.includes(page);
            TABS.forEach(([tab, key], index) => {
                buttons[index].firstChild.textContent = t(key);
                buttons[index].dataset.ambTooltip = t(`workflowTabTip_${tab}`);
                buttons[index].setAttribute('aria-selected', String(tab === page));
            });
        },
    };
}

/**
 * The models page's three views as tabs in the header, where other pages have their title: the models
 * (`owner.modelView === ''`), Tidy with how many things it found (`'tidy'`, ui_model_tidy.js) and Sources
 * (`'sources'`, ui_model_sources.js). `loadModels` says which one shows (`owner.syncModelTabs`). From a
 * model's details the first tab leads back to the cards.
 */

import { translate as t } from './locales.js';
import { showModelTidy } from './ui_model_tidy.js';
import { tidyCount } from './model_placement.js';
import { setModelGone } from './ui_model_gone.js';

const TABS = [['', 'shellTitleModels'], ['tidy', 'tidyChip'], ['sources', 'toolModelSourcesShort']]; // view, its name's key

/** The tabs: `root`, and `show(page)`, which marks the view shown, or hides them all on another page. */
export function createModelTabs(owner) {
    const root = document.createElement('div');
    root.className = 'anomalous-page-tabs';
    root.setAttribute('role', 'tablist');
    const current = () => (['tidy', 'sources'].includes(owner.modelView) ? owner.modelView : '');
    const open = {
        '': () => {
            const redraw = Boolean(owner.modelView || owner.modelGone);
            owner.modelView = '';
            setModelGone(owner, false);
            owner.goTo('models');
            if (redraw) void owner.loadModels();
        },
        tidy: () => showModelTidy(owner),
        sources: () => owner.showModelSources('library'),
    };
    const buttons = TABS.map(([view]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.view = view || 'cards';
        button.setAttribute('role', 'tab');
        button.onclick = () => open[view]();
        return button;
    });
    root.append(...buttons);

    const mark = () => TABS.forEach(([view], index) => buttons[index].setAttribute('aria-selected', String(view === current())));
    const count = document.createElement('span');
    count.className = 'anomalous-page-tab-count';
    const countTidy = async () => {
        const found = await tidyCount();
        count.textContent = found ? String(found) : '';
        count.hidden = !found;
    };
    owner.syncModelTabs = () => {
        mark();
        void countTidy();
    };
    return {
        root,
        show(page) {
            root.hidden = page !== 'models';
            TABS.forEach(([view, key], index) => {
                buttons[index].textContent = t(key);
                if (view !== 'tidy') return;
                buttons[index].title = t('tidyChipTitle');
                count.hidden ||= !count.textContent;
                buttons[index].append(count);
            });
            mark();
        },
    };
}

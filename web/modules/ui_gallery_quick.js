/**
 * 「筛选」's small panel, floating under the button so the Gallery stays in sight: shape, rating and
 * the most used prompt words. Each click filters at once and the foot counts what matches.
 * 「更多条件…」 hands over to the full window (ui_gallery_filters.js) on the same filters.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button } from './ui_filter_sheet.js';
import { openFloat } from './ui_float_pop.js';
import { chipRow, matchCount } from './ui_gallery_filters.js';
import { tagBrowser } from './ui_tag_browser.js';
import { ratings } from './media_visibility.js';

export function quickFilters(anchor, tools) {
    const scope = new AbortController();
    openFloat(anchor, (pop, close) => {
        const values = tools.get();
        const picks = {};
        for (const key of ['promptTags', 'tags']) picks[key] = new Set(values[key] || []);
        const push = () => {
            const next = { ...values };
            for (const [key, picked] of Object.entries(picks)) {
                if (picked.size) next[key] = [...picked];
                else delete next[key];
            }
            tools.apply(next);
            clear.hidden = !Object.keys(next).length;
        };
        const rows = text(pop, 'div', '', 'amb-gf-rows');
        chipRow(rows, 'shape', ['wide', 'tall', 'square'], picks, values, push);
        chipRow(rows, 'ratings', ratings, picks, values, push);
        const error = text(pop, 'small', '', 'amb-gf-error');
        error.setAttribute('role', 'alert');
        tagBrowser({ signal: scope.signal, error }, picks, { parent: pop, quick: true, onPick: push });
        const foot = text(pop, 'div', '', 'amb-gf-line amb-gf-quick-foot');
        matchCount(foot, tools, scope.signal);
        const clear = button(foot, t('gfClear'), () => {
            tools.apply({});
            close();
        }, 'amb-gf-right amb-gf-quiet');
        clear.hidden = !Object.keys(values).length;
        button(foot, t('gfMoreOpen'), () => {
            close();
            tools.full();
        }, 'amb-gf-more-open');
    }, { className: 'amb-gf-quick', role: 'dialog', label: t('gfTitle'), onClose: () => scope.abort() });
}

/**
 * The list of missing node types, each with a way into ComfyUI-Manager (ui_pack_usage.js openManager: the
 * name searched and copied). On a template's details and on Model Check.
 */

import { translate as t } from './locales.js';
import { findManager, openManager } from './ui_pack_usage.js';
import { button, el } from './ui_dom.js';

/** `owner.close()` makes room for the Manager's window; `say(text)` tells that there is no Manager. */
export function missingNodesList(types, owner, say) {
    const list = el('ul', 'anomalous-tpl-lacks');
    for (const type of types) {
        const row = el('li', 'anomalous-tpl-lack');
        const find = button('anomalous-tpl-lack-action', t('tplFindNode'), async () => {
            find.disabled = true;
            const manager = await findManager().catch(() => null);
            find.disabled = false;
            if (!manager) {
                try {
                    await navigator.clipboard?.writeText(type);
                } catch (_) { /* no clipboard here: the name is on the page */ }
                say(t('tplNoManager', { name: type }));
                return;
            }
            void openManager(owner, { name: type });
        });
        find.title = t('tplFindNodeHint');
        row.append(el('code', 'anomalous-tpl-lack-name', type), find);
        list.append(row);
    }
    return list;
}

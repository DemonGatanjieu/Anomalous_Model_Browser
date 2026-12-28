/**
 * What heads a combo's editor: its name in the page's bar, renamed in place.
 */

import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';

/** Fills `host` with `notebook`'s name: Enter or leaving keeps a new one, Esc puts the old one back; `renamed()` hears a change. */
export function drawComboTitle(ctx, host, notebook, renamed = null) {
    const name = el('h2', 'amb-combo-title-name', notebook.name);
    name.title = t('comboRenameHint');
    const renameButton = button('anomalous-node-btn', t('comboRename'), () => rename());
    const rename = () => {
        if (host.querySelector('input')) return;
        const input = el('input', 'amb-combo-title-input');
        input.value = notebook.name;
        input.maxLength = 100;
        input.setAttribute('aria-label', t('comboRenameAsk'));
        let done = false;
        const finish = async (keep) => {
            if (done) return;
            done = true;
            const wanted = input.value.trim().slice(0, 100);
            input.replaceWith(name);
            renameButton.hidden = false;
            if (!keep || !wanted || wanted === notebook.name) return;
            const before = notebook.name;
            // In place: the editor below holds this same data object.
            const named = (value) => {
                notebook.name = value;
                notebook.data.name = value;
                name.textContent = value;
                renamed?.();
            };
            named(wanted);
            if (!await ctx.saveCurrentNotebook(notebook)) named(before);
        };
        input.onkeydown = (event) => {
            event.stopPropagation();
            if (event.key === 'Enter' && !event.isComposing) void finish(true);
            if (event.key === 'Escape') void finish(false);
        };
        input.onblur = () => void finish(true);
        name.replaceWith(input);
        renameButton.hidden = true;
        input.focus();
        input.select();
    };
    name.onclick = rename;
    host.replaceChildren(name, renameButton);
}

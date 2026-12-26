/**
 * What heads a combo's editor: its name in the page's bar, renamed in place, and, for a combo kept from an output
 * picture, that picture as the first card (press: large; its parameters in the gallery's workbench).
 */

import { translate as t } from './locales.js';
import { comboCard } from './ui_combo_card.js';
import { fillCover } from './ui_combo_recipe.js';
import { outputImageUrl } from './ui_recipe_media.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { button, el } from './ui_dom.js';

/** Fills `host` with `notebook`'s name: Enter or leaving keeps a new one, Esc puts the old one back. */
export function drawComboTitle(ctx, host, notebook) {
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

/** The picture `data` was kept from, null when it was not. */
export function sourceCard(ctx, data) {
    const image = data.source_image?.filename ? { ...data.source_image, type: 'output' } : null;
    if (!image) return null;
    const url = outputImageUrl(image);
    let asking = false;
    const inspect = async () => {
        if (asking) return;
        asking = true;
        try {
            const response = await fetch(url, { method: 'HEAD', cache: 'no-store' });
            if (response.status === 404) return showWorkbenchToast(t('comboSourceMissing'));
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const { showImageWorkbench } = await import('./ui_gallery_detail.js');
            if (card.isConnected && card.getClientRects().length) await showImageWorkbench(ctx, image, url);
        } catch (error) {
            console.warn('[AMB] Could not open the combo source:', error);
            showWorkbenchToast(t('comboSourceRetry'));
        } finally {
            asking = false;
        }
    };
    const card = comboCard({
        label: t('comboSource'), name: el('span', 'amb-combo-item-name', t('comboFromImage')),
        cover: thumb => fillCover(thumb, '', image),
        actions: [{ label: t('comboSourceParams'), run: () => void inspect() }],
        onPress: () => ctx.showGalleryViewer?.(url),
    });
    card.classList.add('is-source');
    card.title = t('comboFromImageOpen');
    return card;
}

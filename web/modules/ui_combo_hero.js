/** Combo recipe heading with the source image, in-place rename and a summary of the saved ingredients. */

import { translate as t } from './locales.js';
import { fillCover, structureFacts, ingredientName, modelPath } from './ui_combo_recipe.js';
import { outputImageUrl } from './ui_recipe_media.js';
import { STRUCTURED } from './combo_slots.js';
import { structuredComboMeta } from './ui_combo_structure.js';
import { UNLABELED_BASE_MODEL } from './notebook_canvas.js';
import { button, el } from './ui_dom.js';

/** The head for `notebook` ({ filename, name, data }); `ctx` is the browser. */
export function createComboHero(ctx, notebook) {
    const data = notebook.data || {};
    const hero = el('header', 'anomalous-combo-hero');
    const image = data.source_image?.filename ? data.source_image : null;

    const pictureBox = el('div', 'anomalous-combo-hero-picture');
    const frame = image ? button('anomalous-combo-hero-frame is-image', undefined, () => openImage()) : el('div', 'anomalous-combo-hero-frame');
    if (image) frame.title = t('comboFromImageOpen');
    const source = image && { ...image, type: 'output' };
    const url = outputImageUrl(source);
    const openImage = () => ctx.showGalleryViewer?.(url);
    const drawPicture = () => {
        const src = data.kind === STRUCTURED ? structuredComboMeta(data).cover : data.mainModel?.preview_url;
        frame.replaceChildren();
        pictureBox.hidden = !src && !image;
        if (src || image) fillCover(frame, src, image);
    };
    pictureBox.append(frame);
    if (image) {
        const status = el('span', 'amb-combo-source-status');
        status.setAttribute('role', 'status');
        const inspect = button('anomalous-combo-hero-view', t('comboSourceParams'), async () => {
            if (inspect.getAttribute('aria-busy') === 'true') return;
            inspect.setAttribute('aria-busy', 'true');
            status.textContent = '';
            try {
                const response = await fetch(url, { method: 'HEAD', cache: 'no-store' });
                if (response.status === 404) {
                    status.textContent = t('comboSourceMissing');
                    return;
                }
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const { showImageWorkbench } = await import('./ui_gallery_detail.js');
                if (!inspect.isConnected || !inspect.getClientRects().length) return;
                inspect.focus({ preventScroll: true });
                await showImageWorkbench(ctx, source, url);
            } catch (error) {
                console.warn('[AMB] Could not open the combo source:', error);
                status.textContent = t('comboSourceRetry');
            } finally {
                inspect.removeAttribute('aria-busy');
            }
        });
        pictureBox.append(inspect, status);
    }

    const info = el('div', 'anomalous-combo-hero-info');
    const eyebrow = el('span', 'anomalous-combo-hero-eyebrow', image ? t('comboEyebrowKept') : t('comboEyebrow'));
    const nameRow = el('div', 'anomalous-combo-hero-name-row');
    const name = el('h2', 'anomalous-combo-hero-name', notebook.name);
    name.title = t('comboRenameHint');
    const renameButton = button('anomalous-combo-hero-rename', `✎ ${t('comboRename')}`, () => rename());
    // In place, as a workflow's name: Enter or leaving keeps it, Esc puts the old one back.
    const rename = () => {
        if (nameRow.querySelector('input')) return;
        const input = el('input', 'anomalous-combo-hero-name-input');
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
                data.name = value;
                name.textContent = value;
            };
            named(wanted);
            if (!await ctx.saveCurrentNotebook()) named(before);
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
    name.onclick = () => rename();
    nameRow.append(name, renameButton);

    const composition = el('div', 'amb-combo-composition');
    const drawComposition = () => {
        composition.replaceChildren();
        if (data.kind === STRUCTURED) composition.textContent = structureFacts(data.structure);
        else {
            const model = data.mainModel;
            if (model) composition.append(ingredientName(modelPath(model), model.type, model.metadata));
            const facts = [data.baseModel === UNLABELED_BASE_MODEL ? t('notebookUnlabeledBase') : data.baseModel,
                data.loras?.length && t('comboLoraCount', { count: data.loras.length })].filter(Boolean);
            if (facts.length) composition.append(el('span', '', facts.join(' · ')));
            if (!model && !facts.length) composition.textContent = t('comboGroupPrompts');
        }
    };
    info.append(eyebrow, nameRow, composition);
    hero.append(pictureBox, info);
    // The models part below calls this after each change.
    ctx.updateNotebookModelsSummary = () => {
        drawComposition();
        if (!image) drawPicture();
    };
    drawPicture();
    drawComposition();
    return hero;
}

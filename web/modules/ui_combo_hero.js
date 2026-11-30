/**
 * The head of a combo's editor (ui_notebook_editor.js, and the node-structure combos of
 * ui_combo_structure.js): its picture (the output image it was kept from, with See the
 * picture; else its main model's cover), its name with a Rename button (a click on the name
 * renames too, in place: Enter or leaving keeps it, Esc puts the old name back; saved at once),
 * and what it holds as small chips (base model, main model, LoRAs; a structure's models). Put on
 * canvas and ⋯ sit in the bar above (ui_notebooks.js), where a workflow's details have them.
 * Every change in the editor saves itself, so there is no Save button.
 */

import { translate as t } from './locales.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { outputImageUrl } from './ui_recipe_media.js';
import { STRUCTURED } from './combo_slots.js';
import { structuredComboMeta } from './ui_combo_structure.js';
import { UNLABELED_BASE_MODEL } from './notebook_canvas.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** A model's name as its card shows it. */
export const comboModelName = model => String(model?.metadata?.custom_name || '').trim()
    || String(model?.filename || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');

/** A model's cover at card size ('' without one; a video's still frame). */
export function comboModelCover(model) {
    const url = model?.preview_url;
    if (!url) return '';
    return `${url}${url.includes('?') ? '&' : '?'}${/\.(mp4|webm)(?:&|$)/i.test(url) ? 'variant=poster' : 'variant=card'}`;
}

/** The chips: what the combo holds. */
function chipsOf(data) {
    if (data.kind === STRUCTURED) {
        const meta = structuredComboMeta(data);
        return [[meta.meta, ''], [meta.hint, 'is-warn']].filter(([text]) => text);
    }
    const base = data.baseModel === UNLABELED_BASE_MODEL ? t('notebookUnlabeledBase') : data.baseModel;
    const loras = (data.loras || []).length;
    return [
        [base, 'is-base'],
        [data.mainModel ? comboModelName(data.mainModel) : t('comboNoMainModel'), data.mainModel ? '' : 'is-warn'],
        [loras ? t('comboLoraCount', { count: loras }) : t('comboNoLora'), ''],
    ].filter(([text]) => text);
}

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
        const src = image ? outputThumbnail(image)
            : data.kind === STRUCTURED ? structuredComboMeta(data).cover : comboModelCover(data.mainModel);
        frame.replaceChildren();
        if (!src) {
            frame.append(el('span', 'anomalous-combo-hero-empty', '🧩'));
            return;
        }
        const img = el('img');
        img.alt = '';
        img.src = src;
        img.onerror = () => frame.replaceChildren(el('span', 'anomalous-combo-hero-empty', '🧩'));
        frame.append(img);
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

    const chips = el('div', 'anomalous-combo-hero-chips');
    const drawChips = () => chips.replaceChildren(...chipsOf(data).map(([text, kind]) => el('span', `anomalous-combo-hero-chip ${kind}`.trim(), text)));

    info.append(eyebrow, nameRow, chips);
    hero.append(pictureBox, info);
    // The models part below calls this after each change.
    ctx.updateNotebookModelsSummary = () => {
        drawChips();
        if (!image) drawPicture();
    };
    drawPicture();
    drawChips();
    return hero;
}

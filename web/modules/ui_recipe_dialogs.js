/** The window a workflow's card is saved in (ui_recipe_save_dialog.js) and changed in (ui_recipe_edit.js): its cover at the left, its name, tags and notes at the right, Cancel and the one main button always in view. */

import { translate as t } from "./locales.js";
import { appendText } from "./ui_recipe_detail_dom.js";


export function formatRecipeText(key, values = {}) {
    return Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), t(key));
}

function field(parent, label, tag, { value, most, placeholder = '' }) {
    const box = appendText(parent, 'label', '', 'anomalous-wfs-field');
    appendText(box, 'span', label, 'anomalous-wfs-label');
    const control = document.createElement(tag);
    if (tag === 'input') control.type = 'text';
    control.className = tag === 'input' ? 'anomalous-nb-select' : 'anomalous-nb-textarea';
    control.maxLength = most;
    control.placeholder = placeholder;
    control.value = value;
    box.appendChild(control);
    return control;
}

/**
 * Opens it on `values` { name, tags, notes }; `cover(parent)` draws the left side, `more(parent)` what goes under the notes.
 * Resolves the details { name, tags, notes }, or null when it was left. `save(details)`: done while the window stands, so a
 * failure is said in it and nothing typed is lost.
 */
export function cardWindow(owner, { title, hint = '', ok, values = {}, cover, more = null, save = null }) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'anomalous-recipe-dialog-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', title);
        const dialog = appendText(overlay, 'div', '', 'anomalous-recipe-dialog anomalous-wfs-dialog');

        const head = appendText(dialog, 'div', '', 'anomalous-wfs-head');
        const titles = appendText(head, 'div', '', 'anomalous-wfs-titles');
        appendText(titles, 'h3', title);
        if (hint) appendText(titles, 'p', hint, 'anomalous-wfs-hint');
        const shut = appendText(head, 'button', '×', 'anomalous-wfs-close');
        shut.type = 'button';
        shut.setAttribute('aria-label', t('recipeCancel'));

        const body = appendText(dialog, 'div', '', 'anomalous-wfs-body');
        cover(body);
        const fields = appendText(body, 'div', '', 'anomalous-wfs-fields');
        const name = field(fields, t('recipeName'), 'input', { value: values.name || '', most: 120 });
        const tags = field(fields, t('recipeTags'), 'input', { value: Array.isArray(values.tags) ? values.tags.join(', ') : '', most: 300, placeholder: t('recipeTagsHint') });
        const notes = field(fields, t('recipeNotes'), 'textarea', { value: values.notes || '', most: 3000, placeholder: t('recipeNotesHint') });
        more?.(fields);

        const foot = appendText(dialog, 'div', '', 'anomalous-wfs-foot');
        const error = appendText(foot, 'div', '', 'anomalous-recipe-dialog-error');
        error.setAttribute('role', 'alert');
        const cancel = appendText(foot, 'button', t('recipeCancel'), 'anomalous-wfs-cancel');
        const main = appendText(foot, 'button', ok, 'anomalous-btn-primary');
        cancel.type = 'button';
        main.type = 'button';

        const close = (value) => {
            if (dialog.inert) return; // being saved
            overlay.remove();
            resolve(value);
        };
        const submit = async () => {
            if (dialog.inert) return;
            const details = {
                name: name.value.trim(),
                tags: [...new Set(tags.value.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20),
                notes: notes.value.trim(),
            };
            error.textContent = '';
            if (!details.name) {
                error.textContent = t('recipeNameRequired');
                name.focus();
                return;
            }
            dialog.inert = true;
            try {
                await save?.(details);
            } catch (problem) {
                console.error('Could not save the workflow\'s details:', problem);
                error.textContent = t('recipeUpdateError');
                return;
            } finally {
                dialog.inert = false;
            }
            close(details);
        };
        shut.onclick = () => close(null);
        cancel.onclick = () => close(null);
        main.onclick = submit;
        overlay.onclick = (event) => {
            if (event.target === overlay) close(null);
        };
        overlay.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                close(null);
            } else if (event.key === 'Enter' && event.target === name && !event.isComposing) {
                submit();
            }
        });
        // on the Workflows page over it, from the bar under the canvas over the canvas
        const page = owner.nbPanel?.offsetParent ? owner.nbPanel : document.body;
        overlay.classList.toggle('is-over-canvas', page === document.body);
        page.appendChild(overlay);
        name.focus();
        name.select();
    });
}

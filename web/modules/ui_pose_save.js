/** Name a new editable pose or a PNG copy. The server enforces create-only saves. */
import { translate as t } from './locales.js';
import { newPoseName, savePose } from './pose_library.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function failure(error) {
    if (error.status === 400) return t('poseSaveBadPicture');
    if (error.status === 403) return /sandbox/i.test(`${error.reason} ${error.message}`) ? t('poseSandbox') : t('poseLocalOnly');
    return t('poseSaveFailed', { error: error.message });
}

/** The form; `onSaved(pose)` with the new library entry, `onCancel()` when given up. */
export function poseSaveForm({ title, source, onSaved, onCancel }) {
    const form = el('form', 'anomalous-pose-save');
    const label = el('label', 'anomalous-pose-save-field');
    const input = el('input', 'anomalous-pose-save-name');
    Object.assign(input, { type: 'text', value: title || '', maxLength: 60, required: true, spellcheck: false });
    label.append(el('span', '', t('poseSaveName')), input);
    const note = el('p', 'anomalous-pose-note');
    note.setAttribute('role', 'status');
    const save = el('button', 'anomalous-pose-apply', t('poseSave'));
    save.type = 'submit';
    const cancel = el('button', 'anomalous-pose-secondary', t('dialogCancel'));
    cancel.type = 'button';
    cancel.onclick = () => onCancel();
    const buttons = el('div', 'anomalous-pose-save-buttons');
    buttons.append(cancel, save);
    form.append(label, buttons, note);
    form.onsubmit = async (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        save.disabled = true;
        note.className = 'anomalous-pose-note';
        note.textContent = t('poseSaving');
        try {
            const picture = await source();
            const saved = await savePose({ name: newPoseName(), ...picture, title: { zh: name, en: name } });
            onSaved(saved);
        } catch (error) {
            note.className = 'anomalous-pose-note is-bad';
            note.textContent = failure(error);
            save.disabled = false;
        }
    };
    return form;
}

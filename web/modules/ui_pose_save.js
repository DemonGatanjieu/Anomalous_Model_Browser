/** Name a new editable pose, a PNG copy or a depth map. The server enforces create-only saves. */
import { translate as t } from './locales.js';
import { aiWindow } from './ui_ai_connect.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { newPoseName, savePose } from './pose_library.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text);
    return node;
}

function failure(error) {
    if (error.status === 400 || error.message === 'poseSaveBadPicture') return t('poseSaveBadPicture');
    if (error.status === 403) return /sandbox/i.test(`${error.reason} ${error.message}`) ? t('poseSandbox') : t('poseLocalOnly');
    return t('poseSaveFailed', { error: error.message });
}

/** The form; `source()` gives what to save, `onSaved(pose)` hears the new library entry, `onCancel()` when given up. */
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
        if (!name || save.disabled) return;
        cancel.disabled = save.disabled = true;
        note.className = 'anomalous-pose-note';
        note.textContent = t('poseSaving');
        try {
            const picture = await source();
            const saved = await savePose({ name: newPoseName(picture.kind), ...picture, title: { zh: name, en: name } });
            onSaved(saved);
        } catch (error) {
            note.className = 'anomalous-pose-note is-bad';
            note.textContent = failure(error);
            cancel.disabled = save.disabled = false;
        }
    };
    return form;
}

/** Explicit local action for an existing PNG. Only copy its pixels and a new title. */
export async function collectPose(image, type = 'input') {
    const raw = image.replace(/ \[(input|output|temp)\]$/, (_, kind) => { type = kind; return ''; });
    const title = raw.split(/[\\/]/).pop().replace(/\.png$/i, '').slice(0,60);
    try {
        await savePose({ name:newPoseName(), image:raw, type, from:{type, image:raw}, title:{zh:title, en:title} });
        showWorkbenchToast(t('poseCollected'));
    } catch (error) {
        showWorkbenchToast(failure(error));
    }
}

/** A local preview only. The waiting server creates the copy after explicit acceptance. */
export function confirmPoseCopy({title, preview}) {
    return new Promise(resolve => {
        const body = el('div', 'anomalous-pose-save');
        const image = el('img', 'anomalous-pose-confirm');
        image.src = 'data:image/png;base64,' + preview;
        image.alt = title;
        const controls = el('div', 'anomalous-pose-save-buttons');
        const cancel = el('button', 'anomalous-pose-secondary', t('dialogCancel'));
        const accept = el('button', 'anomalous-pose-apply', t('poseSaveCopy'));
        controls.append(cancel, accept);
        body.append(image, el('strong', 'anomalous-pose-side-title', title), controls);
        let approved = false;
        const close = aiWindow(t('aiTool_pose_save'), body, () => {
            clearTimeout(timer);
            resolve(approved);
        });
        const timer = setTimeout(close, 52000);
        cancel.onclick = close;
        accept.onclick = () => { approved = true; close(); };
        cancel.focus();
    });
}

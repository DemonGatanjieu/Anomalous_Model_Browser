/**
 * What the pose editor's top row says and does about saving: the pose's name, to be typed over in place, whether the change on the
 * stage is saved, and one button that saves it (Ctrl+S does too). One of the user's own has a second, for a copy.
 */
import { icon } from './ui_ai_icons.js';
import { button, el } from './ui_dom.js';

/** `onName(name)` while it is typed; `onSave(copy)`; `done()`: the keys go back to the stage. */
export function keepRow({ t, onName, onSave, done }) {
    const name = el('input', 'anomalous-pose-editor-name');
    Object.assign(name, { type: 'text', maxLength: 60, spellcheck: false, title: t('poseNameTip') });
    name.setAttribute('aria-label', t('poseSaveName'));
    name.oninput = () => onName(name.value);
    name.onkeydown = event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        done();
    };
    const state = el('span', 'anomalous-pose-badge');
    const heading = el('div', 'anomalous-pose-editor-heading');
    heading.append(name, state);
    const copy = button('anomalous-pose-quiet', t('poseKeepCopy'), () => onSave(true), t('poseKeepCopyTip'));
    const save = button('', undefined, () => onSave(false));
    const word = el('span');
    save.append(icon('check', 16), word);
    const saves = el('div', 'anomalous-pose-editor-saves');
    saves.append(copy, save);
    return {
        heading, saves,
        /** `own`: a save goes into the pose itself, else it makes the user one; of a `picture`, always one more. `changed`: there is something to save. */
        draw({ title, desc, own, picture, changed }) {
            if (name !== document.activeElement) name.value = title;
            state.title = desc;
            state.hidden = !own && !changed;
            state.className = 'anomalous-pose-badge ' + (changed ? 'is-draft' : 'is-kept');
            state.textContent = t(changed ? 'poseDraft' : 'poseSaved');
            copy.hidden = !own;
            save.className = changed ? 'anomalous-pose-primary' : 'anomalous-pose-secondary';
            save.disabled = own && !changed;
            word.textContent = t(own ? 'poseSave' : picture ? 'poseSaveNew' : 'poseSaveMine');
            save.title = t(own ? 'poseSaveTip' : 'poseSaveMineTip');
        },
    };
}

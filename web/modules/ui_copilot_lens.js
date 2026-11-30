/**
 * The AI view of the co-pilot (ui_copilot.js): the lock in its head turns the whole conversation into
 * what the AI got, instead of a report in another window. Sealed words, hidden model names and hidden
 * pictures show as the tokens the AI saw ([P1], [M1], [img1]) and as grey blocks, the rest as written
 * (ai_privacy_view.js maskTextForView). Over the conversation a bar says where privacy stands, switches
 * it, and opens the item-by-item settings (Privacy Overview, ui_ai_privacy_overview.js: which model or
 * prompt piece goes to the AI as written) so no control is lost. The head's privacy button says where
 * privacy stands in words (a lock and "Privacy on", a shield and "Privacy off"); pressed, a menu turns it
 * on or off, previews the task as the AI sees it, and opens the item-by-item settings.
 */

import { translate as t } from './locales.js';
import { buildPrivacyOverview, matchingTokenFor, maskTextForView } from './ai_privacy_view.js';
import { icon } from './ui_ai_icons.js';
import { openTaskPrivacy, setPrivacy } from './ui_ai_privacy.js';
import { openPopupMenu } from './ui_popup_menu.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

let versions = 0;

/** The head's privacy button for `task` (hidden without one): its state in words, lit while the AI view is on. */
export function drawPrivacyButton(node, task, lensOn) {
    const on = task?.private === true;
    node.hidden = !task;
    node.classList.toggle('is-private', on);
    node.classList.toggle('is-lens', Boolean(lensOn));
    const label = t(on ? 'copilotPrivacyOn' : 'copilotPrivacyOff');
    node.replaceChildren(icon(on ? 'lock' : 'shield', 15), el('span', 'anomalous-copilot-privacy-label', label));
    node.title = t('copilotPrivacyMenuTitle');
    node.setAttribute('aria-label', `${label} · ${node.title}`);
    node.setAttribute('aria-haspopup', 'menu');
}

/** The privacy button's menu: on or off (with what that means), preview as the AI sees it, the fine settings. */
export function openPrivacyMenu(anchor, task, { lensOn, setLens, changed }) {
    const on = task.private === true;
    openPopupMenu(anchor, [
        { label: t(on ? 'copilotPrivacyTurnOff' : 'copilotPrivacyTurnOn'), note: t(on ? 'copilotLensPrivate' : 'copilotLensOpen'),
            run: () => void setPrivacy(task, !on, changed) },
        { label: t(lensOn ? 'copilotLensLeave' : 'copilotLensPreview'), run: () => setLens(!lensOn) },
        { label: t('copilotLensFine'), run: () => void openTaskPrivacy(task, changed) },
    ]);
}

/** What the stream needs to draw `task` as its AI saw it: `words(text, step)` and `pictureToken(image)` ('' when the AI saw it). */
export function makeLens(task) {
    const sealed = task?.sealed && typeof task.sealed === 'object' ? task.sealed : {};
    const opts = {
        hideModels: task?.privacy_models !== false,
        publicModels: Array.isArray(task?.public_models) ? task.public_models : [],
        privateModels: Array.isArray(task?.private_models) ? task.private_models : [],
    };
    const isPrivate = task?.private === true;
    return {
        version: ++versions,
        words: (text, step = null) => (isPrivate ? maskTextForView(String(text || ''), sealed, step?.sealed_parts || null, opts).preview : String(text || '')),
        pictureToken: (image) => {
            if (!isPrivate || !image?.filename) return '';
            const path = [image.subfolder, image.filename].filter(Boolean).join('/');
            return matchingTokenFor(path, sealed, '[img') || matchingTokenFor(image.filename, sealed, '[img') || '[img]';
        },
    };
}

/** The bar over the conversation while the AI view is on: where privacy stands, its switch, the fine settings, and leave. */
export function lensBar(task, { changed, leave }) {
    const bar = el('div', `anomalous-copilot-lens${task.private === true ? ' is-private' : ''}`);
    const head = el('div', 'anomalous-copilot-lens-head');
    head.append(icon(task.private === true ? 'lock' : 'eye', 15), el('span', 'anomalous-copilot-lens-title', t('copilotLensTitle')),
        button('anomalous-copilot-lens-leave', t('copilotLensLeave'), leave));
    const say = el('div', 'anomalous-copilot-lens-say', t(task.private === true ? 'copilotLensPrivate' : 'copilotLensOpen'));
    const actions = el('div', 'anomalous-copilot-lens-actions');
    actions.append(
        button(`anomalous-copilot-lens-switch${task.private === true ? ' is-on' : ''}`, t(task.private === true ? 'copilotPrivacyTurnOff' : 'copilotPrivacyTurnOn'),
            () => setPrivacy(task, task.private !== true, changed)),
        button('anomalous-copilot-lens-fine', t('copilotLensFine'), () => openTaskPrivacy(task, changed)),
    );
    bar.append(head, say);
    const { hidden } = buildPrivacyOverview(task); // how much is kept back, at a glance (the table is one press away)
    if (task.private === true && hidden.total > 0) {
        bar.append(el('div', 'anomalous-copilot-lens-count', t('copilotLensHidden', { prompts: hidden.prompts.length, models: hidden.models.length, pictures: hidden.pictures.length })));
    }
    bar.append(actions);
    return bar;
}

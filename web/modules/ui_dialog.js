import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';

let rehearsalDialogs = null;

/** Associate transient workbench windows with the rehearsal that opened them. */
export function holdRehearsalDialogs(scope, isWorkbenchSurface) {
    const owner = { scope, isWorkbenchSurface };
    rehearsalDialogs = owner;
    scope.onDispose(() => {
        if (rehearsalDialogs === owner) rehearsalDialogs = null;
    });
}

export function trackRehearsalDialog(close) {
    return rehearsalSurfaceScope()?.onDispose(close) || (() => {});
}

export function rehearsalSurfaceScope() {
    return rehearsalDialogs?.isWorkbenchSurface() ? rehearsalDialogs.scope : null;
}

/** Puts `text` on the clipboard; also on a page served over plain http, where only the old way works. */
export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.append(area);
        area.select();
        const done = document.execCommand('copy');
        area.remove();
        return done;
    }
}

/** A line to copy (a command), shown as typed, with a Copy button beside it; when the browser
 * refuses the clipboard, the line is selected for Ctrl+C. */
function copyLine(text) {
    const row = el('div', 'anomalous-ask-copy');
    const line = el('code', '', text);
    const copy = button('anomalous-btn-ghost', t('copy'), async () => {
        if (await copyText(text)) {
            copy.textContent = t('copied');
            return;
        }
        getSelection().selectAllChildren(line);
        copy.textContent = t('dialogCopySelected');
    });
    row.append(line, copy);
    return row;
}

/**
 * The one window the three below ask with: `message` under `title`, `body` (elements) under it, `buttons` as
 * [class, words, what pressing it answers (a function: what it returns)]. Esc, and the end of the rehearsal that
 * opened it, answer null. `modal`: over a page's own top layer. `focus`: which button takes the focus.
 */
function ask(message, title, { body = [], buttons, modal = false, focus = 0 }) {
    return new Promise((resolve) => {
        const overlay = el(modal ? 'dialog' : 'div', 'anomalous-dialog-overlay');
        const finish = (answer) => {
            untrack();
            overlay.remove();
            resolve(answer);
        };
        const untrack = trackRehearsalDialog(() => finish(null));
        const pressed = buttons.map(([className, words, answer]) => button(className, words, () => finish(typeof answer === 'function' ? answer() : answer)));
        const foot = el('div', 'anomalous-ask-foot');
        foot.append(...pressed);
        const box = el('div', 'anomalous-ask-box');
        box.append(el('h3', '', title), el('p', '', message), ...body, foot);
        overlay.append(box);
        overlay.onkeydown = (event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            event.preventDefault();
            finish(null);
        };
        document.body.append(overlay);
        if (modal) {
            overlay.oncancel = (event) => { event.preventDefault(); finish(null); };
            overlay.showModal();
        }
        pressed[focus].focus();
    });
}

/** `options.copy`: a line to copy, shown under the message. */
export function anomalousAlert(message, title = 'Anomalous', options = {}) {
    return ask(message, title, { body: options.copy ? [copyLine(options.copy)] : [], buttons: [['anomalous-btn-primary', t('dialogOk')]] });
}

/** true, false (`options.noLabel`: a third button that says no rather than cancel) or null. Most confirmations delete or replace: a red button unless `okClass`. */
export function anomalousConfirm(message, title = 'Anomalous', options = {}) {
    return ask(message, title, { modal: options.modal, buttons: [
        ['anomalous-btn-ghost', options.cancelLabel || t('dialogCancel'), null],
        ...(options.noLabel ? [['anomalous-btn-ghost', options.noLabel, false]] : []),
        [options.okClass || 'anomalous-btn-danger', options.okLabel || t('dialogOk'), true],
    ] });
}

/** What was typed, trimmed, or null. Enter answers; in a `multiline` box Ctrl+Enter does. */
export function anomalousPrompt(message, defaultValue = '', title = 'Anomalous', options = {}) {
    const input = el(options.multiline ? 'textarea' : 'input', 'anomalous-ask-input');
    if (options.multiline) input.rows = options.rows || 6;
    else input.type = 'text';
    input.value = defaultValue;
    input.maxLength = options.maxLength || 200;
    const answer = ask(message, title, { body: [input], focus: 1, buttons: [
        ['anomalous-btn-ghost', t('dialogCancel'), null],
        ['anomalous-btn-primary', t('dialogOk'), () => input.value.trim()],
    ] });
    input.onkeydown = (event) => {
        if (event.key !== 'Enter' || options.multiline && !event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        input.closest('.anomalous-dialog-overlay').querySelector('.anomalous-btn-primary').click();
    };
    setTimeout(() => {
        if (!input.isConnected) return;
        input.focus();
        input.select();
    }, 50);
    return answer;
}

/** Native top layer shared by Gallery filters, card picker, rules and tag lists. */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { createViewScope } from './ui_lifecycle.js';

export function button(parent, title, onClick, cls = '') {
    const node = text(parent, 'button', title, 'amb-gf-btn ' + cls);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

export function sheet(title) {
    const scope = createViewScope();
    const dialog = text(document.body, 'dialog', '', 'amb-gf-dialog');
    dialog.setAttribute('aria-label', title);
    const head = text(dialog, 'div', '', 'amb-gf-line');
    text(head, 'strong', title);
    const cancel = button(head, '×', () => dialog.close(), 'amb-gf-right');
    cancel.setAttribute('aria-label', t('gfCancel'));
    const body = text(dialog, 'div', '', 'amb-gf-body');
    const foot = text(dialog, 'div', '', 'amb-gf-line amb-gf-foot');
    const error = text(foot, 'span', '', 'amb-gf-error');
    error.setAttribute('role', 'alert');
    scope.listen(dialog, 'close', () => { scope.dispose(); dialog.remove(); });
    scope.listen(dialog, 'keydown', event => event.stopPropagation());
    scope.listen(dialog, 'click', e => {
        if (e.target === dialog) {
            const r = dialog.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
        }
    });
    return { dialog, body, foot, error, signal: scope.signal };
}

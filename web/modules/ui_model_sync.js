/**
 * Saving Model Check's fixes into saved workflows (model_check_sync.js keeps what was put in on the canvas).
 * A quiet bar on the Model Check page (and a button on the canvas bar after a put-back, ui_doctor_banner.js)
 * says how many were put in and offers "Sync to saved workflows…"; nothing is asked after each fix. The
 * window lists the card the canvas came from, ticked, and every other card naming the same old file,
 * unticked; a card whose recorded fingerprint for the old file differs from the file put in is left out
 * (another file of the same name). Each ticked card is fixed by the backend (workflow_model_fix.fixCard),
 * its old state kept in its version history first. A native modal dialog on document.body; its list is
 * its only scroll box.
 */

import { translate as t } from './locales.js';
import { localModelRecord } from './model_check.js';
import { forgetFixes, pendingFixes, sourceCard } from './model_check_sync.js';
import { cardsUsing, fileName, fixCard } from './workflow_model_fix.js';
import { paintModelName } from './ui_model_name_switch.js';
import { createViewScope } from './ui_lifecycle.js';

function el(parent, tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    parent?.appendChild(node);
    return node;
}

function action(parent, label, className, run) {
    const node = el(parent, 'button', className, label);
    node.type = 'button';
    node.onclick = run;
    return node;
}

/** The hash of the file a fix put in, when this computer knows it. */
const hashOf = value => String(localModelRecord(value)?.hash || '').toLowerCase();

/** Whether card `card` may take the fixes: no recorded fingerprint of an old file differing from the file put in. */
function conflicts(card, fixes) {
    return card.values.filter(({ value, sha256 }) => {
        const fix = fixes.find(item => item.from === value);
        const put = fix && hashOf(fix.to);
        return Boolean(sha256 && put && sha256.toLowerCase() !== put);
    });
}

/** "old → new" for the fixes card `card` takes, names by AMB's names. */
function swaps(parent, card, fixes) {
    const list = el(parent, 'ul', 'anomalous-msync-swaps');
    for (const { value } of card.values) {
        const fix = fixes.find(item => item.from === value);
        if (!fix) continue;
        const line = el(list, 'li');
        el(line, 's', '', fileName(value)).title = value;
        line.append(' → ');
        paintModelName(el(line, 'strong', '', fileName(fix.to)), fix.to);
    }
}

/** Opens the window for the pending fixes; `onDone()` after it closes having synced. */
export async function openSyncDialog(owner, onDone = () => {}) {
    const fixes = pendingFixes();
    if (!fixes.length) return;
    const scope = createViewScope();
    const dialog = el(null, 'dialog', 'anomalous-mfix anomalous-msync');
    dialog.setAttribute('aria-labelledby', 'anomalous-msync-title');
    let synced = false;
    const close = () => {
        scope.dispose();
        if (dialog.open) dialog.close();
        dialog.remove();
        if (synced) onDone();
    };
    scope.listen(dialog, 'close', close);
    scope.listen(dialog, 'click', (event) => { if (event.target === dialog) close(); });
    const head = el(dialog, 'div', 'anomalous-mfix-head');
    el(head, 'h3', '', t('msyncTitle')).id = 'anomalous-msync-title';
    action(head, '✕', 'anomalous-mfix-close', close).setAttribute('aria-label', t('mfixClose'));
    el(dialog, 'p', 'anomalous-mfix-lead', t('msyncIntro'));
    const list = el(dialog, 'div', 'anomalous-mfix-list anomalous-msync-list');
    const said = el(dialog, 'p', 'anomalous-mfix-said', t('msyncLoading'));
    said.setAttribute('role', 'status');
    const foot = el(dialog, 'div', 'anomalous-msync-foot');
    action(foot, t('dialogCancel'), 'anomalous-btn-ghost', close);
    const apply = action(foot, t('msyncApply', { count: 0 }), 'anomalous-btn-primary', () => {});
    apply.disabled = true;
    document.body.appendChild(dialog);
    dialog.showModal();

    const source = sourceCard();
    let cards = [];
    try {
        cards = await cardsUsing(fixes.map(fix => fix.from));
    } catch (error) {
        said.textContent = t('mfixFailed', { message: error.message });
        said.classList.add('is-bad');
        return;
    }
    if (scope.signal.aborted) return;
    cards.sort((a, b) => (b.filename === source) - (a.filename === source));
    const ticks = new Map();
    const count = () => {
        const n = [...ticks.values()].filter(box => box.checked).length;
        apply.textContent = t('msyncApply', { count: n });
        apply.disabled = !n;
    };
    for (const card of cards) {
        const row = el(list, 'label', `anomalous-msync-card${card.filename === source ? ' is-source' : ''}`);
        const box = el(row, 'input');
        box.type = 'checkbox';
        const bad = conflicts(card, fixes);
        box.checked = card.filename === source && !bad.length;
        box.disabled = Boolean(bad.length);
        box.onchange = count;
        const copy = el(row, 'span', 'anomalous-msync-copy');
        el(copy, 'strong', '', card.name || card.filename);
        el(copy, 'small', 'anomalous-mfix-muted', t(bad.length ? 'msyncConflict' : card.filename === source ? 'msyncSource' : 'msyncOther'));
        swaps(copy, card, fixes);
        if (!bad.length) ticks.set(card, box);
    }
    said.textContent = !cards.length ? t('msyncNone') : source && !cards.some(card => card.filename === source) ? t('msyncSourceGone') : '';
    count();
    (ticks.size ? [...ticks.values()][0] : foot.firstChild).focus();

    apply.onclick = async () => {
        const chosen = [...ticks].filter(([, box]) => box.checked).map(([card]) => card);
        [...ticks.values(), apply].forEach(item => { item.disabled = true; });
        said.textContent = t('mfixSaving');
        const failed = [];
        let done = 0;
        for (const card of chosen) {
            const own = fixes.filter(fix => card.values.some(item => item.value === fix.from));
            try {
                await fixCard(card.filename, own.map(({ from, to, folders }) => ({ from, to, folders })));
                done += 1;
            } catch (error) {
                failed.push(t('msyncFailedOne', { name: card.name || card.filename, message: error.message }));
            }
        }
        synced = done > 0;
        if (synced) {
            forgetFixes(fixes.map(fix => fix.from));
            void owner?.refreshRecipes?.();
        }
        said.textContent = [done && t('msyncDone', { count: done }), ...failed].filter(Boolean).join('\n');
        said.classList.toggle('is-bad', Boolean(failed.length));
        apply.remove();
        foot.firstChild.textContent = t('mfixClose');
        foot.firstChild.focus();
    };
}

/**
 * The Model Check page's quiet line while fixes made on the canvas are not in any saved workflow yet:
 * how many, and the button opening the window; null when there are none. `redraw()` after Not now or a sync.
 */
export function syncBar(owner, redraw) {
    const fixes = pendingFixes();
    if (!fixes.length) return null;
    const bar = el(null, 'div', 'anomalous-msync-bar');
    bar.setAttribute('role', 'status');
    el(bar, 'span', 'anomalous-msync-text', `${t('msyncBar', { count: fixes.length })} ${t(sourceCard() ? 'msyncBarCard' : 'msyncBarCards')}`);
    action(bar, t('msyncOpen'), 'anomalous-scan-row-btn is-main', () => openSyncDialog(owner, redraw));
    action(bar, t('msyncDismiss'), 'anomalous-scan-row-btn', () => {
        forgetFixes(fixes.map(fix => fix.from));
        redraw();
    });
    return bar;
}

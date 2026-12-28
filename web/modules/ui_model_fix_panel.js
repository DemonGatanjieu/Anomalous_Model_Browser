/**
 * The small window a missing model of a saved workflow opens (its card in the reading view, its row in
 * the model list of the values): what the workflow recorded about it (the file it names, the node, the
 * size and fingerprint it saved, its download page), the file this computer has in its place when one was
 * found (workflow_model_fix.findCandidates) with why (same hash / same size / same name and size), and a
 * list of this computer's models of its kind to pick by hand (same name first, marked). "Use it and save to
 * the workflow" sends the fix (fixCard: the card's old state goes to its version history first) and tells
 * `onFixed` so the details draw again from the saved card. A native modal dialog on document.body: Esc,
 * ✕ and a click outside close it through one path; its list is its only scroll box.
 */

import { translate as t } from './locales.js';
import { formatIdentitySize, shortHash } from './recipe_identity.js';
import { usableSourceUrl } from './model_source_data.js';
import { paintModelName } from './ui_model_name_switch.js';
import { modelIndex, valueLabel } from './model_names.js';
import { createViewScope } from './ui_lifecycle.js';
import { candidateFolders, fileName, fixCard, localModels, recordOf, sameName } from './workflow_model_fix.js';

const SHOWN = 60; // list rows drawn at once; the search narrows the rest

/** The window's own small builders: made inside `parent` (null: loose). */
export function el(parent, tag, className = '', text = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    parent?.appendChild(node);
    return node;
}

export function action(parent, label, className, run) {
    const node = el(parent, 'button', className, label);
    node.type = 'button';
    node.onclick = run;
    return node;
}

/** A model value by its AMB name, its file name pale after it (not when AMB has no other name for it). */
function modelLine(parent, value, className = 'anomalous-mfix-model') {
    const line = el(parent, 'span', className);
    const name = paintModelName(el(line, 'strong', '', fileName(value)), value);
    const file = el(line, 'small', 'anomalous-mfix-file', fileName(value));
    file.hidden = true;
    modelIndex().then(() => { file.hidden = name.textContent.trim() === file.textContent; }, () => {});
    return line;
}

/** The facts the workflow recorded about the missing file. */
function facts(parent, reference) {
    const list = el(parent, 'dl', 'anomalous-mfix-facts');
    const row = (label, fill) => {
        el(list, 'dt', '', label);
        const value = el(list, 'dd');
        if (typeof fill === 'string') value.textContent = fill;
        else fill(value);
    };
    const record = recordOf(reference);
    row(t('mfixFile'), reference.saved_value || '');
    row(t('mfixNode'), [reference.node_title || reference.node_type, reference.node_id != null && `#${reference.node_id}`].filter(Boolean).join(' '));
    row(t('mfixSize'), formatIdentitySize(record.size) || t('mfixNotSaved'));
    row(t('mfixHash'), (value) => {
        value.textContent = record.hash ? shortHash(record.hash) : t('mfixNoHash');
        if (record.hash) value.title = record.hash;
    });
    const url = usableSourceUrl(reference.origin?.model_url);
    row(t('mfixSource'), (value) => {
        if (!url) {
            value.textContent = t('mfixNotSaved');
            return;
        }
        const link = el(value, 'a', '', reference.origin?.model_name || t('recipeModelDownloadPage'));
        Object.assign(link, { href: url, target: '_blank', rel: 'noopener' });
    });
}

/** Puts in the file this computer has in place of `reference`'s, without the window: for the very same file (candidate.via 'hash'), where nothing is left to choose. */
export async function useFoundModel({ card, reference, onFixed }) {
    const { to, folder } = reference.candidate;
    onFixed?.(await fixCard(await card(), [{ from: reference.saved_value, to, folders: [folder] }]));
}

/**
 * Opens the window for `reference`, a model this computer lacks, of the card whose file `card()` gives once a fix is saved.
 * `onFixed(result)` runs after the card was saved with a file put in its place.
 */
export function openModelFix({ card, reference, onFixed }) {
    const scope = createViewScope();
    const dialog = el(null, 'dialog', 'anomalous-mfix');
    dialog.setAttribute('aria-labelledby', 'anomalous-mfix-title');
    const close = () => {
        scope.dispose();
        if (dialog.open) dialog.close();
        dialog.remove();
    };
    scope.listen(dialog, 'close', close);
    scope.listen(dialog, 'click', (event) => { if (event.target === dialog) close(); });

    const head = el(dialog, 'div', 'anomalous-mfix-head');
    const title = el(head, 'h3', '', fileName(reference.saved_value));
    title.id = 'anomalous-mfix-title';
    paintModelName(title, reference.saved_value);
    action(head, '✕', 'anomalous-mfix-close', close).setAttribute('aria-label', t('mfixClose'));
    el(dialog, 'p', 'anomalous-mfix-lead', t('mfixLead'));
    facts(dialog, reference);

    const said = el(null, 'p', 'anomalous-mfix-said');
    said.setAttribute('role', 'status');
    const buttons = [];
    const apply = async (to, folder) => {
        buttons.forEach(item => { item.disabled = true; });
        said.textContent = t('mfixSaving');
        said.classList.remove('is-bad');
        try {
            const result = await fixCard(await card(), [{ from: reference.saved_value, to, folders: [folder] }]);
            close();
            onFixed?.(result);
        } catch (error) {
            said.textContent = t('mfixFailed', { message: error.message });
            said.classList.add('is-bad');
            buttons.forEach(item => { item.disabled = false; });
        }
    };

    const found = reference.candidate;
    if (found || reference.candidateConflict) {
        const box = el(dialog, 'section', 'anomalous-mfix-found');
        el(box, 'h4', '', t('mfixFound'));
        if (found) {
            const line = el(box, 'div', 'anomalous-mfix-found-line');
            modelLine(line, found.to);
            el(line, 'span', `anomalous-mfix-via is-${found.via}`, t(`mfixVia_${found.via}`));
            buttons.push(action(box, t('mfixUse'), 'anomalous-btn-primary anomalous-mfix-use', () => apply(found.to, found.folder)));
        } else el(box, 'p', 'anomalous-mfix-muted', t('mfixConflict'));
    }

    const folders = candidateFolders(reference);
    const pick = el(dialog, 'section', 'anomalous-mfix-pick');
    el(pick, 'h4', '', t(found ? 'mfixPickOther' : 'mfixPickTitle'));
    const search = el(pick, 'input', 'anomalous-mfix-search');
    Object.assign(search, { type: 'search', placeholder: t('mfixPickSearch') });
    search.setAttribute('aria-label', t('mfixPickSearch'));
    const list = el(pick, 'div', 'anomalous-mfix-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('mfixPickTitle'));
    const more = el(pick, 'p', 'anomalous-mfix-muted');
    const usePicked = action(pick, t('mfixUsePicked'), 'anomalous-btn-primary anomalous-mfix-use', () => chosen && apply(chosen.value, chosen.folder));
    usePicked.disabled = true;
    buttons.push(usePicked);
    let models = [];
    let chosen = null;
    const draw = () => {
        const words = search.value.trim().toLowerCase();
        const shown = models.filter(item => !words || `${item.value} ${item.label}`.toLowerCase().includes(words));
        list.replaceChildren();
        for (const item of shown.slice(0, SHOWN)) {
            const row = action(list, '', `anomalous-mfix-row${chosen === item ? ' is-chosen' : ''}`, () => {
                chosen = item;
                usePicked.disabled = false;
                draw();
            });
            row.dataset.value = item.value;
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', String(chosen === item));
            modelLine(row, item.value);
            if (sameName(item.value, reference.saved_value)) el(row, 'span', 'anomalous-mfix-via is-name', t('mfixSameName'));
        }
        more.textContent = !models.length ? t('mfixPickNone') : shown.length > SHOWN ? t('mfixPickMore', { count: shown.length - SHOWN }) : '';
    };
    scope.listen(search, 'input', draw);
    if (folders.length) {
        more.textContent = t('mfixPickLoading');
        Promise.all([localModels(folders), modelIndex().catch(() => null)]).then(([items, found]) => {
            if (scope.signal.aborted) return;
            // searched by AMB's name too, as each row is painted
            models = items.map(item => ({ ...item, label: valueLabel(found, item.value) })).sort((a, b) => sameName(b.value, reference.saved_value) - sameName(a.value, reference.saved_value)
                || a.value.localeCompare(b.value));
            draw();
        }, (error) => {
            console.warn('[AMB] Model fix: could not list the local models.', error);
            if (!scope.signal.aborted) more.textContent = t('mfixPickNone');
        });
    } else more.textContent = t('mfixPickUnknownKind');

    el(dialog, 'p', 'anomalous-mfix-muted', t('mfixVersionNote'));
    dialog.appendChild(said);
    document.body.appendChild(dialog);
    dialog.showModal();
    (buttons[0] && !buttons[0].disabled ? buttons[0] : search).focus();
    return close;
}

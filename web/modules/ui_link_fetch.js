/**
 * "贴链接补全" — fill in a model's information from a link to its page, in AMB's own dialog:
 * paste a ModelScope or Civitai model page, Fetch, look at what the page says and what will
 * happen to what the user wrote (ui_link_preview.js), then Save. Opened from the scan page's
 * unmatched rows, an unmatched model's details (with the link already pasted there) and the
 * model editor's source link. A link to another site can only be kept as the source link, and
 * the dialog says so. Esc, × and Cancel close it without saving anything.
 */

import { translate as t } from './locales_model_sources.js';
import { applyLink, choicesToSend, defaultChoices, errorWords, keepSourceOnly, previewLink, versionOf } from './link_fetch_data.js';
import { previewMedia, renderLinkPreview } from './ui_link_preview.js';
import { anomalousAlert } from './ui_dialog.js';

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

/**
 * Opens the dialog for the model at `place` ({type, path_idx, subfolder, filename}). With `url`
 * it fetches at once. `onSaved(result)` runs after a save, once the dialog is closed.
 */
export function openLinkFetch({ place, url = '', onSaved = () => {} }) {
    let preview = null;
    let webLink = '';
    let state = null;
    let busy = false;
    let asked = 0;

    const overlay = el('div', 'anomalous-medit-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', t('linkTitle'));
    const dialog = el('div', 'anomalous-medit anomalous-linkfetch');
    overlay.append(dialog);

    const head = el('div', 'anomalous-medit-head');
    const titles = el('div', 'anomalous-medit-titles');
    titles.append(el('h3', '', t('linkTitle')), el('p', 'anomalous-medit-file', place.filename));
    const shut = button('anomalous-medit-close', '×', () => close());
    shut.setAttribute('aria-label', t('modelEditClose'));
    head.append(titles, shut);

    const body = el('div', 'anomalous-linkfetch-body');
    const row = el('div', 'anomalous-linkfetch-row');
    const input = el('input', 'anomalous-medit-input');
    Object.assign(input, { type: 'text', inputMode: 'url', spellcheck: false, maxLength: 2048, value: url, placeholder: t('linkPlaceholder') });
    input.setAttribute('aria-label', t('linkPlaceholder'));
    const go = button('anomalous-linkfetch-go', t('linkFetch'), () => fetchPreview());
    row.append(input, go);
    const status = el('p', 'anomalous-linkfetch-status');
    status.setAttribute('role', 'status');
    status.textContent = t('linkHint');
    const host = el('div', 'anomalous-linkfetch-host');
    body.append(row, status, host);

    const foot = el('div', 'anomalous-medit-foot');
    const error = el('div', 'anomalous-medit-error');
    error.setAttribute('role', 'alert');
    const cancel = button('anomalous-medit-cancel', t('modelEditCancel'), () => close());
    const save = button('anomalous-btn-primary anomalous-medit-save', t('linkSave'), () => submit());
    foot.append(error, cancel, save);
    dialog.append(head, body, foot);

    function close() {
        if (busy) return;
        asked += 1; // a preview still on its way is dropped
        state?.media.close();
        overlay.remove();
    }

    function refresh() {
        const version = preview && versionOf(preview, state.key);
        const needsYes = version?.check?.state === 'mismatch' && !state.confirmed;
        save.hidden = !preview && !webLink;
        save.textContent = t(busy ? 'modelEditSaving' : webLink ? 'linkKeepOnly' : 'linkSave');
        save.disabled = busy || needsYes;
        save.title = needsYes ? t('linkCheckNeedsYes') : '';
        go.disabled = busy;
        cancel.disabled = busy;
    }

    function draw() {
        host.replaceChildren(preview ? renderLinkPreview(preview, state, change) : '');
        refresh();
    }

    function change(patch) {
        if (patch.key) {
            state.media.close();
            state.media = previewMedia();
            state.key = patch.key;
            state.choices = defaultChoices(preview, versionOf(preview, patch.key));
            state.confirmed = false;
        }
        if (patch.choices) state.choices = { ...state.choices, ...patch.choices };
        if ('confirmed' in patch) state.confirmed = patch.confirmed;
        error.textContent = '';
        draw();
    }

    async function fetchPreview() {
        const link = input.value.trim();
        if (busy) return;
        if (!link) {
            error.textContent = t('linkErrEmpty');
            input.focus();
            return;
        }
        const mine = ++asked;
        state?.media.close();
        state = null;
        preview = null;
        webLink = '';
        error.textContent = '';
        status.textContent = t('linkFetching');
        status.classList.add('is-working');
        draw();
        go.disabled = true;
        try {
            const found = await previewLink(place, link);
            if (mine !== asked) return;
            if (found.site === 'web') {
                webLink = found.page;
                status.textContent = t('linkWebOnly');
            } else {
                preview = found;
                const key = found.chosen || found.versions[0]?.key;
                state = { key, media: previewMedia(), choices: defaultChoices(found, versionOf(found, key)), confirmed: false };
                status.textContent = t('linkFetched');
            }
        } catch (failure) {
            if (mine !== asked) return;
            status.textContent = t('linkHint');
            error.textContent = errorWords(failure);
        }
        status.classList.remove('is-working');
        draw();
    }

    async function submit() {
        if (busy || (!preview && !webLink)) return;
        busy = true;
        error.textContent = '';
        refresh();
        let result;
        try {
            if (webLink) {
                await keepSourceOnly(place, webLink);
                result = { cover: 'none', sourceOnly: true };
            } else {
                const version = versionOf(preview, state.key);
                result = await applyLink(place, preview, version.key, choicesToSend(preview, version, state.choices), state.confirmed);
            }
        } catch (failure) {
            busy = false;
            error.textContent = errorWords(failure);
            refresh();
            if (failure.code === 'expired') void fetchPreview();
            return;
        }
        busy = false;
        close();
        await onSaved(result);
        if (result.cover === 'failed' || (result.cover === 'new' && result.cover_reason)) {
            const reason = { too_big: 'modelCoverTooBig', not_picture: 'modelCoverFormat' }[result.cover_reason] || 'modelCoverNetwork';
            const outcome = result.cover === 'new' ? t('modelCoverFallback', { n: result.cover_index + 1 }) : t('linkCoverFailed');
            void anomalousAlert(outcome + ' ' + t(reason), t('linkTitle'));
        }
    }

    overlay.addEventListener('mousedown', (event) => {
        if (event.target === overlay) close();
    });
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            close();
        } else if (event.key === 'Enter' && event.target === input) {
            event.preventDefault();
            void fetchPreview();
        }
    });
    document.body.append(overlay);
    draw();
    input.focus();
    if (url.trim()) void fetchPreview();
    return { close, fetchPreview };
}

/**
 * "Fill in from a link" without the page: asking the server for a preview of a model page
 * (POST /anomalous/link_fetch/preview, api/link_fetch.py) and to keep it (…/apply), and what
 * the dialog (ui_link_fetch.js) starts with ticked. The user's own fields start protected: their
 * name and a cover they chose stay unless ticked; notes are offered only where there are none.
 */

import { translate as t } from './locales.js';

/** A thrown error that carries the server's reason ("mismatch", "missing", "unreachable" …). */
export class LinkFetchError extends Error {
    constructor(code, why = '') {
        super(code);
        this.code = code;
        this.why = why;
    }
}

async function post(url, body) {
    let response;
    try {
        response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
        throw new LinkFetchError('offline');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== 'success') throw new LinkFetchError(data.error || `http_${response.status}`, data.why || '');
    return data;
}

/** The model a scan list's row names, as the routes want it. */
export function placeOfItem(item) {
    const rel = String(item.rel || item.filename || '');
    const cut = rel.lastIndexOf('/');
    return {
        type: item.type, path_idx: item.path_idx,
        subfolder: cut > 0 ? `/${rel.slice(0, cut)}` : '/',
        filename: cut >= 0 ? rel.slice(cut + 1) : rel,
    };
}

export function previewLink(place, url) {
    return post('/anomalous/link_fetch/preview', { ...place, url: String(url || '').trim() });
}

export function applyLink(place, preview, versionKey, choices, confirmed = false) {
    return post('/anomalous/link_fetch/apply', { ...place, token: preview.token, version: versionKey, choices, confirmed });
}

/** Keeps a link it cannot fetch as the source link only (the model editor's own save). */
export function keepSourceOnly(place, url) {
    return post('/anomalous/update_metadata', { ...place, custom_source_url: String(url || '').trim(), physical_rename: false })
        .catch(error => { throw new LinkFetchError(error.code === 'http_400' ? 'not_link' : error.code); });
}

export function versionOf(preview, key) {
    return preview.versions.find(version => version.key === key) || preview.versions[0];
}

/** The notes offered for a model without notes: its trigger words and the author's weight line. */
export function notesText(preview, version) {
    const lines = [];
    if (version?.trigger?.length) lines.push(t('linkNotesTrigger', { words: version.trigger.join(', ') }));
    if (preview.hint) lines.push(t('linkNotesWeight', { line: preview.hint }));
    return lines.join('\n');
}

/** What starts ticked for `version`. */
export function defaultChoices(preview, version) {
    const local = preview.local || {};
    return {
        cover: version?.images?.length && !local.cover_custom ? 0 : -1,
        replace_cover: false,
        source_url: Boolean(preview.page) && !local.source_url, // a link of their own stays unless ticked
        notes: !String(local.custom_notes || '').trim(),
        use_name: false,
    };
}

/** The choices as the server takes them (the notes as their text, only where there are none). */
export function choicesToSend(preview, version, choices) {
    const coverOk = choices.cover >= 0 && (!preview.local?.cover_custom || choices.replace_cover);
    return {
        cover: coverOk ? choices.cover : -1,
        replace_cover: Boolean(choices.replace_cover),
        source_url: Boolean(choices.source_url),
        notes: choices.notes && !String(preview.local?.custom_notes || '').trim() ? notesText(preview, version) : '',
        use_name: Boolean(choices.use_name && preview.local?.custom_name),
    };
}

/** The fingerprint check in words: {tone: ok | warn | muted, text}. */
export function checkWords(check, local = {}) {
    const file = check?.file || '';
    if (check?.state === 'match') return { tone: 'ok', text: t('linkCheckMatch', { file }) };
    if (check?.state === 'mismatch') return { tone: 'warn', text: t('linkCheckMismatch', { file }) };
    if (check?.state === 'size') return { tone: 'muted', text: t('linkCheckSize', { file }) };
    return { tone: 'muted', text: t(local.hash_known ? 'linkCheckNoRemote' : 'linkCheckNoLocal') };
}

/** Why a preview or a save did not work, in words. */
export function errorWords(error) {
    const code = error?.code || 'other';
    const known = {
        not_link: 'linkErrNotLink', not_model_page: 'linkErrNotModelPage', missing: 'linkErrMissing',
        unreachable: 'linkErrUnreachable', refused: 'linkErrRefused', expired: 'linkErrExpired',
        mismatch: 'linkErrMismatch', user_file: 'linkErrUserFile', model: 'linkErrModel', offline: 'linkErrUnreachable',
    };
    return t(known[code] || 'linkErrOther', { why: error?.why || code });
}

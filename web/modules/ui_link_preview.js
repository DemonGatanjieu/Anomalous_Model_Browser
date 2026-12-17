/**
 * What a model page says, before anything is kept (ui_link_fetch.js draws it into its dialog):
 * the page's name and the version to use, the fingerprint check (a version whose file has
 * another fingerprint needs its own tick), the base model, trigger words, the author's weight
 * line and the start of the description (as text), the pictures to pick a cover from, and what
 * happens to what the user wrote: their name, notes and AI note, their cover, the source link.
 * Every word from the page goes in as text, never as markup.
 */

import { translate as t } from './locales_model_sources.js';
import { lockReveals } from './ui_visibility.js';
import { checkWords, notesText, versionOf } from './link_fetch_data.js';

const SITE_KEYS = { modelscope: 'linkSiteModelscope', civitai: 'linkSiteCivitai' };

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function tick(label, checked, onChange, className = '') {
    const row = el('label', `anomalous-medit-check ${className}`.trim());
    const box = el('input');
    box.type = 'checkbox';
    box.checked = Boolean(checked);
    box.onchange = () => onChange(box.checked);
    row.append(box, el('span', '', label));
    return row;
}

function fact(list, label, value) {
    if (!value || (Array.isArray(value) && !value.length)) return;
    const row = el('div', 'anomalous-linkfetch-fact');
    row.append(el('span', 'anomalous-linkfetch-fact-label', label));
    if (Array.isArray(value)) {
        const words = el('span', 'anomalous-linkfetch-words');
        for (const word of value) words.append(el('code', 'anomalous-linkfetch-word', word));
        row.append(words);
    } else {
        row.append(el('span', 'anomalous-linkfetch-fact-value', value));
    }
    list.append(row);
}

function headOf(preview, state, change) {
    const head = el('div', 'anomalous-linkfetch-page');
    const title = el('div', 'anomalous-linkfetch-page-title');
    title.append(el('span', `anomalous-linkfetch-site is-${preview.site}`, t(SITE_KEYS[preview.site] || 'linkSiteOther')),
        el('strong', '', preview.name || t('linkNoName')));
    if (preview.kind) title.append(el('span', 'anomalous-linkfetch-kind', preview.kind));
    head.append(title);
    if (preview.versions.length > 1) {
        const pick = el('label', 'anomalous-linkfetch-version');
        const select = el('select', 'anomalous-medit-input');
        for (const version of preview.versions) {
            const option = el('option', '', version.name || version.key);
            option.value = version.key;
            option.selected = version.key === state.key;
            select.append(option);
        }
        select.onchange = () => change({ key: select.value, version: true });
        pick.append(el('span', '', t('linkVersion')), select);
        head.append(pick);
    }
    return head;
}

function checkOf(preview, version, state, change) {
    const words = checkWords(version.check, preview.local);
    const box = el('div', `anomalous-linkfetch-check is-${words.tone}`);
    box.setAttribute('role', words.tone === 'warn' ? 'alert' : 'status');
    box.append(el('span', 'anomalous-linkfetch-check-mark', words.tone === 'ok' ? '✓' : words.tone === 'warn' ? '⚠' : 'i'),
        el('span', '', words.text));
    if (version.check?.state === 'mismatch') {
        box.append(tick(t('linkCheckConfirm'), state.confirmed, value => change({ confirmed: value }), 'anomalous-linkfetch-confirm'));
    }
    return box;
}

/** One version's bounded media requests. Repainting a selection reuses them. */
export function previewMedia() {
    const ctrl = new AbortController();
    const pending = new Map();
    const objects = [];
    async function load(url) {
        const response = await fetch(url + '&preview=1', { signal: ctrl.signal });
        if (!response.ok) throw new Error('read');
        if (response.headers.get('content-type')?.includes('application/json')) {
            throw new Error((await response.json()).unavailable);
        }
        const blob = await response.blob();
        ctrl.signal.throwIfAborted();
        const src = URL.createObjectURL(blob);
        objects.push(src);
        return { src, video: blob.type.startsWith('video/') };
    }
    return {
        get(url) {
            if (!pending.has(url)) pending.set(url, load(url));
            return pending.get(url);
        },
        close() {
            ctrl.abort();
            for (const url of objects) URL.revokeObjectURL(url);
            lockReveals();
            pending.clear();
        },
    };
}

function coversOf(preview, version, state, change) {
    const section = el('section', 'anomalous-linkfetch-section');
    section.append(el('h4', '', t('linkCover')));
    if (!version.images.length) {
        section.append(el('p', 'anomalous-medit-hint', t('linkCoverNone')));
        return section;
    }
    const strip = el('div', 'anomalous-linkfetch-covers');
    strip.setAttribute('role', 'radiogroup');
    strip.setAttribute('aria-label', t('linkCover'));
    const choose = (index) => change({ choices: { cover: index } });
    const keep = el('button', `anomalous-linkfetch-cover is-keep${state.choices.cover < 0 ? ' is-on' : ''}`, t('linkCoverKeep'));
    keep.type = 'button';
    keep.setAttribute('aria-pressed', String(state.choices.cover < 0));
    keep.onclick = () => choose(-1);
    strip.append(keep);
    version.images.forEach((url, index) => {
        const pick = el('button', `anomalous-linkfetch-cover${state.choices.cover === index ? ' is-on' : ''}`);
        pick.type = 'button';
        pick.title = t('linkCoverPick', { n: index + 1 });
        pick.setAttribute('aria-pressed', String(state.choices.cover === index));
        const unavailable = why => {
            if (!pick.isConnected) return;
            pick.classList.add('is-broken');
            pick.disabled = true;
            pick.title = t(why === 'too_big' ? 'modelCoverTooBig' : why === 'not_picture' ? 'modelCoverFormat' : 'modelCoverUnavailable');
            pick.textContent = pick.title;
        };
        state.media.get(url).then(({ src, video }) => {
            if (!pick.isConnected) return;
            const media = el(video ? 'video' : 'img');
            media.dataset.ambRating = version.ratings?.[index] || 'unknown';
            media.dataset.ambWhy = 'example';
            if (video) Object.assign(media, { muted: true, loop: true, autoplay: true, playsInline: true });
            else media.alt = pick.title;
            media.onerror = () => unavailable('not_picture');
            media.src = src;
            pick.append(media);
        }, error => unavailable(error.message));
        pick.onclick = () => choose(index);
        strip.append(pick);
    });
    section.append(strip);
    if (preview.local?.cover_custom) {
        section.append(state.choices.cover >= 0
            ? tick(t('linkCoverReplace'), state.choices.replace_cover, value => change({ choices: { replace_cover: value } }))
            : el('p', 'anomalous-medit-hint', t('linkCoverYours')));
    }
    return section;
}

function yoursOf(preview, version, state, change) {
    const local = preview.local || {};
    const section = el('section', 'anomalous-linkfetch-section');
    section.append(el('h4', '', t('linkYours')));
    const shownName = [preview.name, version.name].filter(Boolean).join(' - ');
    section.append(local.custom_name
        ? tick(t('linkUseName', { mine: local.custom_name }), state.choices.use_name, value => change({ choices: { use_name: value } }))
        : el('p', 'anomalous-medit-hint', t('linkNameShown', { name: shownName || preview.name })));
    const notes = notesText(preview, version);
    if (String(local.custom_notes || '').trim()) section.append(el('p', 'anomalous-medit-hint', t('linkNotesKept')));
    else if (notes) section.append(tick(t('linkNotesFill'), state.choices.notes, value => change({ choices: { notes: value } })));
    if (local.ai_note) section.append(el('p', 'anomalous-medit-hint', t('linkAiNoteKept')));
    if (preview.page && local.source_url !== preview.page) {
        section.append(tick(t('linkSourceKeep'), state.choices.source_url,
            value => change({ choices: { source_url: value } })));
    }
    if (local.info_source === 'civitai' && preview.site !== 'civitai') section.append(el('p', 'anomalous-linkfetch-warn', t('linkReplacesCivitai')));
    return section;
}

/** The preview for `state` ({key, choices, confirmed}); `change(patch)` is called on every pick. */
export function renderLinkPreview(preview, state, change) {
    const version = versionOf(preview, state.key);
    const box = el('div', 'anomalous-linkfetch-preview');
    box.append(headOf(preview, state, change), checkOf(preview, version, state, change));
    const facts = el('div', 'anomalous-linkfetch-facts');
    fact(facts, t('linkBase'), version.base);
    fact(facts, t('linkTrigger'), version.trigger);
    fact(facts, t('linkWeight'), preview.hint);
    box.append(facts);
    if (preview.text) {
        const about = el('p', 'anomalous-linkfetch-about', preview.text + (preview.more ? '…' : ''));
        about.title = t('linkAboutHint');
        box.append(about);
    }
    box.append(coversOf(preview, version, state, change), yoursOf(preview, version, state, change));
    return box;
}

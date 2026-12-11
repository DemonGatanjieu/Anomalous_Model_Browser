/**
 * The "Sources & site details" section inside the model editor (ui_model_editor.js):
 * shows the auto-matched or currently fetched site page (Civitai / ModelScope) read-only at the
 * top so users can see, open, copy or refresh it without polluting their own `source_urls` layer,
 * followed by the editable list of user-saved links with live platform tags, open/refresh/remove
 * buttons, Add link and Clear fetched details.
 */

import { translate as t } from './locales_model_sources.js';
import { detectPlatform, normalizeUrl, openExternalUrl } from './model_source_links.js';
import { usableSourceUrl } from './model_source_data.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick, title = '') {
    const node = el('button', className, label);
    node.type = 'button';
    if (title) {
        node.title = title;
        node.setAttribute('aria-label', title);
    }
    node.onclick = onClick;
    return node;
}

/** A valid http(s) URL that can safely be opened or displayed as an active link. */
export function openableUrl(value) {
    const clean = usableSourceUrl(value);
    return /^https?:\/\//i.test(clean) ? clean : '';
}

/** A web address to keep ('' for none), or null when it is not a valid external URL. */
export function linkValue(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    const url = normalizeUrl(text);
    return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) && usableSourceUrl(url) ? url : null;
}

function supportedFetchHost(raw) {
    try {
        return /(^|\.)(modelscope\.(cn|ai)|civitai\.(com|red))$/i.test(new URL(normalizeUrl(raw)).hostname);
    } catch {
        return false;
    }
}

function applyPlatformTag(tag, url) {
    const platform = detectPlatform(url);
    if (!platform) {
        tag.hidden = true;
        return;
    }
    tag.hidden = false;
    tag.textContent = platform.name === 'Web Link' ? t('modelEditLinkWeb') : platform.name;
    tag.style.color = platform.color;
    tag.style.background = platform.bg;
    tag.style.borderColor = platform.border;
}

function copyUrl(url, trigger) {
    const showCopied = () => {
        const orig = t('modelEditCopyLink');
        trigger.textContent = t('modelEditCopiedLink');
        trigger.classList.add('is-copied');
        setTimeout(() => {
            if (!trigger.isConnected) return;
            trigger.textContent = orig;
            trigger.classList.remove('is-copied');
        }, 1400);
    };
    const write = globalThis.navigator?.clipboard?.writeText;
    if (typeof write === 'function') {
        void Promise.resolve(write.call(globalThis.navigator.clipboard, url)).then(showCopied).catch(() => {});
    }
}

/** Read-only strip showing the matched Civitai or fetched site page (never mixed into user links). */
function buildRecognizedBox(meta, onFetch) {
    const url = openableUrl(meta.civitai_url) || openableUrl(meta.link_url);
    if (!url) return null;

    const box = el('div', 'anomalous-medit-recognized');
    const head = el('div', 'anomalous-medit-recognized-head');
    const isFetched = meta.info_source === 'link' || Boolean(meta.link_site);
    const badge = el('span', 'anomalous-medit-recognized-tag', t(isFetched ? 'modelEditRecognizedFetched' : 'modelEditRecognizedAuto'));
    const siteTag = el('span', 'anomalous-medit-site-tag');
    applyPlatformTag(siteTag, url);

    const acts = el('div', 'anomalous-medit-recognized-acts');
    const open = el('a', 'anomalous-medit-mini-btn', '↗');
    Object.assign(open, { href: url, target: '_blank', rel: 'noopener noreferrer', title: t('modelEditOpenLink') });
    open.setAttribute('aria-label', t('modelEditOpenLink'));
    const copy = button('anomalous-medit-mini-btn', t('modelEditCopyLink'), () => copyUrl(url, copy), t('modelEditCopyLink'));
    acts.append(open, copy);
    if (supportedFetchHost(url)) {
        acts.append(button('anomalous-medit-mini-btn', '↻', () => onFetch(url), t('modelRefreshSource')));
    }
    head.append(badge, siteTag, acts);

    const link = el('a', 'anomalous-medit-recognized-url', url);
    Object.assign(link, { href: url, target: '_blank', rel: 'noopener noreferrer', title: url });
    const hint = el('small', 'anomalous-medit-hint', t('modelEditRecognizedHint'));
    box.append(head, link, hint);
    return box;
}

/**
 * Renders the sources section inside `parent` and returns state helpers for dirty/validation/save.
 */
export function buildSourcesSection(parent, meta, { field, onFetch, onClearFetched }) {
    const recognized = buildRecognizedBox(meta, onFetch);
    if (recognized) parent.append(recognized);

    const initialLinks = Array.from(new Set([meta.source_url, ...(meta.source_urls || [])].filter(Boolean)));
    const inputs = [];
    const links = el('div', 'anomalous-medit-sources');
    const values = () => [...new Set(inputs.map(input => input.value.trim()).filter(Boolean))];
    const linksDirty = () => JSON.stringify(values()) !== JSON.stringify(initialLinks);

    function addLink(value) {
        const row = el('div', 'anomalous-medit-link');
        const input = el('input', 'anomalous-medit-input');
        Object.assign(input, {
            type: 'text', inputMode: 'url', spellcheck: false, maxLength: 2048,
            value, placeholder: t('modelEditLinkPlaceholder'),
        });
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('autocapitalize', 'none');
        input.setAttribute('aria-label', t('modelEditLink'));

        const siteTag = el('span', 'anomalous-medit-site-tag is-inline');
        const openBtn = button('anomalous-medit-icon-btn', '↗', () => {
            const valid = linkValue(input.value);
            if (valid) openExternalUrl(valid);
        }, t('modelEditOpenLink'));
        const refresh = button('anomalous-medit-icon-btn', '↻', () => onFetch(input.value.trim()), t('modelRefreshSource'));
        const remove = button('anomalous-medit-icon-btn is-remove', '×', () => {
            if (inputs.length === 1) { input.value = ''; update(); input.focus(); }
            else { inputs.splice(inputs.indexOf(input), 1); row.remove(); }
        }, t('modelRemoveSource'));

        const update = () => {
            const raw = input.value.trim();
            const valid = linkValue(raw);
            if (valid) applyPlatformTag(siteTag, valid);
            else siteTag.hidden = true;
            openBtn.hidden = !valid;
            refresh.hidden = Boolean(raw) && !supportedFetchHost(raw);
        };
        input.oninput = update;
        update();

        row.append(input, siteTag, openBtn, refresh, remove);
        inputs.push(input);
        links.append(row);
        return input;
    }

    for (const url of initialLinks.length ? initialLinks : ['']) addLink(url);

    const tools = el('div', 'anomalous-source-actions');
    tools.append(button('anomalous-medit-fetch', `+ ${t('modelAddSource')}`, () => addLink('').focus()));
    if (['link', 'civitai'].includes(meta.info_source)) {
        tools.append(button('anomalous-medit-fetch is-clear', t('modelClearFetched'), () => onClearFetched()));
    }

    const hintText = recognized ? t('modelEditUserLinksHint')
        : t(meta.info_source === 'local' ? 'modelEditLinkLocalHint' : 'modelEditLinkHint');
    field(parent, t(recognized ? 'modelEditUserLinks' : 'modelEditLink'), links, [tools, el('small', 'anomalous-medit-hint', hintText)], inputs[0]);

    return {
        dirty: (withLink = true) => linksDirty() && (withLink || inputs.length > 1 || initialLinks.length > 1),
        linksDirty,
        invalid: () => inputs.find(input => linkValue(input.value) === null) || null,
        normalizedValues: () => values().map(linkValue),
    };
}

/**
 * Settings → Workflows & Tools → Translation: prompts are translated by DeepL with the user's own key,
 * else by the free services (translation_routes.py), or by the one chosen with the pill in Prompt Studio
 * (ui_translation_source.js, which opens this card with the key's box focused: data-settings-focus).
 * A box to paste the key in, Save (which tries it on one sentence, by DeepL alone) and Remove; what
 * happened is said under the row. `group` and `row` are the settings page's own helpers (ui_settings_page.js).
 */

import { translate as t } from './locales.js';
import { anomalousConfirm } from './ui_dialog.js';

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(text, onClick) {
    const node = el('button', 'anomalous-scan-secondary anomalous-scan-small-btn', text);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

/** Why DeepL did not translate (translation_routes.py `deepl_error` / `code`), in the user's words. */
function deeplReason(error) {
    const known = { bad_key: 'settingsDeeplBadKey', quota: 'settingsDeeplQuota', busy: 'settingsDeeplBusy', no_key: 'translateWhyNoKey' };
    return known[error] ? t(known[error]) : String(error || '?');
}

/** Saves `key` ("" removes it); throws with the server's words when it is not saved (the sandbox refuses). */
async function saveKey(key) {
    const res = await fetch('/anomalous/save_config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deepl_key: key }),
    });
    const data = await res.json().catch(() => ({}));
    if (data.status !== 'ok') throw new Error(data.message || `HTTP ${res.status}`);
}

/** One sentence by DeepL alone: its words, or why not. */
async function tryKey() {
    const res = await fetch('/anomalous/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'A girl reading under a cherry tree.', target_lang: 'zh-CN', provider: 'deepl' }),
    });
    const data = await res.json();
    if (data.status === 'success' && data.engine === 'deepl') return { ok: true, text: data.translated };
    return { ok: false, why: deeplReason(data.code || data.deepl_error || data.error) };
}

/** The Translation card: whether a DeepL key is set, and the box to set or remove it. */
export function translationGroup({ group, row }) {
    const box = group('settingsTranslation');
    const tag = el('span');
    const input = el('input', 'anomalous-download-folder anomalous-ts-key-input');
    input.type = 'password';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.dataset.settingsFocus = 'deepl-key';
    input.setAttribute('aria-label', t('settingsDeeplKey'));
    const said = el('small', 'anomalous-scan-said');
    said.setAttribute('role', 'status');
    said.hidden = true;
    const tell = (text, bad = false) => {
        said.textContent = text;
        said.hidden = !text;
        said.classList.toggle('is-bad', bad);
    };
    let busy = false;
    const save = button(t('settingsDeeplKeySave'), async () => {
        const key = input.value.trim();
        if (!key) { input.focus(); tell(t('settingsDeeplKeyEmpty'), true); return; }
        if (busy) return;
        busy = true;
        save.disabled = true;
        try {
            await saveKey(key);
            input.value = '';
            show(true);
            tell(t('settingsDeeplKeyTrying'));
            const tried = await tryKey();
            tell(tried.ok ? t('settingsDeeplKeyWorks', { text: tried.text }) : t('settingsDeeplKeyFailed', { why: tried.why }), !tried.ok);
        } catch (error) {
            tell(t('settingsDeeplKeySaveFailed', { error: String(error.message || error) }), true);
        } finally {
            busy = false;
            save.disabled = false;
        }
    });
    const remove = button(t('settingsDeeplKeyRemove'), async () => {
        if (busy || !await anomalousConfirm(t('settingsDeeplKeyRemoveAsk'), t('settingsDeeplKey'), { okLabel: t('settingsDeeplKeyRemove') })) return;
        busy = true;
        try {
            await saveKey('');
            show(false);
            tell(t('settingsDeeplKeyCleared'));
        } catch (error) {
            tell(t('settingsDeeplKeySaveFailed', { error: String(error.message || error) }), true);
        } finally {
            busy = false;
        }
    });
    input.onkeydown = (event) => { if (event.key === 'Enter') save.click(); };
    const show = (hasKey) => {
        tag.className = `anomalous-scan-tag ${hasKey ? 'is-on' : 'is-off'}`;
        tag.textContent = t(hasKey ? 'settingsDeeplKeyOn' : 'settingsDeeplKeyOff');
        input.placeholder = t(hasKey ? 'settingsDeeplKeyPlaceholderSaved' : 'settingsDeeplKeyPlaceholder');
        remove.hidden = !hasKey;
    };
    show(false);
    tag.hidden = true; // until the config says
    const controls = el('div', 'anomalous-ts-key-controls');
    controls.append(input, save, remove);
    const line = row('settingsDeeplKey', 'settingsDeeplKeyHelp', controls);
    line.querySelector('.anomalous-scan-setting-title').append(tag);
    line.querySelector('.anomalous-scan-setting-copy').append(said);
    box.append(line);
    // Only the tag and the box change: redrawing the page would lose its scroll place.
    fetch('/anomalous/config').then(res => res.json()).then(config => {
        show(Boolean(config.has_deepl_key));
        tag.hidden = false;
    }).catch(error => console.warn('[AMB] Settings: translation settings unavailable.', error));
    return box;
}

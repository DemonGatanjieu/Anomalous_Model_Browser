/**
 * Settings → Models & Network → Fast engine (optional): whether the optional Rust worker is in use
 * (evolution_engine.py health: built on this computer, the downloaded official one, or none, an old one or one
 * that does not start, so everything runs in plain Python, which does all of it), and Download and install,
 * done only when the user presses it: opening the page asks this computer only, nothing goes online
 * (engine_download.py: the official release, through AMB's proxy, its SHA-256 and protocol checked before it
 * is used; refused in the sandbox and from another device). `group` and `row` are the settings page's helpers.
 */

import { translate as t } from './locales.js';
import { inSandbox } from './sandbox_mode.js';
import { anomalousConfirm } from './ui_dialog.js';

// Why the worker is not used (evolution_engine.py `reason`).
const REASONS = { protocol_mismatch: 'engineOld', probe_failed: 'engineBroken', not_executable: 'engineBroken' };
// Why it was not installed (engine_download.py, sandbox.py and local_guard.py `code`).
export const INSTALL_ERRORS = Object.freeze({
    release_asset_missing: 'engineErrMissingAsset', sha256_mismatch: 'engineErrHash', invalid_checksums: 'engineErrChecksums',
    untrusted_redirect: 'engineErrRedirect', asset_too_large: 'engineErrTooLarge', download_timeout: 'engineErrTimeout',
    incompatible_engine: 'engineErrIncompatible', download_in_progress: 'engineErrBusy', unsupported_platform: 'enginePlatform',
    unsafe_cache_path: 'engineErrUnsafe', sandbox: 'engineErrSandbox', local_only: 'engineErrLocal',
});

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** What the health answer (evolution_engine.py `_health`) means, in the user's words. */
export function engineSays(health) {
    if (health.available) {
        return t(health.source === 'local' ? 'engineOnLocal' : 'engineOnDownloaded', { protocol: health.protocol_version });
    }
    const why = REASONS[health.reason]
        ? t(REASONS[health.reason], { found: health.protocol_version ?? '?', need: health.expected_protocol_version })
        : t('engineMissing');
    const gap = /[。！？]$/.test(why) ? '' : ' '; // Chinese sentences follow on without a space
    return `${why}${gap}${t(health.platform ? 'engineOffer' : 'enginePlatform')}`;
}

/** The Fast engine card; asks this computer for the worker's state as it is drawn. */
export function engineGroup({ group, row }) {
    const box = group('settingsEngine');
    const tag = el('span', 'anomalous-scan-tag');
    tag.hidden = true;
    const install = el('button', 'anomalous-scan-secondary anomalous-scan-small-btn', t('engineInstall'));
    install.type = 'button';
    install.hidden = true;
    const line = row('settingsEngineRow', null, install, { help: t('engineChecking') });
    line.querySelector('.anomalous-scan-setting-title').append(tag);
    const help = line.querySelector('.anomalous-scan-setting-help');
    const said = el('small', 'anomalous-scan-said');
    said.setAttribute('role', 'status');
    said.hidden = true;
    line.querySelector('.anomalous-scan-setting-copy').append(said);
    box.append(line);

    const tell = (text, bad = false) => {
        said.textContent = text;
        said.hidden = !text;
        said.classList.toggle('is-bad', bad);
    };
    const draw = (health) => {
        tag.hidden = false;
        tag.className = `anomalous-scan-tag ${health.available ? 'is-on' : 'is-off'}`;
        tag.textContent = t(health.available ? 'engineTagOn' : 'engineTagPython');
        help.textContent = engineSays(health);
        install.hidden = health.available || !health.platform;
        install.disabled = inSandbox();
        install.title = inSandbox() ? t('engineErrSandbox') : '';
    };
    install.onclick = async () => {
        const ok = await anomalousConfirm(t('engineInstallAsk'), t('settingsEngine'),
            { okLabel: t('engineInstall'), okClass: 'anomalous-btn-primary' });
        if (!ok) return;
        install.disabled = true;
        tell(t('engineInstalling'));
        try {
            const res = await fetch('/anomalous/evolution/download', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ confirm: true }),
            });
            const data = await res.json().catch(() => ({}));
            if (data.status === 'installed' || data.status === 'already_installed') {
                draw(data);
                tell(t('engineInstalled'));
            } else {
                tell(t(INSTALL_ERRORS[data.code] || 'engineErrFailed', { code: data.code || `HTTP ${res.status}` }), true);
            }
        } catch (error) {
            tell(t('engineErrFailed', { code: String(error.message || error) }), true);
        } finally {
            install.disabled = inSandbox();
        }
    };
    fetch('/anomalous/evolution/health').then(res => res.json()).then(draw)
        .catch(() => { help.textContent = t('engineUnknown'); });
    return box;
}

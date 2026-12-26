/**
 * Saving the plugin's own settings (POST /anomalous/save_config, api/config.py). When the old settings file
 * could not be read, the server keeps it under another name and starts a new one: that is said here, once,
 * since the keys in it have to be given again.
 */

import { translate as t } from './locales.js';
import { anomalousAlert } from './ui_dialog.js';

/** Says where the old settings file is, when the answer names one (`kept_aside`). */
export async function tellKeptAside(answer) {
    if (answer?.kept_aside) await anomalousAlert(t('settingsFileKept', { file: answer.kept_aside }), t('settingsFileKeptTitle'));
}

/** Saves `changes`; throws with the server's words, and its `code`, when they were not saved. */
export async function saveSettings(changes) {
    const response = await fetch('/anomalous/save_config', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
    });
    const answer = await response.json().catch(() => ({}));
    if (!response.ok || answer.status !== 'ok') throw Object.assign(new Error(answer.message || `HTTP ${response.status}`), { code: answer.code });
    await tellKeptAside(answer);
}

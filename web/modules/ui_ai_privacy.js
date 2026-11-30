/**
 * A task's privacy settings (api/ai_privacy.py): kept from the AI are its pictures and prompts, and the names
 * of models nobody chose for. The head (ui_ai_task_head.js) has one button for every task, in two parts: which
 * settings are in use (the recommended ones, changed, or off), and "What the AI got ›" so it reads as a button (the
 * words go while the side column is open); the first private task shows a bubble under it until the user says Got
 * it or presses it (ui_ai_tour.js firstHint). It opens Privacy Overview (ui_ai_privacy_overview.js),
 * where they are set (POST /anomalous/ai_tasks/{id} {privacy}). What the AI saw before stays seen. Beside it,
 * when the task's AI app reads the disk by itself, a ⓘ says what the settings cannot keep from it.
 * While model names are kept, the AI speaks of "[M1]": the conversation shows the model instead (ui_ai_sealed_veil.js).
 */

import { anomalousAlert } from './ui_dialog.js';
import { openPrivacyOverview } from './ui_ai_privacy_overview.js';
import { firstHint } from './ui_ai_tour.js';

/** Turns `task`'s privacy mode to `on`; `changed()` after it was turned. */
export async function setPrivacy(task, on, changed) {
    try {
        const response = await fetch(`/anomalous/ai_tasks/${encodeURIComponent(task.id)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ privacy: on }),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || response.statusText);
    } catch (error) {
        await anomalousAlert(error.message);
        return;
    }
    changed();
}

/** Opens Privacy Overview (`ui_ai_privacy_overview.js`) for `task`. */
export function openTaskPrivacy(task, changed) {
    return openPrivacyOverview(task, {
        onTogglePrivacy: nextOn => setPrivacy(task, nextOn, changed),
        onChanged: changed,
    });
}


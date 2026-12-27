/**
 * 「补标签」 on the models page's tag row. Models scanned before AMB kept Civitai tags have none, and a scan
 * skips models already scanned. Pressed, it asks Civitai's model pages for this category a few at a time
 * (api/model_tags_fill.py), shows on the button what is left (the row is drawn again meanwhile, the
 * button follows), then draws the list again and says how it went: filled, no longer on Civitai (not asked
 * again), or not reached. Never on its own.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

let running = null; // { type, left } while a round runs

export const unaskedCount = models => models.filter(model => model.metadata?.civitai_tags_unasked).length;
export const filling = type => running?.type === type;

function label(button) {
    button.disabled = !!running;
    button.textContent = !running ? t('modelTagsFill', { n: button.dataset.count })
        : running.left == null ? t('modelTagsFillStart') : t('modelTagsFilling', { n: running.left });
}

const paint = () => document.querySelectorAll('.amb-mtag-fill').forEach(label);

async function round(owner, type) {
    running = { type, left: null };
    paint();
    const skip = [];
    let filled = 0;
    let gone = 0;
    let reason = '';
    try {
        for (;;) {
            const response = await fetch('/anomalous/model_tags/fill', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, skip }),
            });
            if (!response.ok) {
                reason = response.status === 403 ? 'modelTagsFillLocal' : 'modelTagsFillError';
                break;
            }
            const result = await response.json();
            filled += result.filled;
            gone += result.gone;
            skip.push(...result.failed);
            running.left = result.left;
            paint();
            // Nothing but failures: Civitai cannot be reached or has trouble now; stop rather than wait on each.
            if (!result.filled && !result.gone && result.failed.length) {
                reason = result.why.startsWith('http:') ? 'modelTagsFillTrouble' : 'modelTagsFillOffline';
                break;
            }
            if (!result.left) break;
        }
    } catch {
        reason = 'modelTagsFillError';
    }
    running = null;
    paint();
    const said = Object.entries({ modelTagsFilled: filled, modelTagsFillGone: gone, modelTagsFillMissed: skip.length })
        .filter(([, n]) => n).map(([key, n]) => t(key, { n }));
    // With a button it stays long enough to read what will not get tags.
    showWorkbenchToast(reason && !filled && !gone ? t(reason) : said.join(' · ') || t('modelTagsFilled', { n: 0 }),
        gone ? { label: t('modelTagsFillSeen'), run() {} } : null);
    if (filled || gone) void owner.loadModels();
}

/** The button at the end of the tag row; `count`: models of this category that never got their tags. */
export function fillButton(owner, parent, type, count) {
    const button = text(parent, 'button', '', 'anomalous-model-base-chip amb-mtag-fill');
    button.type = 'button';
    button.dataset.count = String(count);
    button.title = t('modelTagsFillTip', { n: count });
    button.onclick = () => { if (!running) void round(owner, type); };
    label(button);
    return button;
}

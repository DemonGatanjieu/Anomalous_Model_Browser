/**
 * firstHint(): one line under a control of the AI workbench that only shows up later (undo for the AI's canvas
 * changes, the Hide button of a private task), shown until the user says Got it. What was seen is remembered in this
 * browser only; without storage the line simply comes again.
 */

import { translate as t } from './locales.js';

const KEY = 'anomalous_ai_hints_seen';

function seen() {
    try {
        const ids = JSON.parse(localStorage.getItem(KEY) || '[]');
        return new Set(Array.isArray(ids) ? ids : []);
    } catch {
        return new Set();
    }
}

function remember(id) {
    try { localStorage.setItem(KEY, JSON.stringify([...seen().add(id)])); } catch { /* the line comes again next time */ }
}

/** The line for `id` (words `text`) until the user said Got it, or null; one of each on the page at a time. */
export function firstHint(id, text) {
    if (seen().has(id) || document.querySelector(`.anomalous-ai-first-hint[data-hint="${id}"]`)) return null;
    const line = document.createElement('div');
    line.className = 'anomalous-ai-first-hint';
    line.dataset.hint = id;
    const words = document.createElement('span');
    words.textContent = text;
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'anomalous-ai-first-hint-done';
    done.textContent = t('aiFirstHintDone');
    done.onclick = () => {
        remember(id);
        line.remove();
    };
    line.append(words, done);
    return line;
}

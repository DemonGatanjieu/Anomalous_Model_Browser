/**
 * A change to the user's cards and packs (POST /anomalous/skill_packs: add, update, remove, restore, save, open), for the
 * list on the AI page (ui_ai_cards.js), the card an AI read (ui_card_seen.js) and the window that writes one
 * (ui_card_edit.js), and its outcome in words. It never throws: what went wrong is in the answer's `error`.
 */
import { translate as t } from './locales_cards.js';
import { failureWords } from './net_failure.js';

/** {result, skills, offers} or {error, detail}. `more`: what the change needs beside the name. */
export async function changeCards(what, name, more = {}) {
    try {
        const answer = await fetch('/anomalous/skill_packs', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, name, ...more }),
        });
        return await answer.json().catch(() => ({ error: answer.statusText || String(answer.status) }));
    } catch (error) {
        return { error: 'other', detail: error.message };
    }
}

// net_failure.js names Civitai where a server is meant: here the server is GitHub, so its code is enough.
const networkWords = code => (/^(http:|dns)/.test(String(code)) ? String(code).toUpperCase() : failureWords(code));

/** The outcome of a change to card `id`, called `name`: the server's result, or why it failed. {text, bad} */
export function outcomeWords(data, name, id) {
    const count = data.result === 'installed' && data.skills?.find(item => item.name === id)?.cards; // a pack's
    if (count) return { text: t('cardsDone_split', { name, count }), bad: false };
    if (!data.error) return { text: t(`cardsDone_${data.result}`, { name }), bad: false };
    const key = `cardsError_${data.error}`;
    const detail = data.error === 'network' ? networkWords(data.detail) : String(data.detail || data.message || data.error);
    const text = t(key, { detail });
    return { text: text === key ? data.message || t('cardsError_other', { detail }) : text, bad: true };
}

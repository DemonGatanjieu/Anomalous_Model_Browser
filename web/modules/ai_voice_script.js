/**
 * A script voiced by an AI (ui_ai_voice_sheet.js), without DOM: whether this computer can voice it
 * (Anomalous_TTS installed, a character voice usable: audio_engines.js loadVoices), who speaks in it (lines
 * like "甲：…" or "Narrator: …"), the script cut into messages that fit (a message holds 2000 characters,
 * api/ai_panels.py MAX_MESSAGE) and the task's first message: how to go about it with list_voices and speak,
 * the voices the user wants and how to cut the audio. The tools' own descriptions are not touched (their
 * total is capped, tests/test_tool_budget.py); everything the AI needs for this task is said here.
 */

export const MAX_SCRIPT_CHARS = 9000; // six messages at most
export const PART_CHARS = 1700; // room for the part's heading
const MAX_SPEAKERS = 12;
const SPEAKER = /^\s*[[【(（]?([^\s:：[\]【】()（）]{1,16})[\]】)）]?\s*[:：]\s*\S/;
const NOT_A_NAME = /^(https?|ftp|file|www)$/i;

/** 'missing' (no Anomalous_TTS), 'error' (its list did not come), 'empty' (no voice to speak with) or 'ready'. */
export function voiceReadiness(result) {
    if (!result?.installed) return 'missing';
    if (result.error) return 'error';
    return usableVoices(result).length ? 'ready' : 'empty';
}

/** The character names that can speak: a main reference and no error. */
export function usableVoices(result) {
    return (result?.groups || []).filter(group => group.has_main && !group.error).map(group => group.character);
}

/** The speakers named at the start of lines, in order of first line, at most MAX_SPEAKERS. */
export function speakersOf(text) {
    const found = [];
    for (const line of String(text || '').split(/\r?\n/)) {
        const name = SPEAKER.exec(line)?.[1];
        if (name && !NOT_A_NAME.test(name) && !found.includes(name)) found.push(name);
        if (found.length >= MAX_SPEAKERS) break;
    }
    return found;
}

/** The script in pieces of at most `most` characters, cut between lines (a longer line is cut where it must). */
export function scriptParts(text, most = PART_CHARS) {
    const parts = [];
    let current = '';
    for (const line of String(text || '').replace(/\r\n?/g, '\n').trim().split('\n')) {
        for (let rest = line; ;) {
            const room = most - current.length - (current ? 1 : 0);
            if (rest.length <= room) {
                current = current ? `${current}\n${rest}` : rest;
                break;
            }
            if (current) {
                parts.push(current);
                current = '';
                continue;
            }
            parts.push(rest.slice(0, most));
            rest = rest.slice(most);
            if (!rest) break;
        }
    }
    if (current) parts.push(current);
    return parts.filter(part => part.trim());
}

/**
 * The task's first message: the steps, then what the user chose. `wish`: { parts (how many script messages
 * follow), speakers, voices (the ones the user wants), split ('line' | 'turn'), words (anything else) }.
 */
export function voiceNote(wish, t) {
    const list = items => items.join(t('listSeparator'));
    return [
        t('aiVoiceNote', { count: wish.parts }),
        wish.speakers.length ? t('aiVoiceNoteSpeakers', { names: list(wish.speakers) }) : t('aiVoiceNoteNoSpeakers'),
        wish.voices.length ? t('aiVoiceNoteVoices', { names: list(wish.voices) }) : t('aiVoiceNoteAnyVoice'),
        t(wish.split === 'turn' ? 'aiVoiceNoteTurn' : 'aiVoiceNoteLine'),
        wish.words ? t('aiVoiceNoteWords', { words: wish.words }) : '',
    ].filter(Boolean).join('\n');
}

/** The script messages that follow the first one, each with its heading. */
export function scriptMessages(text, t) {
    const parts = scriptParts(text);
    return parts.map((part, at) => `${t('aiVoiceScriptPart', { number: at + 1, count: parts.length })}\n${part}`);
}

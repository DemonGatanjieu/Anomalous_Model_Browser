/**
 * A LoRA's words in a prompt: its word pack (the user's own words, else a "触发词：" line in their note
 * for the AI, else Civitai's trigger words; the user's recommended weight), its other packs (several sets
 * of the user's words, the first being the default: api/lora_packs.py), which of them a prompt holds,
 * and plain text edits of a prompt with them: whether a word is in it, adding the missing ones after
 * a comma, taking out only whole comma-parted entries (also when written "(word:1.2)"), leaving every
 * other character as it was. No DOM, no ComfyUI, so it is tested on its own.
 */

const SPLIT = /[,，;；\n]/;
const NOTE_LINE = /^\s*(?:core trigger(?: words?)?|trigger(?: words?)?|核心触发词|触发词)\s*[:：]\s*(.+)$/im;

/** The words of a comma (or line) parted text, trimmed, each once (case aside). */
export function splitWords(text) {
    const seen = new Set();
    const words = [];
    for (const piece of String(text ?? '').split(SPLIT)) {
        const word = piece.trim();
        if (word && !seen.has(word.toLowerCase())) {
            seen.add(word.toLowerCase());
            words.push(word);
        }
    }
    return words;
}

const listWords = list => splitWords((Array.isArray(list) ? list : [list]).filter(item => typeof item === 'string').join(','));

/** { words, source: 'user' | 'note' | 'trained' | '', weight: number | null } for a LoRA's metadata. */
export function wordPack(meta = {}) {
    const weight = typeof meta.prompt_weight === 'number' && Number.isFinite(meta.prompt_weight) ? meta.prompt_weight : null;
    const own = splitWords(meta.prompt_words);
    if (own.length) return { words: own, source: 'user', weight };
    const note = String(meta.ai_note || '').match(NOTE_LINE);
    if (note && splitWords(note[1]).length) return { words: splitWords(note[1]), source: 'note', weight };
    const trained = listWords(meta.trainedWords || []);
    return { words: trained, source: trained.length ? 'trained' : '', weight };
}

/** The user's packs [{ name, words: [...], weight }], the default first; older metadata: its single fields. */
export function wordPacks(meta = {}) {
    const weightOf = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);
    const list = Array.isArray(meta.prompt_packs) ? meta.prompt_packs
        : (meta.prompt_words || weightOf(meta.prompt_weight) !== null ? [{ name: '', words: meta.prompt_words, weight: meta.prompt_weight }] : []);
    return list.map(pack => ({ name: String(pack?.name || ''), words: splitWords(pack?.words), weight: weightOf(pack?.weight) }))
        .filter(pack => pack.words.length || pack.weight !== null);
}

/** The words the LoRA comes with, not the user's: the note's "触发词：" line, else Civitai's or a link's. */
export function officialWords(meta = {}) {
    return wordPack({ ...meta, prompt_words: '' }).words;
}

/**
 * The same by what belongs together: [{ words, loose }]. Civitai lists single words, any of which may do (`loose` when
 * there are several), and whole prompts to pick one of, each a set of its own.
 */
export function officialSets(meta = {}) {
    const { words, source } = wordPack({ ...meta, prompt_words: '' });
    if (source !== 'trained') return words.length ? [{ words, loose: false }] : [];
    const entries = [meta.trainedWords].flat().filter(item => typeof item === 'string').map(splitWords);
    const single = splitWords(entries.filter(entry => entry.length === 1).join(','));
    return [...(single.length ? [{ words: single, loose: single.length > 1 }] : []),
        ...entries.filter(entry => entry.length > 1).map(entry => ({ words: entry, loose: false }))];
}

/** Every word any pack of the LoRA has, with the words it comes with: what taking it out of a prompt looks for. */
export function everyWord(meta = {}) {
    return splitWords([...wordPacks(meta).flatMap(pack => pack.words), ...wordPack(meta).words].join(','));
}

/** The index of the pack `text` holds: the first with all its words in, else the one with most in, else 0. */
export function activePack(packs, text) {
    const counts = packs.map(pack => pack.words.filter(word => wordIn(text, word)).length);
    const whole = packs.findIndex((pack, index) => pack.words.length && counts[index] === pack.words.length);
    if (whole >= 0) return whole;
    const most = Math.max(0, ...counts);
    return most ? counts.indexOf(most) : 0;
}

const plain = entry => entry.trim().replace(/^\((.*?)(?::\s*-?[\d.]+)?\)$/s, '$1').trim().toLowerCase();

/** The prompt cut at commas and line ends: [{ start, end }] of each entry, separators between them. */
function entries(text) {
    const found = [];
    let start = 0;
    for (let at = 0; at <= text.length; at++) {
        if (at === text.length || /[,，\n]/.test(text[at])) {
            found.push({ start, end: at });
            start = at + 1;
        }
    }
    return found;
}

/** Whether `word` stands in `text` as a word of its own (not inside a longer one). */
export function wordIn(text, word) {
    const wanted = String(word || '').trim();
    if (!wanted) return false;
    const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu').test(String(text ?? ''));
}

/** `text` with the words not in it yet put at its end after a comma: { text, added }. */
export function addWords(text, words) {
    const old = String(text ?? '');
    const added = splitWords(words.join(',')).filter(word => !wordIn(old, word));
    if (!added.length) return { text: old, added };
    const body = old.replace(/[\s,，]+$/, '');
    const tail = old.slice(body.length).includes('\n') ? '\n' : '';
    return { text: (body ? `${body}, ` : '') + added.join(', ') + tail, added };
}

/** `text` without its entries that are one of `words` (with a separator beside each): { text, removed }. */
export function removeWords(text, words) {
    let out = String(text ?? '');
    const wanted = new Set(words.map(word => String(word).trim().toLowerCase()).filter(Boolean));
    const removed = [];
    for (;;) {
        const list = entries(out);
        const index = list.findIndex(item => wanted.has(plain(out.slice(item.start, item.end))));
        if (index < 0) break;
        const item = list[index];
        removed.push(out.slice(item.start, item.end).trim());
        const next = list[index + 1];
        if (next) {
            let end = next.start;
            // An entry on a line of its own ("word,⏎"): its line goes with it.
            if (out[item.end] !== '\n' && /(^|\n)[ \t]*$/.test(out.slice(0, item.start))) end += out.slice(end).match(/^[ \t]*\n?/)[0].length;
            const rest = out.slice(end);
            out = out.slice(0, item.start) + (index === 0 ? rest.replace(/^[ \t]+/, '') : rest);
        } else {
            const cut = index > 0 ? list[index - 1].end : item.start;
            out = out.slice(0, cut) + out.slice(item.end);
        }
    }
    return { text: out, removed };
}

/**
 * One edit for a LoRA change: take out the words of `remove` that no `keep` word (the new LoRA's, the
 * other LoRAs' still on) is, then add those of `add`. { text, added, removed }.
 */
export function swapWords(text, { add = [], remove = [], keep = [] }) {
    const kept = new Set([...add, ...keep].map(word => word.toLowerCase()));
    const taken = removeWords(text, remove.filter(word => !kept.has(word.toLowerCase())));
    const put = addWords(taken.text, add);
    return { text: put.text, added: put.added, removed: taken.removed };
}

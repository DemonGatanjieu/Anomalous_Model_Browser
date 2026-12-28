/**
 * A card of the Characters page in words, for the user's AI (ui_cast_ai.js): who it is, the words, the models with what the user
 * noted on them, what is chosen for the picture, every word and number as on the card. And the way back: the lines an AI
 * writes after looking at the picture, read into traits, outfits, poses, styles and a few words about them, and put on the
 * card where it has none like them. No DOM.
 */

import { ITEMS, addTraits, bioOf, controlOf, itemsOf, newItem, noteOf, setBio, traitsOf } from './cast_cards.js';
import { MAX_NOTE_CHARS } from './ai_start_docs.js';
import { modelRefs, partsOf } from './combo_cards.js';
import { translate as t } from './locales.js';

const BIO_CHARS = 420, WORDS_CHARS = 460, ITEM_CHARS = 220;
const cut = (text, most) => { const line = String(text || '').replace(/\s+/g, ' ').trim(); return line.length > most ? `${line.slice(0, most)}…` : line; };

/** The user's note on the model at `path` of `holder` ({ mainModel, loras }), '' for none. */
const noteAt = (holder, path) => noteOf([holder.mainModel, ...(Array.isArray(holder.loras) ? holder.loras : [])].find(model => model?.filename && String(path).replaceAll('\\', '/').endsWith(model.filename)));

/** The models of `holder` a line each; `nameOf(folder, path)`: what AMB calls one. */
function modelLines(holder, nameOf) {
    const { main, loras } = partsOf(holder);
    const [mainRef] = main ? modelRefs(holder) : [];
    const line = (folder, path, said) => t('castBriefModel', { name: nameOf(folder, path), said }) + (noteAt(holder, path) ? t('castBriefNote', { note: noteAt(holder, path) }) : '');
    return [...(mainRef ? [line(...mainRef, t('mainModel'))] : []), ...loras.map(lora => line('loras', lora.path, t('castBriefStrength', { strength: lora.strength ?? 1 })))];
}

/**
 * Card `note` as text. `now`: what is chosen (cast_choice.js); `entries`: [{ label, entry, data }], the same one by one; `extra`: the user's own words
 * for this picture; `family`: the base model it is for, '' when not known.
 */
export function castBrief(note, { entries, extra = '', family = '', nameOf }) {
    const { data, name } = note;
    const models = modelLines(data, nameOf);
    const lines = [t('castBriefWho', { kind: t(`castKind_${data.about}`), name })];
    if (family) lines.push(t('castBriefFamily', { family }));
    if (bioOf(data).trim()) lines.push(t('castBriefBio', { text: cut(bioOf(data), BIO_CHARS) }));
    const words = traitsOf(data).join(', ');
    if (words) lines.push(t('castBriefWords', { text: cut(words, WORDS_CHARS) }));
    if (models.length) lines.push(t('castBriefModels'), ...models);
    if (entries.length) lines.push(t('castBriefChosen'));
    for (const { label, entry, data: held } of entries) {
        const control = controlOf(entry.item);
        const text = cut(entry.item ? entry.item.words : held ? traitsOf(held).join(', ') : '', ITEM_CHARS);
        lines.push(t('castBriefItem', { label, name: entry.name }) + (text ? t('castBriefSays', { text }) : '') + (control ? t('castBriefControl', { kind: t(`castControl_${control.kind}`), id: control.id }) : '')
            + (noteOf(entry.item) ? t('castBriefNote', { note: noteOf(entry.item) }) : ''));
        const own = entry.item || held;
        if (own) lines.push(...modelLines(own, nameOf).map(line => `  ${line}`));
    }
    if (extra.trim()) lines.push(t('castBriefExtra', { text: cut(extra, ITEM_CHARS) }));
    const text = lines.join('\n');
    return text.length > MAX_NOTE_CHARS ? `${text.slice(0, MAX_NOTE_CHARS)}…` : text;
}

// The lines asked of an AI (castAskForm_*), whichever language it kept.
const LABELS = { traits: /^(?:特征|核心提示词|画风词|场景词|traits?|core)/i, outfits: /^(?:服装|衣服|outfits?)/i, poses: /^(?:动作|姿势|poses?)/i, styles: /^(?:画风|styles?)/i, bio: /^(?:小传|设定|bio|about)/i };

/** What an AI's answer has for a card: { traits: words, outfits, poses, styles: [{ name, words }], bio }; null when it has none of it. */
export function readAnswer(text) {
    const answer = { traits: '', outfits: [], poses: [], styles: [], bio: '' };
    for (const raw of String(text || '').split('\n')) {
        const line = raw.replace(/^[\s>*\-#•·\d.、]+/, '').replace(/\*\*|`/g, '');
        const colon = line.search(/[:：]/);
        if (colon < 1 || colon > 14) continue;
        const kind = Object.keys(LABELS).find(key => LABELS[key].test(line)), said = line.slice(colon + 1).trim();
        if (!kind || !said || /^(?:无|没有|none|n\/a|[-….。\s]+)$/i.test(said)) continue;
        if (kind === 'traits') answer.traits = [answer.traits, said].filter(Boolean).join(', ');
        else if (kind === 'bio') answer.bio ||= said;
        else {
            const [name, ...words] = said.split(/\s*[|｜]\s*/);
            answer[kind].push({ name: name.slice(0, 60), words: words.join(', ') });
        }
    }
    return answer.traits || answer.bio || ITEMS.some(kind => answer[kind].length) ? answer : null;
}

/** Puts `answer` on card `data`: traits it lacks, outfits, poses and styles of a new name, the words about them while it has none. Returns how to take it back. */
export function fillAnswer(data, answer) {
    const before = structuredClone(data);
    if (answer.traits) addTraits(data, answer.traits);
    if (data.about === 'character') {
        for (const kind of ITEMS) {
            const had = new Set(itemsOf(data, kind).map(item => item.name));
            const fresh = answer[kind].filter(({ name }) => !had.has(name)).map(({ name, words }) => newItem({ name, words, pic: '' }));
            if (fresh.length) data[kind] = [...itemsOf(data, kind), ...fresh];
        }
    }
    if (answer.bio && !bioOf(data).trim()) setBio(data, answer.bio);
    return () => {
        for (const key of Object.keys(data)) if (!(key in before)) delete data[key];
        Object.assign(data, before);
    };
}

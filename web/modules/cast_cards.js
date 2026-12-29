/**
 * What the cards of the Characters page (设定集) hold beside a combo's words and models: a character's `outfits`, `poses` and
 * `styles`, each [{ id, name, words, pic, loras?, mainModel?, note?, control_ref? }], the `refs` anyone's card has to
 * look at, `bio`, who it is of in the user's words, `ecosystem`, the base model it is for when the user said so, a `note` on each
 * model (`model_notes`, { path: note }, where the card is a group of nodes, which stay as they are), and `said`, the prompt of
 * the picture it was made from. All of these may be missing: a card of before is one without
 * them. A card's own words are its traits, shown one by one; one added goes behind them, one taken out leaves the rest as
 * written. Also what a piece of a prompt is about, which is how a picture becomes a card. No DOM.
 */

import { MAIN_FOLDERS, PARTS, pathOf, piecesOf, wordSlots } from './combo_cards.js';
import { STRUCTURED, slashes } from './combo_slots.js';
import { isQualityTag, joinWords } from './prompt_composition.js';
import { promptTagsOf, tagWeight } from './prompt_tags.js';

/** What a character has several of. */
export const ITEMS = ['outfits', 'poses', 'styles'];
export const isCast = data => PARTS.includes(data?.about);

export const itemsOf = (data, kind) => (Array.isArray(data?.[kind]) ? data[kind].filter(item => item?.id && item.name) : []);

/** What an outfit or a pose puts into the prompt: the words it was given, else its name; what a skeleton shows needs no name in it. */
export const itemWords = item => (item ? String(item.words || '').trim() || (controlOf(item) ? '' : item.name) : '');

export const newItem = item => ({ id: Math.random().toString(36).slice(2, 10), ...item });

const textOf = value => (typeof value === 'string' ? value : '');

export const BIO_CHARS = 2000;
/** Who card `data` is of, in the user's words; a card of before has them in its combo's note. */
export const bioOf = data => (typeof data?.bio === 'string' ? data.bio : textOf(data?.note));
export function setBio(data, text) { data.bio = text; }

export const NOTE_CHARS = 300;
/** What the user wrote down about a model, or about a style of a character. */
export const noteOf = thing => textOf(thing?.note);
/** `text` as the note of `thing`; an empty one leaves no trace in the file. */
export function setNote(thing, text) {
    if (text.trim()) thing.note = text;
    else delete thing.note;
}
/** The user's note on the model at `path` of `holder`, a card or an item of one; '' for none. */
export function noteAt(holder, path) {
    const at = slashes(path);
    if (holder.kind === STRUCTURED) return textOf(holder.model_notes?.[at]);
    return noteOf([holder.mainModel, ...(Array.isArray(holder.loras) ? holder.loras : [])].find(model => slashes(pathOf(model)) === at));
}
/** `text` as the note on the model at `path` of node group `data`, beside its nodes. */
export function setNoteAt(data, path, text) {
    const notes = { ...data.model_notes, [slashes(path)]: text };
    if (!text.trim()) delete notes[slashes(path)];
    if (Object.keys(notes).length) data.model_notes = notes;
    else delete data.model_notes;
}

const CONTROLS = ['pose', 'depth', 'draft'];
/** What of the control library a pose is bound to, { id, kind: 'pose' | 'depth' | 'draft', name }; null for none. */
export function controlOf(pose) {
    const { id, kind, name } = pose?.control_ref || {};
    return typeof id === 'string' && id && CONTROLS.includes(kind) ? { id, kind, name: textOf(name) } : null;
}
export function setControl(pose, control) {
    if (control) pose.control_ref = { id: control.id, kind: control.kind, name: control.name || '' };
    else delete pose.control_ref;
}

/** The base model the user said card `data` is for, '' while it goes by its models. */
export const chosenFamily = data => textOf(data?.ecosystem).trim();
export function chooseFamily(data, family) {
    if (family) data.ecosystem = family;
    else delete data.ecosystem;
}
/** The base model `refs` ([[folder, path]]) are of: the main model's, else the one all the others agree on; '' when that is not known. */
export function familyOfRefs(refs, familyOf) {
    const families = of => refs.filter(([folder]) => MAIN_FOLDERS.includes(folder) === of).map(ref => familyOf(...ref)).filter(Boolean);
    const [main] = families(true), others = new Set(families(false));
    return main || (others.size === 1 ? [...others][0] : '');
}

/** Where a card's own words are: its prompt; in a node group the boxes of its positive prompt, and beside them what was added here. */
export function places(data) {
    if (data.kind !== STRUCTURED) return [{ get: () => String(data.promptEn || ''), set: (text) => { data.promptEn = text; } }];
    const values = data.values || {};
    return [...wordSlots(data.structure, values).map(slot => ({ get: () => String(values[slot.id] || ''), set: (text) => { values[slot.id] = text; } })),
        { get: () => String(data.traits || ''), set: (text) => { data.traits = text; } }];
}

/**
 * What else stands in the card's prompts, each with words in it: { negative, name, get, set }. Its negative prompt; in a node group also a
 * box that does not say what it is for, by the `name` it has.
 */
export function besides(data) {
    if (data.kind !== STRUCTURED) {
        return String(data.promptNegative || '').trim() ? [{ negative: true, name: '', get: () => data.promptNegative, set: (text) => { data.promptNegative = text; } }] : [];
    }
    const values = data.values || {}, own = wordSlots(data.structure, values);
    return (data.structure?.slots || []).filter(slot => slot.kind === 'text' && !own.includes(slot) && String(values[slot.id] ?? '').trim())
        .map(slot => ({ negative: slot.role === 'negative', name: textOf(slot.label), get: () => String(values[slot.id]), set: (text) => { values[slot.id] = text; } }));
}

/** The card's words piece by piece, each once. */
export const traitsOf = data => [...new Set(places(data).flatMap(place => piecesOf(place.get()).pieces))];

/** Puts the pieces of `text` the card does not have yet behind its words. */
export function addTraits(data, text) {
    const had = new Set(traitsOf(data).map(piece => piece.toLowerCase()));
    const more = piecesOf(text).pieces.filter(piece => !had.has(piece.toLowerCase()));
    const place = places(data).at(-1);
    if (more.length) place.set(joinWords([place.get(), ...more]));
}

const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `text` without its piece or word `gone`; the others stay as they are written. */
function without(text, gone) {
    const { pieces, sentences } = piecesOf(text);
    const [before, after] = sentences ? ['(^|[,，、。.!！?？\\n]\\s*)', '(?:\\s*[,，、]\\s*|\\s+|$|(?<=[。.!！?？]))'] : ['(^|[,，、\\n])\\s*', '\\s*(?:[,，、]|(?=\\n|$))'];
    const left = text.replace(new RegExp(before + escaped(gone) + after), '$1');
    return left === text ? joinWords(pieces.filter(piece => piece !== gone)) : left.replace(/^[\s,，、]+|[\s,，、]+$/g, '');
}

/** Takes the piece `trait` out of the card's words. */
export function dropTrait(data, trait) {
    const place = places(data).find(one => piecesOf(one.get()).pieces.includes(trait));
    if (place) place.set(without(place.get(), trait));
}

const coreOf = word => tagWeight(word).core.toLowerCase();
const wordsIn = text => piecesOf(text).pieces.flatMap(piece => promptTagsOf(piece)); // tag by tag, behind a sentence too

/** Says of a word whether it stands in `text`, however strong. */
export function holdsWords(text) {
    const has = new Set(wordsIn(text).map(coreOf));
    return word => has.has(coreOf(word));
}

/** `text` without `words`, however strong they stand in it. */
export function withoutWords(text, words) {
    return words.reduce((left, word) => {
        const there = wordsIn(left).find(one => coreOf(one) === coreOf(word));
        return there ? without(left, there) : left;
    }, text);
}

/** Takes `words` out of the card's words. */
export function dropWords(data, words) {
    for (const place of places(data)) {
        const left = withoutWords(place.get(), words);
        if (left !== place.get()) place.set(left);
    }
}

// What a piece of a prompt is surely about.
const WORDS = {
    traits: /\b(\d?(?:girls?|boys?)|solo|woman|man|child|teenager|hair|bangs|ponytail|twintails?|braids?|bun|ahoge|eyes?|pupils|eyelashes|ears?|tail|horns?|wings?|halo|skin|freckles|mole|fangs?|scars?|tattoos?|beard|petite|slender|tall|chubby|muscular|elf|catgirl|fox girl)\b|[发髮眼瞳耳尾翼肤膚]|女孩|男孩|少女|少年|女人|男人/i,
    outfits: /\b(dress|skirt|shirt|blouse|jacket|coat|hoodie|sweater|cardigan|vest|kimono|yukata|hanfu|cheongsam|uniform|serafuku|suit|swimsuit|bikini|pajamas|shorts|pants|trousers|jeans|socks|thighhighs|stockings|pantyhose|leggings|shoes|boots|sneakers|sandals|heels|barefoot|gloves|hats?|cap|beret|hood|ribbons?|bow|hairpin|hairband|headphones|scarf|necktie|choker|necklace|earrings?|glasses|cape|cloak|apron|sleeves|collar|belt|armou?r|clothes|outfit|obi)\b|[裙衣衫裤褲帽靴鞋袜襪]|制服|和服|西装|水手服/i,
    poses: /\b(sitting|standing|lying|kneeling|crouching|squatting|leaning|running|walking|jumping|dancing|flying|sleeping|reading|eating|drinking|holding|carrying|waving|reaching|stretching|hugging|pointing|arms?|hands? (?:on|in|up|behind)|crossed legs|looking (?:at|back|up|down|away)|from (?:above|below|behind|side)|smil(?:e|ing)|grin|laugh(?:ing)?|crying|tears|blush|frown|pout|open mouth|closed eyes|wink|head tilt|upper body|full body|cowboy shot|portrait|close-up|profile|contrapposto)\b|[坐站躺跪蹲跑跳走笑哭抱举舉]/i,
    style: /\b(style|artist|by \w+|illustration|painting|painterly|watercolou?r|oil|sketch|lineart|line art|ink|cel shading|shading|flat colou?rs?|pastel|impasto|anime|manga|comic|monochrome|greyscale|grayscale|photo(?:realistic|graphy)?|realistic|3d|render|pixel art|retro|cinematic|film grain|bokeh)\b|^@|[画畫]风|画風|水彩|厚涂/i,
    scene: /\b(background|scenery|outdoors|indoors|landscape|cityscape|sky|clouds?|sun(?:set|rise|light)?|moon(?:light)?|stars?|starry|night|dusk|dawn|twilight|rain|snow|fog|mist|wind|street|road|alley|city|town|village|building|house|room|bedroom|classroom|kitchen|cafe|library|shop|station|train|bridge|window|door|stairs|forest|trees?|field|grass|garden|flowers|petals|mountains?|hill|river|lake|sea|ocean|beach|water|underwater|ruins|castle|temple|shrine|spring|summer|autumn|winter|neon lights?)\b|[街雨雪夜海山林屋窗]|背景/i,
};
const OF_A_CHARACTER = ['poses', 'outfits', 'traits']; // the narrower first: "closed eyes" is how she looks now, a "hair ribbon" is worn

/** What `piece` of a prompt is about: 'traits', 'outfits', 'poses', 'style' or 'scene'; '' when it is not sure. */
function partOfPiece(piece, sentence = false) {
    const { core } = tagWeight(piece);
    if (!sentence && isQualityTag(core)) return 'style';
    const of = kind => WORDS[kind].test(core);
    if (sentence && of('traits')) return 'traits'; // a sentence about someone says where they are as well
    const hers = OF_A_CHARACTER.find(of);
    const others = ['style', 'scene'].filter(of);
    return hers ? (others.length ? '' : hers) : others.length === 1 ? others[0] : '';
}

/** `prompt` sorted by what it is about: { traits, outfits, poses, style, scene, rest }, each a list of its pieces. */
export function sortPrompt(prompt) {
    const sorted = { traits: [], outfits: [], poses: [], style: [], scene: [], rest: [] };
    const { pieces, sentences } = piecesOf(prompt);
    for (const piece of new Set(pieces)) sorted[partOfPiece(piece, sentences) || 'rest'].push(piece);
    return sorted;
}

/** What else the picture's prompt said that the card has nowhere yet: to be added by a press. */
export function leftOver(data) {
    const has = [...traitsOf(data), ...ITEMS.flatMap(kind => itemsOf(data, kind)).flatMap(item => piecesOf(item.words || '').pieces)];
    const { traits, outfits, poses, style, scene, rest } = sortPrompt(data.said || '');
    const first = { style, scene }[data.about] || [...traits, ...outfits, ...poses];
    return [...first, ...rest].filter(piece => !has.includes(piece));
}

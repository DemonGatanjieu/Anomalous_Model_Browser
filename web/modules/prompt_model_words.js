/**
 * The words of the canvas's models in a prompt, for Prompt Studio's "This model" (ui_prompt_model_words.js): the sets
 * a model has (the user's packs, then the trigger words no pack holds), whether a prompt has a set, and putting
 * one in or taking it out again, tag by tag (prompt_tags.js), everything else left as it was. No DOM here.
 */

import { officialWords, wordPacks } from './lora_words.js';
import { insertTags, joinPrompt, promptTagsOf, removeTag, splitPrompt, tagKey } from './prompt_tags.js';

/** [{ name, index, words }] of a model's metadata: `index` is the pack's place in its list, -1 for its own trigger words. */
export function wordSets(meta = {}) {
    const sets = wordPacks(meta).map((pack, index) => ({ name: pack.name, index, words: pack.words })).filter(set => set.words.length);
    const packed = new Set(sets.flatMap(set => set.words).map(tagKey));
    const rest = officialWords(meta).filter(word => !packed.has(tagKey(word)));
    return rest.length ? [...sets, { name: '', index: -1, words: rest }] : sets;
}

const keysOf = text => new Set(promptTagsOf(text).map(tagKey));

/** Whether every one of `words` is a tag of `text`, whatever its weight or case. */
export function hasSet(text, words) {
    const have = keysOf(text);
    return words.length > 0 && words.every(word => have.has(tagKey(word)));
}

/** Those of `words` that are tags of `text`. */
export function wordsIn(text, words) {
    const have = keysOf(text);
    return words.filter(word => have.has(tagKey(word)));
}

/** `text` with the ones of `words` it does not have put at its end. */
export const putSet = (text, words) => insertTags(text, words).value;

/** `text` without the tags of `words`, but for those in `keep` (another set that stays has them). */
export function takeSet(text, words, keep = []) {
    const kept = new Set(keep.map(tagKey));
    const gone = new Set(words.map(tagKey).filter(key => !kept.has(key)));
    let next = joinPrompt(splitPrompt(text));
    for (let index = splitPrompt(next).items.length - 1; index >= 0; index--) {
        if (gone.has(tagKey(splitPrompt(next).items[index].text))) next = removeTag(next, index);
    }
    return next;
}

/**
 * The words of the canvas's models in a prompt, for Prompt Studio's "This model" (ui_prompt_model_words.js) and the
 * packs framed in its boxes (ui_prompt_pack_groups.js): the sets a model has (the user's packs, then the trigger words
 * no pack holds), which of them a prompt has and which of its tags are theirs, all read from the prompt's own text, and
 * putting one in or taking it out again, tag by tag (prompt_tags.js), everything else left as it was. No DOM here.
 */

import { officialSets, wordPacks } from './lora_words.js';
import { insertTags, joinPrompt, promptTagsOf, removeTag, splitPrompt, tagKey } from './prompt_tags.js';

// Words are kept cut at every comma; as tags of a prompt, "(a, b:1.2)" is one.
const asTags = words => promptTagsOf(words.join(', '));

/**
 * [{ name, index, words, loose, nth }] of a model's metadata: `index` is the pack's place in its list, -1 for its own
 * trigger words, of which there may be several sets (`nth` from 1, else 0); `loose`: any one of the words will do.
 */
export function wordSets(meta = {}) {
    const sets = wordPacks(meta).map((pack, index) => ({ name: pack.name, index, words: asTags(pack.words), loose: false, nth: 0 })).filter(set => set.words.length);
    const packed = new Set(sets.flatMap(set => set.words).map(tagKey));
    const own = officialSets(meta).map(set => ({ ...set, words: asTags(set.words).filter(word => !packed.has(tagKey(word))) })).filter(set => set.words.length);
    return [...sets, ...own.map((set, at) => ({ name: '', index: -1, ...set, nth: own.length > 1 ? at + 1 : 0 }))];
}

const keysOf = text => new Set(promptTagsOf(text).map(tagKey));

/** Whether nothing is missing of a pack packsIn() found. */
export const isWhole = pack => pack.loose || !pack.missing.length;

/**
 * Those of `packs` ([{ id, words, loose }]) that `text` has, each with its `missing` words, the whole ones first.
 * One that lacks words counts when it was in before (`before`, a set of ids) or lacks one of five and more, and has a
 * word no whole one has: a common word or two typed by hand are not a pack.
 */
export function packsIn(text, packs, before = new Set()) {
    const have = keysOf(text);
    const found = packs.map(pack => ({ ...pack, missing: pack.words.filter(word => !have.has(tagKey(word))) }))
        .filter(pack => pack.missing.length < pack.words.length);
    const whole = found.filter(isWhole);
    const theirs = new Set(whole.flatMap(pack => pack.words).map(tagKey));
    const partly = found.filter(pack => !isWhole(pack) && (before.has(pack.id) || (pack.missing.length === 1 && pack.words.length > 4))
        && pack.words.some(word => have.has(tagKey(word)) && !theirs.has(tagKey(word))));
    return [...whole, ...partly];
}

/**
 * `tags` in runs, in their order: [{ pack, from, to }] (`to` the run's last tag), `pack` one of `found` (packsIn) or
 * null for a tag of none. A word several packs have goes with the words beside it, to a whole pack before another.
 */
export function packRuns(tags, found) {
    const words = new Map(found.map(pack => [pack, new Set(pack.words.map(tagKey))]));
    const owners = tags.map(tagKey).map((key) => {
        const all = found.filter(pack => words.get(pack).has(key));
        const whole = all.filter(isWhole);
        return whole.length ? whole : all;
    });
    const runs = [];
    for (let from = 0; from < tags.length; from = runs.at(-1).to + 1) {
        let run = { pack: null, from, to: from };
        for (const pack of owners[from]) {
            let to = from;
            while (owners[to + 1]?.includes(pack)) to++;
            if (!run.pack || to > run.to) run = { pack, from, to };
        }
        runs.push(run);
    }
    return runs;
}

/** Those of `words` that are tags of `text`. */
export function wordsIn(text, words) {
    const have = keysOf(text);
    return words.filter(word => have.has(tagKey(word)));
}

/** `text` with the ones of `words` it does not have put at its end. */
export const putSet = (text, words) => insertTags(text, words).value;

/** `text` with what `pack` (of `found`) misses put after its last word there. */
export function fillPack(text, pack, found) {
    const run = packRuns(splitPrompt(text).items.map(item => item.text), found).findLast(item => item.pack === pack);
    return insertTags(text, pack.missing, run ? run.to + 1 : null).value;
}

/** `text` without `pack` (of `found`), but for the words another one found has too. */
export const takePack = (text, pack, found) => takeSet(text, pack.words, found.filter(other => other !== pack).flatMap(other => other.words));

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

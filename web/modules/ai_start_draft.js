/**
 * What is being written for a task not started yet: the words, the way to start picked for them
 * (ai_start_scenes.js), pictures and notes brought along. One for the page, held in memory only, so it
 * stays as the start is redrawn, folded into the canvas card, taken to the desktop window or opened
 * big again (ui_copilot_home.js, ui_ai_float_start.js), and gone once the task is made.
 * A start's ready sentence (`filled`) gives way to the next one's; the user's own words never do.
 */

const EMPTY = () => ({ text: '', filled: '', start: '', pictures: [], notes: [] });

export const startDraft = EMPTY();

/** The sentence a start put in is still there as it was: alone, or under the user's own words. */
export const holdsFilled = draft => Boolean(draft.filled) && (draft.text === draft.filled || draft.text.endsWith(`\n${draft.filled}`));

/** The user's own words in the box, a start's untouched sentence left out. */
export function ownWords(draft) {
    return (holdsFilled(draft) ? draft.text.slice(0, -draft.filled.length) : draft.text).trimEnd();
}

/**
 * Puts a start's `sentence` in and returns the words now in the box: alone when there are no own words, else under
 * them; an `example` of what to write adds nothing to words already written.
 */
export function fillDraft(draft, sentence, example = false) {
    const own = ownWords(draft);
    const adds = !own || !example;
    draft.text = own ? [own, ...(adds ? [sentence] : [])].join('\n') : sentence;
    draft.filled = adds ? sentence : '';
    return draft.text;
}

export function clearStartDraft() {
    Object.assign(startDraft, EMPTY());
}

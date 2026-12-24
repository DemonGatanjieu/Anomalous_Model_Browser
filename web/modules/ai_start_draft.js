/**
 * What is being written for a task not started yet: the words, the way to start picked for them
 * (ai_start_scenes.js), pictures and notes brought along, and the `things` handed over from elsewhere in
 * Anomalous (ui_ai_handoff.js handOver; `handed`: something was; `ask`: a question about the canvas to put in
 * when the box shows). One for the page, held in memory only, so it stays as the start is redrawn, folded into
 * the canvas card, taken to the desktop window or opened big again (ui_copilot_home.js, ui_ai_float_start.js), and gone once the task is made.
 * A start's ready sentence (`filled`) gives way to the next one's; the user's own words never do.
 */

const NOTHING = { text: '', filled: '', start: '', handed: false, ask: '' };

export const startDraft = { ...NOTHING, pictures: [], notes: [], things: [] };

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
    for (const list of [startDraft.pictures, startDraft.notes, startDraft.things]) list.length = 0; // the box holds these very lists
    Object.assign(startDraft, NOTHING);
}

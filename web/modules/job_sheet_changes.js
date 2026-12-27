/**
 * What each frame of the job sheet's editor changes (ui_job_sheet_frame_list.js says it in a line and marks it in the
 * frame's boxes): the first frame against the canvas, every other against the first frame, box by box and part by
 * part (between commas, lines and sentences). A box left empty runs with the canvas's words (job_sheet_frames.js),
 * so those are what it counts as. Pure.
 */

const BREAKS = /([,，;；。！？\n]+|[.!?]+(?=\s|$))/; // the full stop of a sentence, not the one of 1.2

/** The parts of a prompt, trimmed, in order. */
export const partsOf = text => String(text || '').split(BREAKS).filter((_, at) => at % 2 === 0).map(part => part.trim()).filter(Boolean);

/**
 * `text` against `base`: {pieces ([{text, own}]: its parts, those `base` lacks its own), added, removed (parts of
 * `base` it lacks), shared (whether the two have any part in common), same}.
 */
export function wordsChange(text, base) {
    const parts = partsOf(text);
    const before = partsOf(base);
    const left = new Map();
    for (const part of before) left.set(part, (left.get(part) || 0) + 1);
    const pieces = parts.map((part) => {
        const there = left.get(part) || 0;
        if (there) left.set(part, there - 1);
        return { text: part, own: !there };
    });
    const added = pieces.filter(piece => piece.own).map(piece => piece.text);
    return { pieces, added, removed: [...left].flatMap(([part, count]) => Array(count).fill(part)),
        shared: added.length < pieces.length, same: parts.length === before.length && parts.every((part, at) => part === before[at]) };
}

const written = (frame, box) => String(frame.values?.[box.key] ?? '').trim();
const runsWith = (frame, box) => written(frame, box) || String(box.text || '').trim();

/** How many of `texts` have each part. */
export function partCounts(texts) {
    const often = new Map();
    for (const text of texts) for (const part of new Set(partsOf(text))) often.set(part, (often.get(part) || 0) + 1);
    return often;
}

/** `parts`, the ones only one text has (`often`: partCounts) first: what sets it apart shows even where the end is cut off. */
export const ownFirst = (parts, often) => [...parts.filter(part => often.get(part) === 1), ...parts.filter(part => often.get(part) !== 1)];

/**
 * What each of `frames` changes in `boxes` ({key, text (the canvas's words), …}): {skipped (without words of its own,
 * so left out of the run), same, boxes: [{box, …wordsChange}]}.
 */
export function frameChanges(frames, boxes) {
    const bare = frames.map(frame => boxes.every(box => !written(frame, box)));
    const texts = boxes.map(box => frames.map(frame => runsWith(frame, box)));
    const often = texts.map(partCounts);
    return frames.map((_, at) => {
        const changes = boxes.map((box, index) => {
            const change = wordsChange(texts[index][at], at ? texts[index][0] : box.text);
            return { box, ...change, added: ownFirst(change.added, often[index]) };
        });
        return { skipped: bare[at] && (at > 0 || !bare.every(Boolean)), same: changes.every(change => change.same), boxes: changes };
    });
}

/** `pieces` to show: a frame's own and the one on each side, null where others are left out. */
export function nearOwn(pieces) {
    const near = pieces.map((piece, at) => piece.own || pieces[at - 1]?.own || pieces[at + 1]?.own);
    return pieces.map((piece, at) => (near[at] ? piece : null)).filter((piece, at) => piece || at === 0 || near[at - 1]);
}

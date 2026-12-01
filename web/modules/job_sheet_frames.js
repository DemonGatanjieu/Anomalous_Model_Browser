/**
 * The job sheet's frames (分镜) into the rows it runs (api/job_sheets.py), as they are written: what a frame shows is
 * what it runs. A frame's words take the place of the canvas's positive prompt box (the one picked in the run
 * settings when the canvas has several, else its first), and its negative, when it has one, the place of the
 * negative boxes. A new sheet's first frame is the canvas's own words; the next frame starts as a copy of the last.
 * Frames without words are left out; none left, the canvas runs as it is. Every row keeps the frame's words as its
 * label. Pure.
 */

const words = value => String(value || '').trim();

/** A frame of `text` and `negative` (none when empty). */
function frameOf(text, negative) {
    return negative ? { text, negative } : { text };
}

/** A new sheet's first frame: the canvas's positive box (`box`, else its first) and its negative, as they are. */
export function firstFrame(canvas, box = null) {
    return frameOf(String((box || canvas.positives[0])?.text ?? ''), String(canvas.negatives[0]?.text ?? ''));
}

/** The frame + adds: the last frame's words and negative, to change what differs. */
export function nextFrame(frames) {
    const last = frames.at(-1) || {};
    return frameOf(String(last.text ?? ''), String(last.negative ?? ''));
}

/**
 * The rows of `frames` ([{text, count?, negative?}]) for the server, with the words each writes (`texts`, for the
 * language check): {rows, texts}. `plan`: {count, target (a positive box picked, or null), positives (the canvas's
 * positive boxes)}. Throws when frames have words and the canvas has no positive box for them.
 */
export function sheetRowsOf(frames, plan) {
    const count = plan.count;
    const given = (frames || []).filter(frame => words(frame.text));
    if (!given.length) return { rows: [{ count }], texts: [] };
    const box = plan.target || plan.positives?.[0];
    if (!box) throw new Error('no positive box');
    const rows = given.map((frame) => {
        const text = words(frame.text);
        const row = { label: text, count: frame.count || count, values: { [box.node]: { [box.name]: text } } };
        const negative = words(frame.negative);
        if (negative) row.negative = negative;
        return row;
    });
    return { rows, texts: rows.map(row => row.label) };
}

/** What a row of an ended sheet wrote: its prompt, the words it put in a box, else its label. */
export function rowWords(row) {
    if (row.prompt) return row.prompt;
    for (const values of Object.values(row.values || {})) {
        const text = values && typeof values === 'object' ? Object.values(values).find(value => typeof value === 'string' && value.trim()) : null;
        if (text) return text;
    }
    return row.label || '';
}

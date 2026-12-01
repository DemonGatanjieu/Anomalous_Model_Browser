/**
 * The job sheet's frames (分镜) into the rows it runs (api/job_sheets.py), as they are written: what a frame shows is
 * what it runs. A sheet changes the canvas boxes it is given (`boxes`, keys of job_sheet_targets.js: by default the
 * first positive and the first negative box); a frame holds its words for each (`values`, by key), and each goes
 * into its box whole; a box a frame leaves empty keeps the canvas's words. A new sheet's first frame is the canvas's
 * own words; the next frame starts as a copy of the last. Frames without words are left out; none left, the canvas
 * runs as it is. Every row keeps its main words (the first positive box's) as its label. Pure.
 */

const words = value => String(value || '').trim();
const positive = box => box.role === 'positive' || box.role === 'both';

/** The boxes a new sheet changes: the canvas's first positive box and its first negative one. */
export function defaultBoxes(canvas) {
    return [canvas.positives[0], canvas.negatives[0]].filter(Boolean).map(box => box.key);
}

/** A frame holding the canvas's words of `keys`, as they are. */
export function firstFrame(canvas, keys) {
    const values = {};
    for (const key of keys) {
        const box = canvas.boxes.find(item => item.key === key);
        if (box) values[key] = box.text;
    }
    return { values };
}

/** The frame + adds: the last frame's words, to change what differs. */
export function nextFrame(frames) {
    return { values: { ...(frames.at(-1)?.values || {}) } };
}

/** A frame's main words: its first positive box's, else the first it has, among `boxes`. */
export function mainWords(frame, boxes) {
    const ordered = [...boxes.filter(positive), ...boxes.filter(box => !positive(box))];
    for (const box of ordered) {
        const text = words(frame.values?.[box.key]);
        if (text) return text;
    }
    return '';
}

/**
 * The rows of `frames` ([{values, count?}]) for the server, with the words they write in boxes that are not
 * negative (`texts`, for the language check): {rows, texts}. `plan`: {count, boxes (the sheet's boxes found on the
 * canvas now: {key, node, name, role})}.
 */
export function sheetRowsOf(frames, plan) {
    const count = plan.count;
    const boxes = plan.boxes || [];
    const rows = [];
    const texts = [];
    for (const frame of frames || []) {
        const values = {};
        for (const box of boxes) {
            const text = words(frame.values?.[box.key]);
            if (!text) continue;
            (values[box.node] ||= {})[box.name] = text;
            if (box.role !== 'negative') texts.push(text);
        }
        if (Object.keys(values).length) rows.push({ label: mainWords(frame, boxes), count: frame.count || count, values });
    }
    return rows.length ? { rows, texts } : { rows: [{ count }], texts: [] };
}

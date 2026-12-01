/**
 * The job sheet's frames (分镜) into the rows it runs (api/job_sheets.py). Each frame's words go where the sheet
 * says, in one of three ways: after the canvas box's own words (the fixed look and characters stay on the canvas;
 * a {slot} or {这里} in them takes the frame's words in its place), instead of them (as the sheet always did),
 * or the canvas as it is. The place is the positive prompt boxes (every one of them, each with its own words) or
 * one box the user picked (job_sheet_targets.js lists them). A negative shared by every frame, and a frame's
 * own, go to the negative boxes the same way. Every row keeps the frame's own words as its label. Pure.
 */

import { promptTagsOf } from './prompt_tags.js';

export const MODES = Object.freeze(['append', 'replace', 'asis']);
const SLOT = /\{\s*(?:slot|这里)\s*\}/gi;

/** Whether `text` has a place ({slot} or {这里}) for a frame's words. */
export const hasSlot = text => /\{\s*(?:slot|这里)\s*\}/i.test(String(text || ''));

/** `text` after `own`, a comma between them unless `own` ends with one. */
function after(own, text) {
    if (!text) return own;
    if (!own) return text;
    return /[,，、;；]\s*$/.test(own) ? `${own} ${text}` : `${own}, ${text}`;
}

/** `words` put into a box holding `base`: after it, in its {slot}, or instead of it (`mode` 'replace'). */
export function composePrompt(base, words, mode) {
    const text = String(words || '').trim();
    if (mode === 'replace') return text;
    const own = String(base || '').trim();
    if (hasSlot(own)) return own.replace(SLOT, text).replace(/,(\s*,)+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '');
    return after(own, text);
}

const sameTag = tag => tag.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * A saved prompt's `words` taken into a frame: after what the frame holds (`now`), less the tags already there or
 * in `beside` (the canvas's words the frame is joined to), so a whole prompt kept from a picture adds only what is
 * new. Only the very same tag is left out (case and spaces aside: another weight is another tag); repeats inside
 * `words` stay as they are. {text, skipped}.
 */
export function takeWords(now, words, beside = []) {
    const seen = new Set([now, ...beside].flatMap(text => promptTagsOf(text || '')).map(sameTag));
    const tags = promptTagsOf(words || '');
    const fresh = tags.filter(tag => !seen.has(sameTag(tag)));
    return { text: after(String(now || '').trim(), fresh.join(', ')), skipped: tags.length - fresh.length };
}

const words = value => String(value || '').trim();

/**
 * The rows of `frames` ([{text, count?, negative?}]) for the server, with the positive words each writes first
 * (`texts`, for the language check): {rows, texts}. `plan`: {mode, count, target ({node, name, text, role}, or
 * null: the positive boxes), positives and negatives ([{node, name, text}], the canvas's boxes), shared (the
 * negative every frame gets)}. Frames without words are left out; none left (or 'asis'): the canvas as it is.
 * Throws when the words have nowhere to go.
 */
export function sheetRowsOf(frames, plan) {
    const count = plan.count;
    const given = (frames || []).filter(frame => words(frame.text));
    if (plan.mode === 'asis' || !given.length) return { rows: [{ count }], texts: [] };
    const target = plan.target || null;
    const positives = plan.positives || [];
    if (!target && plan.mode === 'append' && !positives.length) throw new Error('no positive box');
    const rows = [];
    const texts = [];
    for (const frame of given) {
        const text = words(frame.text);
        const row = { label: text, count: frame.count || count };
        if (target) {
            const put = composePrompt(target.text, text, plan.mode);
            row.values = { [target.node]: { [target.name]: put } };
            texts.push(put);
        } else if (plan.mode === 'replace') {
            row.prompt = text;
            texts.push(text);
        } else {
            row.values = {};
            for (const box of positives) (row.values[box.node] ||= {})[box.name] = composePrompt(box.text, text, 'append');
            texts.push(composePrompt(positives[0].text, text, 'append'));
        }
        const negative = [plan.shared, frame.negative].map(words).filter(Boolean).join(', ');
        if (negative && target?.role !== 'negative') {
            row.negative = plan.mode === 'append' ? composePrompt(plan.negatives?.[0]?.text, negative, 'append') : negative;
        }
        rows.push(row);
    }
    return { rows, texts };
}

/** What the first frame writes, to check before starting: {positive, negative} ('' for none), or null. */
export function previewOf(frames, plan) {
    try {
        const { rows, texts } = sheetRowsOf(frames, plan);
        if (!texts.length) return null;
        return { positive: texts[0], negative: rows[0].negative || '' };
    } catch {
        return null;
    }
}

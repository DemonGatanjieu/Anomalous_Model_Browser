/**
 * The job sheet frame Prompt Studio edits (任务单 ↔ 提示词栏 ↔ 画布), and which of its boxes. While the job sheet's
 * editor shows, its frame worked on is always linked (ui_job_sheet_frame_cards.js); a box of it pressed in the
 * sheet, a tab of Prompt Studio's, or the canvas node of that box picked makes it the box worked on, and the
 * studio (ui_prompt_target.js) shows that box while the sheet marks it. A prompt node outside the sheet picked on
 * the canvas turns the studio away to that node (`studioAway(true)`), the frame staying linked; any of the ways
 * above brings it back. One link at a time; the editor gone (closed, started, another canvas) lets it go. A link:
 * { frame, label() (the frame's number now), boxes() ([{key, role, name}]), read(key), write(key, value), pair()
 * ({positive, negative}), can(step), step(step) }. No DOM here.
 */

let link = null;
let box = ''; // the key of the box worked on ('' or one the frame lacks: its first)
let away = false; // the studio turned to a canvas node outside the sheet
let studios = 0; // Prompt Studio prompt sides open now
const listeners = new Set();

function tell() {
    for (const listener of [...listeners]) listener(link);
}

/** Makes `next` the frame Prompt Studio edits, at its box `key` (the one worked on before when left out); a studio
 * turned away comes back to it. */
export function linkFrame(next, key = box) {
    if (link === next && box === key && !away) return;
    link = next;
    box = key;
    away = false;
    tell();
}

/** Lets the link go: any link, or only `which` (a link, or a test on one) when it is the one. */
export function unlinkFrame(which = null) {
    if (!link) return;
    if (which && !(typeof which === 'function' ? which(link) : which === link)) return;
    link = null;
    away = false;
    tell();
}

/** The frame Prompt Studio edits, or null. */
export const linkedFrame = () => link;

/** The key of the frame's box worked on ('' for its first). */
export const linkedBox = () => box;

/** Prompt Studio turned to a canvas node outside the sheet (true), the frame staying linked. */
export function studioAway(on) {
    if (away === on || !link) return;
    away = on;
    tell();
}

/** `listener(link)` whenever the link, its box, the studio turned away or the studios open change; gives back the way to stop. */
export function onFrameLink(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** A Prompt Studio prompt side opened (a frame shows it is linked only while one is); gives back its closing. */
export function attachStudio() {
    studios += 1;
    tell();
    let open = true;
    return () => {
        if (!open) return;
        open = false;
        studios -= 1;
        tell();
    };
}

/** Whether Prompt Studio is open to edit a linked frame. */
export const studioOpen = () => studios > 0;

/** Whether Prompt Studio, open, shows the linked frame now (not turned away). */
export const studioOnFrame = () => studios > 0 && Boolean(link) && !away;

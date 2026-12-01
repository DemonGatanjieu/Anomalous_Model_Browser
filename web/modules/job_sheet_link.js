/**
 * The job sheet frame Prompt Studio edits (任务单 ↔ 提示词栏). The job sheet's frame cards
 * (ui_job_sheet_frame_cards.js) link a frame when one of its boxes is pressed or focused, or its
 * Prompt Studio button is; Prompt Studio's prompt side (ui_prompt_target.js) then shows that frame's boxes and
 * writes them back through the link. One link at a time; either side lets it go (another frame, a prompt node picked
 * on the canvas, the studio's ✕, the frame removed, the editor gone). A link: { frame, label() (the frame's number
 * now), boxes() ([{key, role, name}]), read(key), write(key, value), pair() ({positive, negative}), can(step),
 * step(step) }. No DOM here.
 */

let link = null;
let studios = 0; // Prompt Studio prompt sides open now
const listeners = new Set();

function tell() {
    for (const listener of [...listeners]) listener(link);
}

/** Makes `next` the frame Prompt Studio edits. */
export function linkFrame(next) {
    if (link === next) return;
    link = next;
    tell();
}

/** Lets the link go: any link, or only `which` (a link, or a test on one) when it is the one. */
export function unlinkFrame(which = null) {
    if (!link) return;
    if (which && !(typeof which === 'function' ? which(link) : which === link)) return;
    link = null;
    tell();
}

/** The frame Prompt Studio edits, or null. */
export const linkedFrame = () => link;

/** `listener(link)` whenever the link or the studios open change; gives back the way to stop. */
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

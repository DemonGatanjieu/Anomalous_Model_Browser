/**
 * Where the canvas looks while Tab shows a choice (tab_ghost.js): the view stays as it is as long as the chosen
 * nodes are in sight, moves as little as it takes when they are not, and glides there. The boxes shown before
 * count too, so a view that has moved once has no need to go back. Pure apart from `glide`, which writes the
 * view of the canvas it is given. A view is {scale, offset: [x, y]}, as LiteGraph's `ds` has it: a point lies at
 * (point + offset) * scale; a box is [left, top, right, bottom].
 */

const MARGIN = 40;     // px kept free around what is shown
const LEAST_SCALE = 0.35;
const GLIDE = 180;     // ms

const around = boxes => [0, 1, 2, 3].map(at => Math[at < 2 ? 'min' : 'max'](...boxes.map(box => box[at])));
const onScreen = ({ scale, offset }, box) => box.map((value, at) => (value + offset[at % 2]) * scale);
const scaleFor = (box, area) => Math.min((area[2] - area[0] - 2 * MARGIN) / (box[2] - box[0]), (area[3] - area[1] - 2 * MARGIN) / (box[3] - box[1]));

/** The view from `view` that shows all of `boxes` in `area` (px), and `before` (those shown earlier) with them where they fit; `view` itself when `boxes` are in sight. */
export function viewOf(view, boxes, area, before = []) {
    const seen = onScreen(view, around(boxes));
    if (seen.every((value, at) => (at < 2 ? value >= area[at] - 1 : value <= area[at] + 1))) return view;
    const all = around([...boxes, ...before]);
    const box = scaleFor(all, area) >= Math.min(LEAST_SCALE, view.scale) ? all : around(boxes);
    const scale = Math.min(view.scale, Math.max(LEAST_SCALE, scaleFor(box, area)));
    const offset = view.offset.map((value, at) => {
        const [from, to] = [(box[at] + value) * scale, (box[at + 2] + value) * scale];
        const least = area[at] + MARGIN, most = area[at + 2] - MARGIN;
        return value + (from < least ? least - from : to > most ? Math.max(most - to, least - from) : 0) / scale;
    });
    return { scale, offset };
}

/** The one of `spots` ([left, top] px) where a list of `size` hides least of `boxes`; the earlier one when they are alike. */
export function clearest(spots, [width, height], boxes) {
    const hidden = ([left, top]) => boxes.reduce((sum, box) => sum
        + Math.max(0, Math.min(left + width, box[2]) - Math.max(left, box[0])) * Math.max(0, Math.min(top + height, box[3]) - Math.max(top, box[1])), 0);
    return spots.map(spot => [spot, hidden(spot)]).reduce((best, next) => (next[1] < best[1] - 1 ? next : best))[0];
}

let going = null; // {view, to, set, frame}: the glide under way

const viewNow = view => ({ scale: view.ds.scale, offset: [...view.ds.offset] });
/** Whether two views are the same. */
export const alike = (a, b) => Math.abs(a.scale - b.scale) < 1e-6 && a.offset.every((value, at) => Math.abs(value - b.offset[at]) < 1e-3);

/** Where the canvas `view` looks, or is on its way to. */
export const viewGoal = view => (going?.view === view && alike(viewNow(view), going.set) ? going.to : viewNow(view));

export function stopGlide() {
    if (going) cancelAnimationFrame(going.frame);
    going = null;
}

function look(view, { scale, offset }) {
    view.ds.scale = scale;
    [view.ds.offset[0], view.ds.offset[1]] = offset;
    view.setDirty?.(true, true);
}

/** Moves `view` to `to` in a short glide; it ends at once when the user moves the canvas meanwhile. */
export function glide(view, to) {
    if (alike(viewGoal(view), to)) return;
    stopGlide();
    const from = viewNow(view);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return look(view, to);
    const start = performance.now();
    const own = going = { view, to, set: from, frame: 0 };
    const step = (now) => {
        if (going !== own) return;
        if (!alike(viewNow(view), own.set)) return stopGlide();
        const part = Math.min(1, Math.max(0, now - start) / GLIDE), eased = 1 - (1 - part) ** 3;
        own.set = part === 1 ? to : { scale: from.scale + (to.scale - from.scale) * eased, offset: from.offset.map((value, at) => value + (to.offset[at] - value) * eased) };
        look(view, own.set);
        own.frame = part === 1 ? 0 : requestAnimationFrame(step);
        if (part === 1) going = null;
    };
    own.frame = requestAnimationFrame(step);
}

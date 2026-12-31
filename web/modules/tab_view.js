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
const EDGE = 8;        // px the list keeps from the border,
const GAP = 10;        // and from a node
const COVER = 6000;    // a node the list lies on weighs this much and each px² of it hidden 1,
const MAIN = 4;        // so many times that for what is chosen,
const FAR = 20;        // and each px away from the node this much
const STAY = 6000;     // the list keeps its place for as little as this
const NEAREST = 12;    // of the other nodes, beside as many it looks for a place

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

/** How far box `b` lies from box `a`. */
const gap = (a, b) => Math.hypot(Math.max(a[0] - b[2], b[0] - a[2], 0), Math.max(a[1] - b[3], b[1] - a[3], 0));
const shared = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Where a list of `size` stands in `area` (px, as all boxes here): by `anchor`, off `main` (what it is about) before all, then off `rest`
 * (whatever else is there), rather a few hundred px away than on a node; `last` ([x, y] from the anchor), where it stood, unless another place is
 * clearly better. {spot: [left, top], free: whether it is off `main`}
 */
export function standing([width, height], area, anchor, main, rest = [], last = null) {
    const [left, top, right, bottom] = anchor;
    const others = rest.filter(box => shared(box, area)).sort((a, b) => gap(anchor, a) - gap(anchor, b));
    const all = [anchor, ...main, ...others.slice(0, NEAREST)];
    const xs = all.flatMap(box => [box[0], box[2] - width, box[0] - GAP - width, box[2] + GAP]);
    const ys = all.flatMap(box => [box[1], box[3] - height, box[1] - GAP - height, box[3] + GAP]);
    const under = bottom + GAP, over = top - GAP - height;
    const weigh = ([x, y]) => {
        const spot = [Math.max(area[0] + EDGE, Math.min(x, area[2] - width - EDGE)), Math.max(area[1] + EDGE, Math.min(y, area[3] - height - EDGE))];
        const list = [...spot, spot[0] + width, spot[1] + height];
        const hides = boxes => boxes.map(box => shared(list, box)).reduce((sum, hidden) => sum + (hidden && COVER + hidden), 0);
        const chosen = hides(main), covered = MAIN * chosen + hides(others);
        return { spot, free: !chosen, covered, cost: covered + FAR * gap(anchor, list) };
    };
    const best = [[left, under], [right - width, under], [left, over], [right - width, over], [left - GAP - width, top], [right + GAP, top], ...xs.flatMap(x => ys.map(y => [x, y]))]
        .map(weigh).reduce((one, next) => (next.cost < one.cost - 1 ? next : one));
    const kept = last && weigh([left + last[0], top + last[1]]);
    return kept && kept.cost <= best.cost + STAY && kept.covered <= best.covered ? kept : best;
}

/** As viewOf, with a place for a list of `size` (px) off `boxes`, the first being what it stands by: where there is none, room is made under them or on their left. */
export function viewWith(view, boxes, area, size, before = []) {
    const goal = viewOf(view, boxes, area, before), seen = boxes.map(box => onScreen(goal, box));
    if (standing(size, area, seen[0], seen).free) return goal;
    const [left, top, right, bottom] = area;
    const [under, beside] = [[left, top, right, bottom - size[1] - GAP - EDGE], [left + size[0] + GAP + EDGE, top, right, bottom]].map(room => viewOf(goal, boxes, room, before));
    return beside.scale > under.scale ? beside : under;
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

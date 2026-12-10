/**
 * The selected node's picture size, as its own boxes allow it (ui_node_size.js): its width and height
 * boxes, a value brought onto a box's step from its minimum and kept within its range (the step read as
 * ComfyUI's front end reads it), the size turned round, and a size of another shape (1:1, 3:4, …) about as
 * large as the one there. Nothing here writes to the canvas.
 */

export const RATIOS = [[1, 1], [3, 4], [4, 3], [9, 16], [16, 9]];
const ROUND = 64; // sizes a model's training buckets use (1024, 896 × 1152, 768 × 1344), when the box's step goes into it
const SAME_SHAPE = 0.03; // how far a size may be from a ratio to count as it
const ROUND_SLACK = 0.045; // how much further off shape and pixels a ROUND size may be and still be taken (896 × 1152 for 3:4)

/** A number box's step, as ComfyUI's front end reads it: step2, else a legacy step over 10 is ten times the step. */
export function stepOf(widget) {
    const options = widget?.options || {};
    if (Number.isFinite(options.step2) && options.step2 > 0) return options.step2;
    if (Number.isFinite(options.step) && options.step > 0) return options.step > 10 ? options.step / 10 : options.step;
    return 1;
}

/** { min, max, step } of a number box, max being the last value on its step. */
export function limitsOf(widget) {
    const step = stepOf(widget);
    const min = Number.isFinite(widget?.options?.min) ? widget.options.min : 0;
    const max = Number.isFinite(widget?.options?.max) ? min + Math.floor((widget.options.max - min) / step) * step : Infinity;
    return { min, max, step };
}

/** `value` brought onto `widget`'s step (counted from its minimum) and within its range. */
export function snap(value, widget) {
    const { min, max, step } = limitsOf(widget);
    const near = min + Math.round((value - min) / step) * step;
    return Number(Math.min(max, Math.max(min, near)).toFixed(6));
}

/** Whether input box `name` of `node` is fed by a wire, its own value then not used. */
export function wired(node, name) {
    return (node?.inputs || []).some(input => (input.widget?.name ?? input.name) === name && input.link != null);
}

/** { index, widget, value } of `node`'s number box `name`, or null. */
export function numberBox(node, name) {
    const index = (node?.widgets || []).findIndex(widget => widget.name === name && typeof widget.value === 'number');
    return index < 0 ? null : { index, widget: node.widgets[index], value: node.widgets[index].value };
}

/** `node`'s width and height boxes: { width, height, wired }, or null when it has not both. */
export function sizeOf(node) {
    const width = numberBox(node, 'width');
    const height = numberBox(node, 'height');
    return width && height ? { width, height, wired: wired(node, 'width') || wired(node, 'height') } : null;
}

/** The size turned round: { width, height }, each on its own box's step. */
export function turned(size) {
    return { width: snap(size.height.value, size.width.widget), height: snap(size.width.value, size.height.widget) };
}

const shapeError = (width, height, ratio) => Math.abs(Math.log(width / height / ratio));

/** The ratio of RATIOS `size` has (within SAME_SHAPE), as its index, or -1. */
export function ratioIndex(width, height) {
    return RATIOS.findIndex(([a, b]) => shapeError(width, height, a / b) <= SAME_SHAPE);
}

/**
 * `size` in the shape `a`:`b`, about as many pixels as now: on ROUND's grid when the boxes' steps go into it and
 * the shape comes out about as close as on the boxes' own steps (896 × 1152 for 3:4 near a megapixel), else on
 * their steps (832 × 480 for 16:9 near 0.4 megapixels). { width, height }, each valid for its box.
 */
export function inRatio(size, [a, b]) {
    const area = size.width.value * size.height.value;
    const ratio = a / b;
    const sized = grid => {
        const width = snap(Math.round(Math.sqrt(area * ratio) / grid) * grid, size.width.widget);
        const height = snap(Math.round(Math.sqrt(area / ratio) / grid) * grid, size.height.widget);
        return { width, height, score: shapeError(width, height, ratio) + Math.abs(Math.log(width * height / area)) / 2 };
    };
    const own = sized(Math.max(stepOf(size.width.widget), stepOf(size.height.widget)));
    const round = [size.width, size.height].every(box => ROUND % stepOf(box.widget) === 0) ? sized(ROUND) : null;
    const { width, height } = round && round.score <= own.score + ROUND_SLACK ? round : own;
    return { width, height };
}

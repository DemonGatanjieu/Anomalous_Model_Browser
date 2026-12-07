/**
 * The compare board's geometry (ui_ai_compare_board.js), no page in it: where two pictures sit in the board
 * (fitted whole), how zooming at a point and dragging move them, and where the divider cuts them, so the line
 * stays true however far in one has zoomed. Sizes are the board's own pixels; a view is {scale, x, y}: the fitted
 * box scaled by `scale` from its top left, then moved by x, y. Also which pictures a board may switch between.
 */

export const MIN_SCALE = 1;
export const MAX_SCALE = 8;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** The picture fitted whole in the board, centred: {left, top, width, height}. */
export function fitBox(boardWidth, boardHeight, naturalWidth, naturalHeight) {
    if (!(boardWidth > 0 && boardHeight > 0 && naturalWidth > 0 && naturalHeight > 0)) return { left: 0, top: 0, width: Math.max(0, boardWidth), height: Math.max(0, boardHeight) };
    const ratio = Math.min(boardWidth / naturalWidth, boardHeight / naturalHeight);
    const width = naturalWidth * ratio;
    const height = naturalHeight * ratio;
    return { left: (boardWidth - width) / 2, top: (boardHeight - height) / 2, width, height };
}

export const fitted = () => ({ scale: 1, x: 0, y: 0 });

/** Where the picture is now on the board: {left, top, width, height}. */
export function shownBox(view, fit) {
    return { left: fit.left + view.x, top: fit.top + view.y, width: fit.width * view.scale, height: fit.height * view.scale };
}

/** One axis: a picture smaller than the board stays centred; a larger one may move only until its edge reaches the board's. */
function keepAxis(offset, start, size, board) {
    if (size <= board) return (board - size) / 2 - start;
    return clamp(start + offset, board - size, 0) - start;
}

/** The view held to the board: the scale in bounds, the picture never dragged off. */
export function clampView(view, fit, board) {
    const scale = clamp(Number(view.scale) || 1, MIN_SCALE, MAX_SCALE);
    return {
        scale,
        x: keepAxis(Number(view.x) || 0, fit.left, fit.width * scale, board.width),
        y: keepAxis(Number(view.y) || 0, fit.top, fit.height * scale, board.height),
    };
}

/** Zoomed by `factor` about the board point {x, y}: the bit of picture under it stays under it. */
export function zoomAt(view, factor, point, fit, board) {
    const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
    const u = (point.x - fit.left - view.x) / view.scale;
    const v = (point.y - fit.top - view.y) / view.scale;
    return clampView({ scale, x: point.x - fit.left - u * scale, y: point.y - fit.top - v * scale }, fit, board);
}

/** Moved by dx, dy (a drag), held to the board. */
export const panBy = (view, dx, dy, fit, board) => clampView({ ...view, x: view.x + dx, y: view.y + dy }, fit, board);

/** The divider kept over the picture and on the board. */
export function keepLine(lineX, view, fit, board) {
    const shown = shownBox(view, fit);
    return clamp(lineX, Math.max(0, shown.left), Math.min(board.width, shown.left + shown.width));
}

/** How much of the picture, from its left, the divider leaves to the left one (0..100): the right one shows past it. */
export function cutPercent(lineX, view, fit) {
    const shown = shownBox(view, fit);
    if (!(shown.width > 0)) return 50;
    return clamp(((lineX - shown.left) / shown.width) * 100, 0, 100);
}

const keyOf = item => JSON.stringify([item?.folder || 'output', item?.subfolder || '', item?.filename || '']);

/**
 * The pictures a board may put on either side: the two it opens on first, then `others` (the task's pictures), each
 * once; videos, gone files and things without a file left out. Returns [] when fewer than two are left.
 */
export function boardChoices(left, right, others = [], isVideo = () => false) {
    const seen = new Set();
    const out = [];
    for (const item of [left, right, ...(Array.isArray(others) ? others : [])]) {
        if (!item?.filename || item.gone || isVideo(item)) continue;
        const key = keyOf(item);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
    }
    return out.length >= 2 ? out : [];
}

/** Whether two items make a board: two different pictures (no video, nothing gone). */
export const canCompare = (left, right, isVideo = () => false) => boardChoices(left, right, [], isVideo).length === 2;

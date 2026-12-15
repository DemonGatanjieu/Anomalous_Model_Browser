/** Output sizes of a pose picture: the canvas's, the pose's own framing, or a ratio / exact size. No DOM. */
export const MIN_SIDE = 16;
export const MAX_SIDE = 4096;
export const RATIOS = Object.freeze([[1, 1], [2, 3], [3, 2], [3, 4], [4, 3], [9, 16], [16, 9]]);

/** A side within what the server renders (16–4096), as a whole number. */
export const clampSide = n => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(Number(n) || 0)));

/** `a`:`b` at about `area` pixels, each side a multiple of 8. */
export function fitRatio(a, b, area = 1024 * 1024) {
    const width = Math.sqrt(area * a / b);
    return [width, width * b / a].map(n => clampSide(Math.round(n / 8) * 8));
}

/** The RATIOS entry `width`×`height` matches within 1%, as "a:b", else ''. */
export function ratioName(width, height) {
    const found = RATIOS.find(([a, b]) => Math.abs(Math.log((width / height) / (a / b))) < 0.01);
    return found ? found.join(':') : '';
}

/** One side typed with the ratio locked: the other follows `ratio` (width / height). */
export function lockedPair(side, value, ratio) {
    const n = clampSide(value);
    return side === 'width' ? [n, clampSide(n / ratio)] : [clampSide(n * ratio), n];
}

/** The size to use. `choice.mode`: 'canvas' (falls back to the original), 'original' or 'custom'. */
export function resolveSize(choice, { canvas = null, original }) {
    if (choice.mode === 'custom') return [clampSide(choice.width), clampSide(choice.height)];
    return choice.mode === 'canvas' && canvas ? canvas : original;
}

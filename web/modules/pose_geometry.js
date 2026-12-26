/** BODY-18 geometry in the same aspect-correct plane as pose_render.frame. */
export const limbs = [[1,2],[1,5],[2,3],[3,4],[5,6],[6,7],[1,8],[8,9],[9,10],[1,11],[11,12],[12,13],[1,0],[0,14],[14,16],[0,15],[15,17]];
export const swap = [0,1,5,6,7,2,3,4,11,12,13,8,9,10,15,14,17,16];
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const ratio = pose => pose.ratio || ({ portrait: 2/3, landscape: 1.5, square: 1 })[pose.aspect];

export function frame(pose) {
    const { width, height, scale, flip, offset_x, offset_y } = pose.view;
    const h = Math.min(height, width / ratio(pose)) * scale;
    const w = h * ratio(pose);
    const x = (width - w) / 2 + offset_x * width;
    const y = (height - h) / 2 + offset_y * height;
    return {
        w, h, x, y,
        project: ([u, v]) => [x + w * (flip ? 1 - u : u), y + h * v],
        unproject: ([a, b]) => [flip ? 1 - (a - x) / w : (a - x) / w, (b - y) / h],
    };
}

export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** One joint pulled anywhere, alone: its bones become as long as that takes. As a body moves: pose_body.js. */
export const movePoint = (person, index, point) => person.map((p, i) => i === index ? point.map(n => clamp(n, 0, 1)) : p);

export function toggleHidden(pose, person, indices) {
    const hidden = new Set(pose.hidden[person]);
    const points = pose.people[person];
    const hide = indices.some(i => points[i] && !hidden.has(i));
    for (const i of indices) {
        if (hide && points[i]) hidden.add(i);
        else hidden.delete(i);
    }
    if (points.some((p, i) => p && !hidden.has(i))) pose.hidden[person] = [...hidden];
}

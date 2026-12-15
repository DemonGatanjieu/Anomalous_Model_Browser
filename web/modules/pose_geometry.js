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

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inside = p => p.every(n => n >= 0 && n <= 1);

// Intersect circles about the root and requested endpoint. Keep the bend on its original side.
export function solve(root, middle, end, target, side) {
    const a = distance(root, middle), b = distance(middle, end);
    if (Math.min(a, b) < 1e-6) return [middle, end];
    const length = distance(root, target);
    const d = clamp(length, Math.abs(a - b) + 1e-7, a + b);
    const angle = length ? Math.atan2(target[1] - root[1], target[0] - root[0])
        : Math.atan2(end[1] - root[1], end[0] - root[0]);
    const x = Math.cos(angle), y = Math.sin(angle);
    const cross = (end[0]-root[0])*(middle[1]-root[1]) - (end[1]-root[1])*(middle[0]-root[0]);
    const along = (a*a - b*b + d*d) / (2*d);
    const offset = Math.sqrt(Math.max(0, a*a - along*along)) * (Math.sign(cross) || side);
    return [[root[0]+along*x-offset*y, root[1]+along*y+offset*x], [root[0]+d*x, root[1]+d*y]];
}

export function moveJoint(person, index, point, aspect) {
    const result = person.slice();
    const target = point.map(n => clamp(n, 0, 1));
    if ([4, 7, 10, 13].includes(index) && person[index - 1] && person[index - 2]) {
        const metric = ([x, y]) => [x * aspect, y];
        const chain = person.slice(index - 2, index + 1).map(metric);
        const pair = solve(...chain, metric(target), [4,13].includes(index) ? 1 : -1)
            .map(([x, y]) => [x / aspect, y]);
        if (pair.every(inside)) [result[index - 1], result[index]] = pair;
        return result;
    }
    // Carry the face, forearm or shin with its anchor.
    const children = {0: [14,15,16,17], 1: [0,14,15,16,17], 2: [3,4], 3: [4],
        5: [6,7], 6: [7], 8: [9,10], 9: [10], 11: [12,13], 12: [13]};
    const group = [index, ...children[index] || []].filter(i => person[i]);
    const shift = target.map((n, k) => {
        const values = group.map(i => person[i][k]);
        return clamp(n - person[index][k], -Math.min(...values), 1 - Math.max(...values));
    });
    for (const i of group) result[i] = person[i].map((n, k) => clamp(n + shift[k], 0, 1));
    return result;
}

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

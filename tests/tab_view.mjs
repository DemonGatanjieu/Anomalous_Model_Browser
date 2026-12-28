// Where the canvas looks while Tab shows a choice (web/modules/tab_view.js): it stays while what is chosen is in sight,
// needs no way back once it has moved, and leaves the user's own moves alone.
import assert from 'node:assert/strict';

let frames = [], clock = 0;
globalThis.performance = { now: () => clock };
globalThis.requestAnimationFrame = run => frames.push(run);
globalThis.cancelAnimationFrame = id => { frames[id - 1] = null; };
globalThis.matchMedia = () => ({ matches: false });
const { alike, clearest, glide, stopGlide, viewGoal, viewOf } = await import('../web/modules/tab_view.js');

const AREA = [60, 0, 1460, 700];
const start = { scale: 0.8, offset: [100, 100] };
const node = [600, 100, 870, 400], next = [950, 100, 1160, 200], before = [-900, 450, -100, 900], after = [950, 100, 2400, 700];
const inside = (view, box) => box.every((value, at) => {
    const on = (value + view.offset[at % 2]) * view.scale;
    return at < 2 ? on >= AREA[at] - 0.01 : on <= AREA[at] + 0.01;
});

// In sight: the very same view.
assert.equal(viewOf(start, [node, next], AREA), start);

// Through the choices, down and up again: it moves only for what is out of sight, only ever outwards, and then no more.
const boxes = [next, before, after];
let view = start, moves = 0;
const shown = [];
for (const round of [0, 1, 2]) {
    for (const box of round === 1 ? [...boxes].reverse() : boxes) {
        const to = viewOf(view, [node, box], AREA, shown);
        assert.ok(inside(to, box) && inside(to, node));
        assert.ok(to.scale <= view.scale);
        if (to !== view) { moves += 1; assert.equal(round, 0); }
        view = to;
        shown.push(box);
    }
}
assert.equal(moves, 2);

// Too much for one view: what is chosen comes first, never smaller than can be read.
const far = viewOf(start, [node, next], AREA, [[-9000, 0, -8000, 400]]);
assert.equal(far, start);
const wide = viewOf({ scale: 0.8, offset: [-2000, 100] }, [node, next], AREA, [[-9000, 0, -8000, 400]]);
assert.ok(inside(wide, node) && inside(wide, next) && wide.scale === 0.8);
assert.equal(viewOf(start, [node, [900, 100, 20000, 300]], AREA).scale, 0.35);
// A canvas the user has far out already is not brought nearer.
assert.equal(viewOf({ scale: 0.2, offset: [-3000, 0] }, [node, next], AREA).scale, 0.2);

// The list stands where it hides least, and stays at the first place when others are no better.
assert.deepEqual(clearest([[0, 0], [300, 0]], [100, 100], [[500, 0, 600, 100]]), [0, 0]);
assert.deepEqual(clearest([[0, 0], [300, 0], [600, 0]], [100, 100], [[50, 50, 340, 200]]), [600, 0]);

// The glide: there in a few frames; a new goal takes over; the user's own move ends it.
const canvas = { ds: { scale: 1, offset: [0, 0] } };
const run = (ms) => { clock += ms; const due = frames; frames = []; due.forEach(step => step?.(clock)); };
const settled = () => frames.every(step => !step);
glide(canvas, { scale: 0.5, offset: [100, 40] });
run(60);
assert.ok(canvas.ds.scale < 1 && canvas.ds.scale > 0.5);
assert.ok(alike(viewGoal(canvas), { scale: 0.5, offset: [100, 40] }));
glide(canvas, { scale: 0.6, offset: [0, 0] });
run(60); run(200);
assert.deepEqual([canvas.ds.scale, canvas.ds.offset, settled()], [0.6, [0, 0], true]);
glide(canvas, { scale: 1, offset: [0, 0] });
run(60);
canvas.ds.offset[0] = 333;
const kept = structuredClone(canvas.ds);
run(60); run(200);
assert.deepEqual([canvas.ds, settled()], [kept, true]);
assert.ok(alike(viewGoal(canvas), kept));
glide(canvas, start);
run(60);
stopGlide();
const stopped = structuredClone(canvas.ds);
run(200);
assert.deepEqual(canvas.ds, stopped);
// Asked for less motion: there at once.
globalThis.matchMedia = () => ({ matches: true });
glide(canvas, start);
assert.deepEqual([canvas.ds.scale, canvas.ds.offset, settled()], [0.8, [100, 100], true]);
console.log('tab_view: ok');

// Where the canvas looks while Tab shows a choice (web/modules/tab_view.js): it stays while what is chosen is in sight,
// needs no way back once it has moved, and leaves the user's own moves alone.
import assert from 'node:assert/strict';

let frames = [], clock = 0;
globalThis.performance = { now: () => clock };
globalThis.requestAnimationFrame = run => frames.push(run);
globalThis.cancelAnimationFrame = id => { frames[id - 1] = null; };
globalThis.matchMedia = () => ({ matches: false });
const { alike, glide, standing, stopGlide, viewGoal, viewOf, viewWith } = await import('../web/modules/tab_view.js');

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

// The list stands under the node; with something there, at the nearest place where it lies on no node, wherever that is.
const SIZE = [320, 160], NODE = [600, 100, 820, 300];
const covers = ([left, top], [l, t, r, b]) => left < r && left + SIZE[0] > l && top < b && top + SIZE[1] > t;
const find = (main, rest = [], last = null, area = AREA) => {
    const { spot, free } = standing(SIZE, area, NODE, [NODE, ...main], rest, last);
    assert.ok(spot[0] >= area[0] && spot[1] >= area[1] && spot[0] + SIZE[0] <= area[2] && spot[1] + SIZE[1] <= area[3]);
    assert.equal(free, ![NODE, ...main].some(box => covers(spot, box)));
    return spot;
};
assert.deepEqual(find([]), [600, 310]);
const lone = [560, 340, 900, 480], chosen = [900, 100, 1160, 420];
for (const [main, rest] of [[[], [lone]], [[chosen], []], [[chosen], [lone]], [[chosen, lone], [[100, 60, 560, 690]]], [[], [lone, [300, 80, 590, 480], [830, 80, 1100, 480]]]]) {
    const spot = find(main, rest);
    assert.ok(![NODE, ...main, ...rest].some(box => covers(spot, box)), JSON.stringify([main, rest, spot]));
}
// On a full canvas too, zoomed far out: a gap in rows of small nodes is found, and quickly enough to follow the canvas.
const crowd = Array.from({ length: 200 }, (_, at) => [60 + (at % 20) * 70, 20 + Math.floor(at / 20) * 68]).map(([x, y]) => [x, y, x + 50, y + 50])
    .filter(box => !covers([830, 380], box) && !covers([600, 100], box));
const begun = Date.now(), gapSpot = find([], crowd);
assert.ok(!crowd.some(box => covers(gapSpot, box)), JSON.stringify(gapSpot));
assert.ok(Date.now() - begun < 200);
// It stays where it stood while that is off every node, and goes when it no longer is.
assert.deepEqual(find([chosen], [], [-20, 230]), [580, 330]);
assert.ok(!covers(find([], [lone], [-20, 230]), lone));
// No place at all: rather on another node than on what it is about.
assert.ok(!covers(find([], [[60, 0, 1460, 90], [60, 310, 1460, 700], [60, 90, 590, 310], [830, 90, 1460, 310]]), NODE));

// Where the node and what is chosen fill the view, it makes room for the list; where they do not, it stays.
const full = { scale: 1, offset: [0, 0] }, tall = [[100, 20, 700, 680], [800, 20, 1400, 680]];
assert.equal(viewWith(start, [node, next], AREA, SIZE), start);
const roomy = viewWith(full, tall, AREA, SIZE), there = tall.map(box => box.map((value, at) => (value + roomy.offset[at % 2]) * roomy.scale));
assert.ok(roomy.scale < 1 && tall.every(box => inside(roomy, box)));
assert.ok(standing(SIZE, AREA, there[0], there).free);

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

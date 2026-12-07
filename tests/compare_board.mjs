// node tests/compare_board.mjs — the compare board's geometry (compare_board_view.js): a picture fitted whole, zoom about
// a point that stays put, a drag that never loses the picture, the divider cutting at the same spot of the picture
// however far in one zoomed, which pictures a board may switch between; and the board refusing what is no pair of
// pictures (ui_ai_compare_board.js) before it builds anything.
import assert from 'node:assert/strict';
import {
    MAX_SCALE, boardChoices, canCompare, clampView, cutPercent, fitBox, fitted, keepLine, panBy, shownBox, zoomAt,
} from '../web/modules/compare_board_view.js';
import { openCompareBoard } from '../web/modules/ui_ai_compare_board.js';

const near = (actual, expected, why) => assert.ok(Math.abs(actual - expected) < 1e-6, `${why}: ${actual} vs ${expected}`);
const board = { width: 1536, height: 700 };

// A tall picture (832 x 1536) in a wide board: as tall as the board, centred across.
const fit = fitBox(board.width, board.height, 832, 1536);
near(fit.height, 700, 'height filled');
near(fit.width, 832 * 700 / 1536, 'width by its shape');
near(fit.left, (1536 - fit.width) / 2, 'centred');
near(fit.top, 0, 'top');
assert.deepEqual(fitBox(0, 700, 832, 1536), { left: 0, top: 0, width: 0, height: 700 }, 'no board yet: nothing to fit, no error');
const wideFit = fitBox(800, 800, 1600, 800);
near(wideFit.top, 200, 'a wide picture: centred down');

// Zooming about a point: the bit of picture under it stays under it (here the picture outgrows the board both ways).
const square = fitBox(1000, 1000, 1000, 1000);
const room = { width: 1000, height: 1000 };
const point = { x: 300, y: 600 };
const zoomed = zoomAt(fitted(), 3, point, square, room);
near(zoomed.scale, 3, 'scale');
const under = view => ({ u: (point.x - square.left - view.x) / view.scale, v: (point.y - square.top - view.y) / view.scale });
near(under(zoomed).u, 300, 'same spot across');
near(under(zoomed).v, 600, 'same spot down');
assert.equal(zoomAt(fitted(), 100, point, square, room).scale, MAX_SCALE, 'never past the most');
assert.deepEqual(zoomAt(zoomed, 0.001, point, square, room), fitted(), 'out all the way: the whole picture again');

// Smaller than the board one way: stays centred that way, whatever the zoom or drag.
const tall = zoomAt(fitted(), 2, { x: 100, y: 350 }, fit, board);
near(shownBox(tall, fit).left, (board.width - fit.width * 2) / 2, 'across, still centred');
const dragged = panBy(tall, 500, -100, fit, board);
near(dragged.x, tall.x, 'no sideways drag while it fits across');
near(dragged.y, tall.y - 100, 'down it moves');

// A drag never takes the picture off the board: its edge stops at the board's.
const far = panBy(zoomed, 5000, -5000, square, room);
near(shownBox(far, square).left, 0, 'left edge held');
near(shownBox(far, square).top + shownBox(far, square).height, 1000, 'bottom edge held');
assert.deepEqual(clampView({ scale: 0.2, x: 50, y: 50 }, square, room), fitted(), 'under the whole picture: the whole picture');

// The divider cuts the picture where it stands on it, at any zoom.
near(cutPercent(500, fitted(), square), 50, 'middle of the whole picture');
const cut = 37.5; // put the line over 37.5 % of the picture, zoomed in and moved
const view = panBy(zoomAt(fitted(), 2.5, { x: 640, y: 420 }, square, room), -120, 40, square, room);
const shown = shownBox(view, square);
near(cutPercent(shown.left + shown.width * cut / 100, view, square), cut, 'zoomed and moved, the same spot of the picture');
assert.equal(cutPercent(-50, fitted(), square), 0, 'left of the picture: all of the right one');
assert.equal(cutPercent(5000, fitted(), square), 100, 'right of it: all of the left one');
near(keepLine(10, fitted(), fit, board), fit.left, 'the line kept over the picture');
near(keepLine(-10, zoomed, square, room), 0, 'and on the board');

// Which pictures a board may switch between: the two first, then the task's others, each once, no videos, nothing gone.
const pic = (filename, extra = {}) => ({ filename, subfolder: 'run', ...extra });
const isVideo = item => /\.(mp4|webm)$/.test(item.filename);
const choices = boardChoices(pic('a.png'), pic('b.png'), [pic('b.png'), pic('c.png'), pic('clip.mp4'), pic('gone.png', { gone: true }), { filename: '' }, null, pic('a.png', { folder: 'input' })], isVideo);
assert.deepEqual(choices.map(item => `${item.folder || 'output'}:${item.filename}`), ['output:a.png', 'output:b.png', 'output:c.png', 'input:a.png']);
assert.deepEqual(boardChoices(pic('a.png'), pic('a.png'), [], isVideo), [], 'the same picture twice: no board');
assert.deepEqual(boardChoices(pic('a.png'), pic('clip.mp4'), [], isVideo), [], 'a video: no board');
assert.deepEqual(boardChoices(null, null, [pic('x.png'), pic('y.png')], isVideo).length, 2, 'side by side pictures alone make a pair');
assert.ok(canCompare(pic('a.png'), pic('b.png'), isVideo));
assert.ok(!canCompare(pic('a.png'), null, isVideo), 'one picture alone');

// The board itself refuses a video, a single picture or one picture twice, before it builds anything.
assert.equal(openCompareBoard({ left: pic('a.png'), right: pic('clip.mp4') }), false);
assert.equal(openCompareBoard({ left: pic('a.png'), right: null }), false);
assert.equal(openCompareBoard({ left: pic('a.png'), right: pic('a.png') }), false);

console.log('compare_board ok');

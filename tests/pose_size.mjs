import assert from 'node:assert/strict';
import { clampSide, fitRatio, lockedPair, ratioName, resolveSize } from '../web/modules/pose_size.js';

assert.equal(clampSide(3), 16);
assert.equal(clampSide(9000), 4096);
assert.equal(clampSide('832.4'), 832);
assert.equal(clampSide(''), 16);
assert.deepEqual(fitRatio(1, 1), [1024, 1024]);
for (const [a, b] of [[2, 3], [16, 9], [9, 16]]) {
    const [w, h] = fitRatio(a, b);
    assert.ok(w % 8 === 0 && h % 8 === 0);
    assert.equal(ratioName(w, h), a + ':' + b);
    assert.ok(Math.abs(w * h - 1024 * 1024) < 1024 * 1024 * 0.03);
}
assert.equal(ratioName(832, 1216), '');
assert.equal(ratioName(1216, 1216), '1:1');
assert.deepEqual(lockedPair('width', 1000, 2 / 3), [1000, 1500]);
assert.deepEqual(lockedPair('height', 4000, 16 / 9), [4096, 4000]);
const original = [832, 1216], canvas = [1024, 1024];
assert.deepEqual(resolveSize({ mode: 'canvas' }, { canvas, original }), canvas);
assert.deepEqual(resolveSize({ mode: 'canvas' }, { canvas: null, original }), original);
assert.deepEqual(resolveSize({ mode: 'original' }, { canvas, original }), original);
assert.deepEqual(resolveSize({ mode: 'custom', width: 5000, height: 10 }, { canvas, original }), [4096, 16]);
console.log('pose_size ok');

// What a page drew and left is let go at once, not kept with all its elements until the next change.
import assert from 'node:assert/strict';
import { pageWatchers } from '../web/modules/page_watchers.js';

const later = () => new Promise(resolve => setTimeout(resolve, 5));
const drawn = [];
const watchers = pageWatchers();
const tell = () => watchers.live().forEach(draw => draw());
const page = name => ({ name, isConnected: false });

const first = page('first');
watchers.add(first, () => drawn.push('first'));
tell();
assert.deepEqual(drawn.splice(0), ['first'], 'one still being put together is not forgotten');
first.isConnected = true;
await later();

first.isConnected = false;
const second = page('second');
watchers.add(second, () => drawn.push('second'));
second.isConnected = true;
await later();
assert.equal(watchers.live().length, 1, 'the next visit lets the last one go, with no change in between');
tell();
assert.deepEqual(drawn, ['second']);
second.isConnected = false;
assert.equal(watchers.live().length, 0);
console.log('page_watchers: ok');

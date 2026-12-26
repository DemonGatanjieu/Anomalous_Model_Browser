// Videos on AMB's pages (web/modules/ui_video_rest.js): they rest under a window over the page and while their page is
// hidden, go on where they stopped, and one the user paused stays paused.
import assert from 'node:assert/strict';

let onPlay = null, seen = null, frames = [];
class Video {
    constructor() { Object.assign(this, { paused: true, isConnected: true, shown: true, at: 0 }); }
    hasAttribute() { return true; }
    getClientRects() { return this.shown ? [{}] : []; }
    closest() { return this.place === 'page' ? {} : null; }
    play() { this.paused = false; onPlay?.({ target: this }); return Promise.resolve(); }
    pause() { this.paused = true; }
}
const videos = [];
const pageVideo = (place = 'page') => { const video = Object.assign(new Video(), { place }); videos.push(video); return video; };
globalThis.document = {
    addEventListener(type, fn, capture) { assert.deepEqual([type, capture], ['play', true]); onPlay = fn; },
    querySelectorAll: () => videos.filter(video => video.place === 'page' && video.isConnected),
};
globalThis.requestAnimationFrame = fn => frames.push(fn);
globalThis.IntersectionObserver = class {
    constructor(fn) { seen = (target, isIntersecting) => fn([{ target, isIntersecting }]); this.watched = new Set(); IntersectionObserver.one = this; }
    observe(target) { this.watched.add(target); }
    unobserve(target) { this.watched.delete(target); }
};
const frame = () => { const run = frames; frames = []; for (const fn of run) fn(); };
const over = (...inside) => ({ contains: node => inside.includes(node) });
const { coverPages, playWhileSeen, uncoverPages } = await import('../web/modules/ui_video_rest.js');

const detail = pageVideo(), stopped = pageVideo();
playWhileSeen(detail);
void detail.play();

// ---- a window over the page (the editor) ----
const own = pageVideo('elsewhere');
void own.play();
const editor = over(own);
coverPages(editor);
coverPages(editor); // said twice, covers once
assert.deepEqual([detail.paused, own.paused], [true, false], 'the page rests, the window\'s own video plays');
void stopped.play();
assert.equal(stopped.paused, true, 'one started under it (a cover drawn again, a rating that came late) waits');
stopped.isConnected = false;

// ---- a window over that window (a picture opened large) ----
const large = over();
coverPages(large);
uncoverPages(editor);
frame();
assert.equal(detail.paused, true, 'one window is still over it');
uncoverPages(large);
assert.equal(detail.paused, true, 'not before the page is settled');
frame();
assert.deepEqual([detail.paused, stopped.paused], [false, true], 'it goes on; one taken off the page does not');

// ---- the page left ----
detail.shown = false;
seen(detail, false);
assert.equal(detail.paused, true, 'its page is hidden');
coverPages(editor);
uncoverPages(editor);
frame();
assert.equal(detail.paused, true, 'closing a window does not start it on a hidden page');
detail.shown = true;
seen(detail, true);
assert.equal(detail.paused, false, 'back on its page it goes on');

// ---- the editor closed for the gallery in the same press: no moment of sound ----
coverPages(editor);
uncoverPages(editor);
detail.shown = false;
frame();
assert.equal(detail.paused, true);
detail.shown = true;
seen(detail, true);

// ---- paused by hand ----
detail.pause();
coverPages(editor);
uncoverPages(editor);
frame();
seen(detail, false);
seen(detail, true);
assert.equal(detail.paused, true, 'what the user paused stays paused');

// ---- gone for good ----
detail.isConnected = false;
seen(detail, false);
assert.equal(IntersectionObserver.one.watched.has(detail), false, 'one taken off the page is let go of');
console.log('Videos rest while covered or hidden and go on where they stopped: passed');

import assert from 'node:assert/strict';
import { coverVariant, isVideoCover, mountCover } from '../web/modules/ui_model_cover.js';
import { setMedia } from '../web/modules/node_parameter_media.js';

for (const ext of ['mp4', 'WEBM', 'Mov', 'avi', 'mkv']) {
    for (const end of ['', '?v=2', '&t=1', '#clip']) assert(isVideoCover('/image?filename=a.' + ext + end));
}
for (const file of ['file.png', 'file.mp4.png', 'mkv', 'file.mp4x']) assert(!isVideoCover(file));
assert.equal(coverVariant('/pic.webp', 'card'), '/pic.webp?variant=card');
const poster = new URL(coverVariant('/image?filename=A%2BB.mp4&t=2&variant=card#x', 'poster'), 'http://localhost');
assert.deepEqual([...poster.searchParams], [['filename', 'A+B.mp4'], ['t', '2'], ['variant', 'poster']]);
assert.equal(poster.hash, '#x');

const imgBox = { append(image) { this.image = image; } };
globalThis.document = { createElement: tag => ({ tag }) };
let failures = 0;
const fallback = () => { failures++; };
mountCover(imgBox, '/image?filename=a.png', { fallback });
assert.equal(imgBox.image.tag, 'img');
assert.equal(imgBox.image.src, '/image?filename=a.png&variant=card');
imgBox.image.onerror();
mountCover(imgBox, '', { fallback });
assert.equal(failures, 2);
mountCover(imgBox, '/view?filename=a.png', { imageUrl: '/thumb?id=1', fallback });
assert.equal(imgBox.image.src, '/thumb?id=1');

// Exercise the media lifecycle without a browser or network. The observer and image events
// are controlled independently so a late poster and a disconnected video can be tested.
const tags = new Map();
globalThis.HTMLElement = class extends EventTarget {
    append(child) { this.child = child; }
};
globalThis.customElements = { get: key => tags.get(key), define: (key, value) => tags.set(key, value) };
let intersect, probe;
globalThis.IntersectionObserver = class {
    constructor(fn) { intersect = (target, isIntersecting) => fn([{ target, isIntersecting }]); }
    observe() {}
    unobserve() {}
};
globalThis.Image = class { constructor() { probe = this; } };
globalThis.document.createElement = tag => tag === 'video' ? {
    paused: true, hasAttribute(key) { return Boolean(this[key]); },
    removeAttribute(key) { delete this[key]; }, load() { this.currentTime = 0; },
    play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; },
} : new (tags.get(tag))();
const host = new HTMLElement();
const raw = '/image?filename=clip.mp4';
mountCover(host, raw, { fallback });
const clip = host.child, video = clip.child;
clip.connectedCallback();
assert.equal(video.preload, 'none');
assert.equal(probe, undefined);
intersect(clip, true);
assert.equal(probe.src, raw + '&variant=poster');
probe.onload();
assert.equal(video.poster, raw + '&variant=poster');
assert.equal(video.src, undefined);
host.dispatchEvent(new Event('mouseenter'));
assert.equal(video.src, raw);
assert.equal(video.paused, false);
host.dispatchEvent(new Event('mouseleave'));
assert.equal(video.src, undefined);
assert.equal(video.paused, true);
clip.disconnectedCallback();

mountCover(host, raw, { fallback, hoverTarget: null });
const tiny = host.child;
tiny.connectedCallback();
intersect(tiny, true);
intersect(tiny, false);
probe.onerror(); // off screen by the time the server answers
assert.equal(tiny.child.src, undefined);
intersect(tiny, true);
assert.equal(tiny.child.preload, 'metadata');
assert.equal(tiny.child.src, raw);
assert(tiny.child.paused);
tiny.disconnectedCallback();
assert.equal(tiny.child.src, undefined);

// ---- with a play / pause button (Current node, the editor) ----
const oldCreate = document.createElement;
class Button { constructor() { this.attributes = {}; } setAttribute(key, value) { this.attributes[key] = value; } replaceChildren() {} }
document.createElement = tag => {
    if (tag === 'button') return new Button();
    if (tag !== 'video') return tags.has(tag) ? oldCreate(tag) : { style: {}, setAttribute() {}, append() {} };
    const video = Object.assign(new EventTarget(), oldCreate('video'), { dataset: {} });
    const { play, pause } = video;
    video.play = function () { play.call(this); this.dispatchEvent(new Event('play')); return Promise.resolve(); };
    video.pause = function () { pause.call(this); this.dispatchEvent(new Event('pause')); };
    return video;
};
document.createElementNS = () => ({ setAttribute() {}, append() {} });
function player(plays) {
    const box = new HTMLElement(), children = [];
    box.append = child => children.push(child);
    mountCover(box, raw, { fallback, player: plays });
    const [cover, button] = children;
    cover.connectedCallback();
    intersect(cover, true);
    return { box, cover, button, video: cover.child, press: () => button.onclick({ stopPropagation() {} }), point: on => box.dispatchEvent(new Event(on ? 'mouseenter' : 'mouseleave')) };
}
const still = player('hover');
assert.equal(still.video.paused, true, 'at rest until the pointer is on it');
still.point(true);
assert.equal(still.video.paused, false);
const playingName = still.button.title;
still.press();
assert.equal(still.video.paused, true, 'paused though the pointer is on it');
assert.notEqual(still.button.title, playingName, 'the button says what it does now');
still.point(false);
still.point(true);
assert.equal(still.video.paused, true, 'paused by hand: the pointer does not start it again');
still.press();
still.point(false);
assert.equal(still.video.paused, false, 'played by hand: it goes on without the pointer');
intersect(still.cover, false);
assert.equal(still.video.paused, true, 'out of view it stops');
intersect(still.cover, true);
assert.equal(still.video.paused, false, 'and goes on in view');
const alone = player('on');
assert.equal(alone.video.paused, false, 'set to always play, it starts by itself');
alone.press();
intersect(alone.cover, false);
intersect(alone.cover, true);
assert.equal(alone.video.paused, true, 'paused by hand it stays so');
document.createElement = oldCreate;

const target = '/image?filename=T.mp4';
const models = { byPath: new Map([['a/target.gguf', { filename: 'target.gguf', preview_url: target }]]) };
const entry = { sources: [{ signature: 's', image: { filename: 'saved.png' } }] };
const pictures = { s: { newest: { filename: 'output.png' } } };
const rows = [{ status: 'model', from: 'x.gguf', to: 'A\\Target.gguf' }];
const urls = (r, e, pics, index) => setMedia(r, e, pics, index).map(media => media.full);
assert.deepEqual(urls(rows, entry, pictures, models), [target, '/view?filename=output.png&subfolder=&type=output']);
assert.deepEqual(urls(rows, entry, {}, null), ['/view?filename=saved.png&subfolder=&type=output']);
assert.deepEqual(urls(rows, { sources: [] }, {}, models), [target]);
assert.deepEqual(urls([{ status: 'same', to: 'A/Target.gguf' }], entry, {}, models)[0], target);
assert.deepEqual(urls([{ from: 'A/Target.gguf', to: 'unknown.gguf' }], { sources: [] }, {}, models), []);
console.log('Model cover URLs, image rendering and target/output selection passed');

import assert from 'node:assert/strict';
import { updateCardVisibility } from '../web/modules/ui_model_cover.js';
import { morphFrame } from '../web/modules/ui_shell_frame.js';

const frame = {
    dataset: { page: 'models' },
    getBoundingClientRect() { return { left: 0, top: 0, width: 640, height: 480 }; },
    animate() { assert.fail('Reflow scaled the painted model grid'); },
};
globalThis.window = { matchMedia: () => ({ matches: false }) };
let changed = false;
morphFrame(frame, () => { changed = true; });
assert.equal(changed, true);

let loads = 0;
const clip = {
    dataset: { anomalousAutoplay: 'true', anomalousSrc: '/cover.mp4' }, src: '/cover.mp4',
    classList: { contains: () => false }, pause() {}, async play() {},
    getAttribute(name) { return this[name]; },
    removeAttribute(name) { this[name] = ''; }, load() { loads++; },
};
const visible = isIntersecting => ({ target: clip, isIntersecting });
updateCardVisibility([visible(false), visible(true)]);
await new Promise(resolve => setTimeout(resolve, 650));
assert.equal(loads, 0, 'brief reflow must not restart the decoder');
assert.equal(clip.src, '/cover.mp4');
updateCardVisibility([visible(false)]);
await new Promise(resolve => setTimeout(resolve, 650));
assert.equal(loads, 1, 'release media that stays outside the grid');

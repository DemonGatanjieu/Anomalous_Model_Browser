// The job sheet frame Prompt Studio edits (web/modules/job_sheet_link.js): one link at a time, told to whoever
// listens; the box worked on going with it; the studio turned away to a canvas node and brought back; letting go
// only the link asked about; whether a studio is open to edit it, and whether it shows it now.
import assert from 'node:assert/strict';
import { attachStudio, linkFrame, linkedBox, linkedFrame, onFrameLink, studioAway, studioOnFrame, studioOpen, unlinkFrame } from '../web/modules/job_sheet_link.js';

const heard = [];
const stop = onFrameLink(link => heard.push(link?.frame?.text ?? null));
const one = { frame: { text: 'one' } };
const two = { frame: { text: 'two' } };

linkFrame(one);
linkFrame(one); // the same frame again is no news
assert.equal(linkedFrame(), one);
assert.equal(linkedBox(), '', 'no box named: its first');
linkFrame(two);
assert.deepEqual(heard, ['one', 'two'], 'the next frame takes over');

// The box worked on: named with the frame, kept when the next frame is linked without one.
linkFrame(two, '7:text');
assert.equal(linkedBox(), '7:text');
assert.equal(heard.length, 3, 'another box of the same frame is news');
linkFrame(one);
assert.equal(linkedBox(), '7:text', 'the box worked on goes on with the next frame');
linkFrame(two);

// A studio open says so and shows the frame; turned away to a canvas node it does not, until brought back.
assert.equal(studioOpen(), false);
assert.equal(studioOnFrame(), false, 'no studio: nothing shows it');
const close = attachStudio();
assert.equal(studioOpen(), true);
assert.equal(studioOnFrame(), true);
heard.length = 0;
studioAway(true);
assert.equal(studioOnFrame(), false, 'turned away');
assert.equal(linkedFrame(), two, 'the frame stays linked');
studioAway(true); // no news
assert.deepEqual(heard, ['two']);
linkFrame(two, '7:text'); // the same frame and box, pressed again: brought back
assert.equal(studioOnFrame(), true);
assert.deepEqual(heard, ['two', 'two']);
studioAway(true);
linkFrame(two, '6:text'); // or its other box, picked on the canvas
assert.equal(studioOnFrame(), true);
assert.equal(linkedBox(), '6:text');

unlinkFrame(one); // not the one linked: nothing happens
assert.equal(linkedFrame(), two);
unlinkFrame(link => link.frame.text === 'one');
assert.equal(linkedFrame(), two, 'a test that does not fit lets nothing go');
studioAway(true);
unlinkFrame(link => link.frame.text === 'two');
assert.equal(linkedFrame(), null);
assert.equal(studioOnFrame(), false);
studioAway(true); // nothing linked: nothing to turn away from
linkFrame(one);
assert.equal(studioOnFrame(), true, 'a frame linked again shows: the studio is not still away');
unlinkFrame();
heard.length = 0;
unlinkFrame(); // nothing linked: no news
assert.deepEqual(heard, []);

// Closing the studio twice counts once; listeners hear it.
close();
close();
assert.equal(studioOpen(), false);
assert.deepEqual(heard, [null], 'listeners hear the studio close');

stop();
linkFrame(one);
assert.equal(heard.length, 1, 'a listener stopped hears nothing more');
unlinkFrame();
console.log('job_sheet_link: ok');

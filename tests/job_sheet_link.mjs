// The job sheet frame Prompt Studio edits (web/modules/job_sheet_link.js): one link at a time, told to whoever
// listens; letting go only the link asked about; whether a studio is open to edit it.
import assert from 'node:assert/strict';
import { attachStudio, linkFrame, linkedFrame, onFrameLink, studioOpen, unlinkFrame } from '../web/modules/job_sheet_link.js';

const heard = [];
const stop = onFrameLink(link => heard.push(link?.frame?.text ?? null));
const one = { frame: { text: 'one' } };
const two = { frame: { text: 'two' } };

linkFrame(one);
linkFrame(one); // the same frame again is no news
assert.equal(linkedFrame(), one);
linkFrame(two);
assert.deepEqual(heard, ['one', 'two'], 'the next frame takes over');

unlinkFrame(one); // not the one linked: nothing happens
assert.equal(linkedFrame(), two);
unlinkFrame(link => link.frame.text === 'one');
assert.equal(linkedFrame(), two, 'a test that does not fit lets nothing go');
unlinkFrame(link => link.frame.text === 'two');
assert.equal(linkedFrame(), null);
unlinkFrame(); // nothing linked: no news
assert.deepEqual(heard, ['one', 'two', null]);

// A studio open says so; closing it twice counts once.
assert.equal(studioOpen(), false);
const close = attachStudio();
assert.equal(studioOpen(), true);
close();
close();
assert.equal(studioOpen(), false);
assert.deepEqual(heard, ['one', 'two', null, null, null], 'listeners hear the studio open and close');

stop();
linkFrame(one);
assert.equal(heard.length, 5, 'a listener stopped hears nothing more');
unlinkFrame();
console.log('job_sheet_link: ok');

// Saving a change of the pose editor (pose_keep.js): what goes into the pose itself, what becomes a new one, and its name.
import assert from 'node:assert/strict';
import { installPage } from './fake_page/dom.mjs';

installPage();
const { freeTitle, isOwn, keepPose } = await import('../web/modules/pose_keep.js');

const sent = [];
globalThis.fetch = async (url, options) => {
    sent.push({ url: String(url), body: JSON.parse(options.body) });
    return { ok: true, status: 200, json: async () => String(url).includes('/render') ? { image: 'amb_pose_x.png' } : { id: 'user:new' } };
};
const saved = () => sent.filter(call => call.url.endsWith('/save')).at(-1).body;
const people = [Array.from({ length: 18 }, (_, i) => [.5, i / 20])], view = { width: 832, height: 1216, flip: true, scale: .8, offset_x: 0, offset_y: 0 };
const builtin = { id: 'wave', category: 'standing', title: { zh: '挥手', en: 'Wave' }, aspect: 'portrait', editable: true, people, hidden: [[4]], view };
const own = { ...builtin, id: 'user:mine-1', category: 'custom', title: { zh: '我的挥手', en: '我的挥手' }, revision: 'r1' };

assert.equal(isOwn(builtin), false);
assert.equal(isOwn(own), true);
assert.equal(freeTitle('挥手', ['站立']), '挥手');
assert.equal(freeTitle('挥手', ['挥手', '挥手 2']), '挥手 3');
assert.equal(freeTitle('长'.repeat(60), ['长'.repeat(60)]).length, 60);

// A built-in one becomes the user's, and says so in its name; nothing of the built-in one is asked to change.
await keepPose({ pose: builtin, name: '挥手' }, { titles: ['挥手（我的）'] });
assert.deepEqual(saved().title, { zh: '挥手（我的） 2', en: '挥手（我的） 2' });
assert.equal(saved().revision, undefined);
assert.match(saved().name, /^pose-|^[a-z0-9_-]+$/);
assert.deepEqual([saved().people, saved().hidden, saved().view], [people, [[4]], view]);
// Named by hand, that is the name.
await keepPose({ pose: builtin, name: ' 打招呼 ' });
assert.equal(saved().title.zh, '打招呼');
// A new skeleton is called what the user called it, "new pose" when they did not.
await keepPose({ pose: { ...builtin, id: 'blank', title: { zh: '新姿势', en: 'New pose' } }, name: '新姿势' });
assert.equal(saved().title.zh, '新姿势');

// One of their own takes the change by its revision, so a change made elsewhere is not lost; its title goes along only when typed.
await keepPose({ pose: own, name: '我的挥手' }, { titles: ['我的挥手'] });
assert.deepEqual([saved().name, saved().revision, saved().title], ['mine-1', 'r1', undefined]);
await keepPose({ pose: own, name: '新名字' });
assert.deepEqual([saved().name, saved().title.zh], ['mine-1', '新名字']);
await keepPose({ pose: own, name: '   ' });
assert.equal(saved().title?.zh || '我的挥手', '我的挥手', 'an emptied name is not kept');
// A copy is a new one, and never has the same name.
await keepPose({ pose: own, name: '我的挥手' }, { copy: true, titles: ['我的挥手'] });
assert.equal(saved().title.zh, '我的挥手 2');
assert.notEqual(saved().name, 'mine-1');
assert.equal(saved().revision, undefined);

// A picture is drawn as it was moved, then kept; what was read from a covered picture says so.
await keepPose({ pose: { id: 'depth:room', category: 'custom', title: { zh: '房间', en: 'Room' }, view, veil: 'safe' }, name: '房间' });
assert.deepEqual([saved().image, saved().kind, saved().people], ['amb_pose_x.png', 'depth', undefined]);
assert.deepEqual(saved().from, { id: 'depth:room' });
console.log('pose keep ok');

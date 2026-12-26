import assert from 'node:assert/strict';
import { frame, toggleHidden, swap } from '../web/modules/pose_geometry.js';

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-7, a+' != '+b);
for (const flip of [false,true]) {
    const f = frame({ aspect:'portrait', view:{width:1280,height:640,scale:1.35,offset_x:.2,offset_y:-.1,flip} });
    const [u,v] = f.unproject(f.project([.3,.47]));
    near(u,.3); near(v,.47);
    assert.equal(f.project([.2,.4])[0] < f.project([.7,.4])[0], !flip);
}
for (const [i,k] of swap.entries()) assert.equal(swap[k], i);
for (const end of [4,7,10,13]) {
    const p = Array(18).fill(null);
    p[end-2]=[.5,.3]; p[end-1]=[.41,.45]; p[end]=[.53,.55];
    const pose = {people:[p,p],hidden:[[],[]]};
    toggleHidden(pose,1,[end]);
    assert.deepEqual(pose.hidden,[[],[end]]);
    toggleHidden(pose,1,[end]);
    assert.deepEqual(pose.hidden,[[],[]]);
}

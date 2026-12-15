import assert from 'node:assert/strict';
import { parsePose, portablePose } from '../web/modules/pose_exchange.js';
import { frame } from '../web/modules/pose_geometry.js';

const read = value => parsePose(JSON.stringify(value));
const raw = Array.from({length:25}, (_,i) => [10*i,15*i,1]);
raw[4] = [0,0,0];
const frame25 = {canvas_width:768, canvas_height:432, people:[{pose_keypoints_2d:raw.flat()}]};
const {draft} = read([frame25]);
assert.equal(draft.people[0].length,18);
assert.equal(draft.people[0][4],null);
assert.deepEqual(draft.people[0][8],[90/768,135/432]);
assert.deepEqual(draft.people[0][17],[180/768,270/432]);
const f = frame({...draft, view:{...draft.view,scale:1,offset_x:0,offset_y:0}});
assert.deepEqual(f.project(draft.people[0][17]),[180,270]);
const copy = portablePose({...draft, name:'bad', revision:'stale', id:'user:existing',image:'file',
    view:{...draft.view,unsafe:true}});
assert.deepEqual(copy,draft);
assert.deepEqual(read({people:[{pose_keypoints_2d:raw.slice(0,18)}]}).fitted,true);
const norm = raw.slice(0,18).map(([x,y,c]) => [x/300,y/400,c]);
const pair = read({people:[{pose_keypoints_2d:norm.flat()},{pose_keypoints_2d:norm}]}).draft;
assert.deepEqual(pair.people[0][0],[0,0]);
assert.deepEqual(pair.people[1][11],[110/300,165/400]);
for (const item of [null,{},[],[frame25,frame25],{people:[]},{people:[{}]}, {...draft,ratio:-1},
    {...draft,hidden:[[19]]},{...draft,hidden:[Array.from({length:18},(_,i)=>i)]},
    {...draft,view:{width:50000}}, {...frame25,canvas_height:0}, {people:[{pose_keypoints_2d:Array(54).fill(0)}]},
    {people:[{pose_keypoints_2d:Array(51).fill(1)}]}, {people:Array(9).fill(draft.people[0])}]) {
    assert.throws(() => read(item));
}
assert.throws(() => parsePose('not a pose'));
console.log('Pose exchange: BODY-18/25, missing joints, aspect, bounds and portable fields passed.');

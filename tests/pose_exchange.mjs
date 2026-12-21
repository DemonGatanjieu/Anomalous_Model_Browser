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
// A joint a detector puts a hair past the edge is on the edge; further out it is dropped, in pixels and in fractions.
const person = (...points) => ({pose_keypoints_2d:Array.from({length:18}, (_,i) => points[i] || [0,0,0]).flat()});
const pixels = read({canvas_width:100, canvas_height:200, people:[person([-1,100,1],[101,100,1],[-5,100,1],[50,202,1],[50,230,1])]}).draft.people[0];
assert.deepEqual(pixels.slice(0,5), [[0,.5],[1,.5],null,[.5,1],null]);
assert.deepEqual(read({people:[person([1.01,.5,1],[.5,-.01,1])]}).draft.people[0].slice(0,2), [[1,.5],[.5,0]]);
assert.deepEqual(portablePose({people:[[[-.008,1.004],...Array(17).fill(null)]]}).people[0][0], [0,1]);
// ComfyUI's OpenPose node: fractions of the picture padded to a multiple of 64.
assert.deepEqual(read({canvas_width:100, canvas_height:128, people:[person([.5,.5,1])]}).draft.people[0][0], [.64,.5]);
// Nobody found says so; a figure without joints is left out; a crowd keeps its eight largest, in their order.
assert.throws(() => read([{people:[], canvas_width:64, canvas_height:64}]), /poseNobody/);
assert.throws(() => read({canvas_width:64, canvas_height:64, people:[person(), person()]}), /poseNobody/);
const crowd = Array.from({length:10}, (_,i) => person([10*i,10,1],[10*i+(i === 3 ? 1 : 9-i/2),i === 5 ? 11 : 90,1]));
const eight = read({canvas_width:100, canvas_height:100, people:[person(), ...crowd]});
assert.equal(eight.dropped, 2);
assert.deepEqual(eight.draft.people.map(p => Math.round(p[0][0]*10)), [0,1,2,4,6,7,8,9]);
console.log('Pose exchange: BODY-18/25, missing joints, aspect, bounds and portable fields passed.');

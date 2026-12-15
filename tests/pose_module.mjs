import assert from 'node:assert/strict';
import {preferredModule, rememberModule, moduleLoader, validPoseModule} from '../web/modules/pose_module.js';

let value = null;
const storage = { getItem:() => value, setItem:(_, next) => { value = next; } };
const xl = {key:'a', model:'a.safetensors', family:'SDXL', kind:'control', verified:true};
const other = {...xl, key:'b',model:'b.safetensors',kind:'union'};
const anima = {...xl,key:'c',family:'Anima',kind:'anima'};
const rows = [xl,other,anima];
const pick = (family, choices=rows) => preferredModule(choices, family, storage);
assert.equal(pick('SDXL').choice,undefined);
assert.equal(pick('Anima').choice,anima);
assert.equal(pick('').choice,undefined);
assert.equal(pick('SDXL',[{...xl,verified:false}]).choice,undefined);
rememberModule(other,'SDXL',storage);
rememberModule(anima,'Anima',storage);
assert.equal(pick('').choice,anima);
assert.equal(pick('SDXL').choice,other);
assert.equal(pick('SDXL',[xl]).missing,true);
assert.equal(pick('SDXL',[xl]).choice,undefined);
assert.equal(pick('SD 1.5').choice,undefined);
assert.equal(pick('',[xl]).missing,true);
assert.ok(!value.includes('safetensors'));
rememberModule(null,'SDXL',storage);
assert.deepEqual(pick('SDXL'),{choice:undefined,missing:false});
assert.deepEqual(pick(''),{choice:undefined,missing:false});
assert.equal(pick('Anima').choice,anima);
value = '{malformed';
assert.equal(pick('Anima').choice,anima);
const root = {type:'CheckpointLoaderSimple', widgets:[{name:'ckpt_name', value:'root.safetensors'}]};
assert.deepEqual(moduleLoader({_nodes:[root]}),{loader:root.type, model:'root.safetensors'});
assert.deepEqual(moduleLoader({_nodes:[root,root]}),{});
assert.deepEqual(moduleLoader({_nodes:[{...root,inputs:[{name:'ckpt_name',link:0}]}]}),{});
assert.deepEqual(moduleLoader({_nodes:[{...root,mode:4}]}),{});

const nodes = {
    reference:{class_type:'LoadImage',inputs:{image:'amb_pose_'+'f'.repeat(32)+'.png'}},
    controlnet:{class_type:'ControlNetLoader',inputs:{control_net_name:xl.model}},
    steer:{class_type:'ControlNetApplyAdvanced',inputs:{image:['reference',0],control_net:['controlnet',0]}},
};
assert.ok(validPoseModule(nodes,xl));
assert.ok(!validPoseModule(nodes,other));
for (const alter of [n=>n.steer.inputs.image=['#1',0], n=>n.steer.wire_to='$sampler',
    n=>n.controlnet.inputs.control_net_name='other.safetensors', n=>n.steer.inputs.vae=['#5',2],
    n=>n.steer.class_type='KSampler', n=>n.reference.inputs.image='../image.png', n=>delete n.steer.inputs.control_net]) {
    const copy = structuredClone(nodes);
    alter(copy);
    assert.ok(!validPoseModule(copy,xl));
}
console.log('Pose module preferences, fallback, stale selection and internal edges passed.');

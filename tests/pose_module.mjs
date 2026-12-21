import assert from 'node:assert/strict';
import {moduleLines, preferredModule, rememberModule, moduleLoader, validPoseModule} from '../web/modules/pose_module.js';

let value = null;
const storage = { getItem:() => value, setItem:(_, next) => { value = next; } };
const xl = {key:'a', model:'a.safetensors', family:'SDXL', kind:'control', verified:true};
const other = {...xl, key:'b',model:'b.safetensors',kind:'union'};
const anima = {...xl,key:'c',family:'Anima',kind:'anima'};
const rows = [xl,other,anima];
const pick = (family, choices=rows) => preferredModule(choices, family, storage);
assert.equal(pick('SDXL').choice,xl);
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
// A model's two lines: its name first; the version first only in a series of the same name, never "v1.0" on its own.
{
    const names = ['ControlNetXL (CNXL)', 'ControlNetXL (CNXL)', 'NoobAI-XL ControlNet-OPENPOSE', 'control_v11p_sd15_openpose'];
    assert.deepEqual(moduleLines(['ControlNetXL (CNXL)', 'xinsir-cn-union-promax'], names), ['xinsir-cn-union-promax', 'ControlNetXL (CNXL)']);
    assert.deepEqual(moduleLines(['NoobAI-XL ControlNet-OPENPOSE', 'openpose model'], names), ['NoobAI-XL ControlNet-OPENPOSE', 'openpose model']);
    assert.deepEqual(moduleLines(['control_v11p_sd15_openpose', 'v1.0'], names), ['control_v11p_sd15_openpose', 'v1.0']);
    assert.deepEqual(moduleLines(['xl', ''], ['xl', 'xl']), ['xl', ''], 'no version: the name, even twice');
}
console.log('Pose module preferences, fallback, stale selection, names and internal edges passed.');
{
    // A depth map's own models and group: remembered apart from the pose ones, its union told "depth".
    const kept = {};
    const store = { getItem: key => kept[key] ?? null, setItem: (key, next) => { kept[key] = next; } };
    rememberModule(other, 'SDXL', store, 'depth');
    assert.equal(preferredModule(rows, 'SDXL', store, 'depth').choice, other);
    assert.equal(preferredModule(rows, 'SDXL', store).choice, xl, 'the pose library still has its own pick');
    const depth = {
        reference: { class_type: 'LoadImage', inputs: { image: 'amb_depth_' + 'a'.repeat(32) + '.png' } },
        controlnet: { class_type: 'ControlNetLoader', inputs: { control_net_name: other.model } },
        union_type: { class_type: 'SetUnionControlNetType', inputs: { control_net: ['controlnet', 0], type: 'depth' } },
        steer: { class_type: 'ControlNetApplyAdvanced', inputs: { image: ['reference', 0], control_net: ['union_type', 0] } },
    };
    assert.ok(validPoseModule(depth, other, 'depth'));
    assert.ok(!validPoseModule(depth, other), 'a depth group is no pose group');
    depth.union_type.inputs.type = 'openpose';
    assert.ok(!validPoseModule(depth, other, 'depth'));
}
console.log('Depth modules passed.');

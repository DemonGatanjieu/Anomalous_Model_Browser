import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeCurrentNode, describeEntryContext, evaluateContextFit, factualParamNote, readCanvasNodeContext } from '../web/modules/node_context.js';
import { loadParameterSets, parameterRows, describeSet, applyParameterChanges } from '../web/modules/node_parameter_sets.js';
import { historyChangeText } from '../web/modules/ui_node_param_rows.js';
import { setShowsFileNames } from '../web/modules/model_names.js';

// what changes and why the rest stays, as "Apply" takes it
const parameterChanges = (node, values) => parameterRows(node, values).filter(row => row.status !== 'same')
    .map(({ status, ...row }) => ({ ...row, keep: status === 'change' ? '' : status }));

const workflow = JSON.parse(readFileSync(new URL('./fixtures/node_context.json', import.meta.url)));
const graph = { serialize: () => workflow };
const ctx = id => readCanvasNodeContext(graph, workflow.nodes.find(n => n.id === id));
assert.deepEqual([ctx(7).stage, ctx(9).stage, ctx(10).stage], ['base', 'upscale', 'continue']);
assert.deepEqual(ctx(9).loras, ['SDXL/portrait_lightning-v1.safetensors']);
assert.deepEqual([ctx(4).promptRole, ctx(5).promptRole, ctx(4).model], ['positive', 'negative', 'Anima\\portrait.safetensors']);
assert.deepEqual(ctx(4).stageKinds, ['base', 'upscale']);
assert.equal(ctx(11).fastLora, null);
const split = workflow.nodes.find(n => n.id === 9);
split.widgets_values = ['enable', 9, 'fixed', 8, 4, 'euler', 'normal', 8, 12, 'disable'];
assert.deepEqual([ctx(9).stage, ctx(10).stageIndex, ctx(10).stage, ctx(4).stage], ['', 2, 'upscale', 'base']);
split.widgets_values = [];
assert.equal(describeCurrentNode(ctx(11), null), '');
const index = { byPath: new Map([['anima/portrait.safetensors', { filename: 'portrait.safetensors', name: 'RealSkin', version_name: '1.3', base: 'Anima' }],
    ['flux.gguf', { filename: 'flux.gguf', base: 'Flux' }]]) };
const saved = new Map();
globalThis.window = new EventTarget();
globalThis.localStorage = { getItem: k => saved.get(k), setItem: (k,v) => saved.set(k,v) };
assert.match(describeCurrentNode(ctx(9), index), /第 2 段放大采样.*RealSkin · 1.3.*加速/);
setShowsFileNames(true);
assert.match(describeCurrentNode(ctx(9), index), /portrait.safetensors/);
setShowsFileNames(false);
const sampler = { id: 1, type: 'KSampler' };
const fit = (a,b,node = sampler) => evaluateContextFit(a,b,index,node);
const lone = value => readCanvasNodeContext(null, {id:1,type:'LoraLoader',widgets:[{value}]});
assert.equal(lone('flux.gguf').model,'');
assert.deepEqual(fit(lone('flux.gguf'),lone(ctx(7).model),{type:'LoraLoader'}).reasons,['base']);
assert.deepEqual(fit(ctx(7), { ...ctx(9), model: 'flux.gguf', fastLora: false }).reasons, ['base','stage','fast']);
assert.equal(fit(ctx(7),ctx(11)).tier, 'fit');
assert.equal(fit(ctx(4),ctx(7)).tier, 'fit');
assert.equal(fit(ctx(4),ctx(10)).tier, 'other');
assert.deepEqual(fit(ctx(4),ctx(5),{type:'CLIPTextEncode'}).reasons, ['role']);
assert.match(describeEntryContext({}, ctx(9), index, 'KSamplerAdvanced', 'KSampler'), /KSamplerAdvanced/);

const boxes = ['seed','steps','cfg','sampler_name','scheduler','denoise'];
const original = [3,20,7,'euler','normal',1];
sampler.widgets = boxes.map((name,i) => ({name,value:original[i]}));
sampler.widgets_values = [...original];
const named = {seed:99,steps:8,cfg:2,sampler_name:'heun',scheduler:'karras',denoise:.25,start_at_step:3};
globalThis.fetch = async url => ({ok:true,json:async()=>url.includes('/materials/') ? {materials:[
    {name:'relay',blocks:[{source_type:'KSamplerAdvanced', named_values:named, context:ctx(9)}]},
    {name:'base',blocks:[{source_type:'KSamplerAdvanced', named_values:named, context:ctx(7)}]}]} : {}});
const entries = await loadParameterSets(sampler.type, {boxes});
assert.equal(entries.length, 2);
const values = entries[0].values;
assert.deepEqual(values,[undefined,8,2,'heun','karras',undefined]);
const rows = parameterRows(sampler,values);
const plain = {...ctx(7),fastLora:false};
assert.match(factualParamNote(sampler,rows,plain), /极低步数/);
assert.equal(factualParamNote(sampler,rows,ctx(7)), '');
assert.match(factualParamNote(sampler,parameterRows(sampler,[,,,,,.6]),plain), /轻度重绘/);
assert.match(factualParamNote({type:'UNETLoader',widgets:[{name:'weight_dtype'}]},[{index:0,status:'change',to:'fp8_e4m3fn'}],{}), /FP8/);
assert.match(describeSet(sampler,rows,index).conclusion,/等/);
globalThis.anomalous_browser_lang='en';
assert.match(describeSet(sampler,rows,index).conclusion,/, etc\./);
assert.match(historyChangeText(index,rows[1],'from','to'), /^CFG /);
const app = {graph:{getNodeById:()=>sampler,beforeChange(){},afterChange(){},change(){},setDirtyCanvas(){}}, canvas:{setDirty(){}}};
const action = applyParameterChanges(app,sampler,parameterChanges(sampler,values));
assert.deepEqual(sampler.widgets.map(w=>w.value),[3,8,2,'heun','karras',1]);
action.undo();
assert.deepEqual(sampler.widgets.map(w=>w.value),original);
for (const [target, source, boxes, named, expected] of [
    ['KSamplerAdvanced','KSampler',['start_at_step','steps','cfg','end_at_step'], {start_at_step:4,steps:20,cfg:6,end_at_step:25},[undefined,20,6,undefined]],
    ['LoraLoader','LoraLoaderModelOnly',['lora_name','strength_model','strength_clip'],{lora_name:'a.pt',strength_model:.7,strength_clip:0},['a.pt',.7,undefined]],
    ['LoraLoaderModelOnly','LoraLoader',['lora_name','strength_model'],{lora_name:'a.pt',strength_model:.7,strength_clip:0},['a.pt',.7]],
]) {
    globalThis.fetch = async url => ({ok:true,json:async()=>url.includes('/notebooks/') ? {combos:[{name:'pair',nodes:[{source_type:source,values:named,named_values:named}]}]} : {}});
    assert.deepEqual((await loadParameterSets(target,{boxes}))[0].values,expected);
}
console.log('Current node context, safe compatibility, labels and undo passed.');

/** Disposable file headers and an Anima socket contract. No downloads or inference. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

export async function poseFixtures(base, plugin) {
    const write = async (folder, name, keys) => {
        const dir = path.join(base,'models',folder);
        await fs.mkdir(dir,{recursive:true});
        const header = Buffer.from(JSON.stringify(Object.fromEntries(keys.map((key,i) =>
            [key,{dtype:'U8',shape:[1],data_offsets:[i,i+1]}]))));
        const size = Buffer.alloc(8);
        size.writeBigUInt64LE(BigInt(header.length));
        const bytes = Buffer.concat([size,header,Buffer.alloc(keys.length)]);
        await fs.writeFile(path.join(dir,name),bytes);
        return {size:bytes.length, sha256:createHash('sha256').update(bytes).digest('hex')};
    };
    const shared = ['model.diffusion_model.input_blocks.0.weight','first_stage_model.encoder.weight'];
    await write('checkpoints','alpha.safetensors',[...shared,'conditioner.embedders.1.weight']);
    await write('checkpoints','beta.safetensors',[...shared,'cond_stage_model.transformer.text_model.weight']);
    await write('diffusion_models','gamma.safetensors',['model.diffusion_model.llm_adapter.weight']);
    await write('text_encoders','qwen_3_06b.safetensors',['model.layers.0.self_attn.weight','model.embed_tokens.weight']);
    await write('vae','qwen_image.safetensors',['encoder.down.0.block.weight']);
    await write('loras','style.safetensors',['lora_unet_input_blocks.lora_up.weight']);
    const catalog = path.join(plugin,'api','block_models.json');
    const models = JSON.parse(await fs.readFile(catalog,'utf8'));
    for (const [id,name] of [['thibauld_openpose_sdxl','xl'],['openpose_sd15_fp16','v15'],['anima_lllite_pose','anima']]) {
        const stamp = await write('controlnet',name+'.safetensors',['input_hint_block.'+name+'.weight']);
        Object.assign(models[id], stamp);
    }
    await fs.writeFile(catalog,JSON.stringify(models));
    // This file belongs to the fixture copy under the temporary custom_nodes directory.
    await fs.appendFile(path.join(plugin,'__init__.py'), `
import folder_paths
class PoseSocketFixture:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required":{"model":("MODEL",), "lllite_name":(folder_paths.get_filename_list("controlnet"),),
                            "image":("IMAGE",), "strength":("FLOAT",{"default":1.0}),
                            "start_percent":("FLOAT",{"default":0.0}), "end_percent":("FLOAT",{"default":1.0}),
                            "preserve_wrapper":("BOOLEAN",{"default":True})}}
    RETURN_TYPES = ("MODEL",)
    FUNCTION = "apply"
    def apply(self, **kwargs):
        raise RuntimeError("Wiring fixture cannot run inference")
NODE_CLASS_MAPPINGS["AnimaLLLiteApply_sdscripts"] = PoseSocketFixture
`);
}

async function settled(page) {
    await page.waitForFunction(() => {
        const tracker = window.app.extensionManager.workflow.activeWorkflow.changeTracker;
        return !tracker._restoringState && !tracker.constructor.isLoadingGraph && !tracker.changeCount;
    });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function build(page, family) {
    await settled(page);
    await page.evaluate(family => {
        const g = window.app.graph;
        g.clear();
        const add = (type,values={}) => {
            const n = window.LiteGraph.createNode(type);
            g.add(n);
            for (const [name,value] of Object.entries(values)) n.widgets.find(w => w.name === name).value = value;
            return n;
        };
        const wire = (from,output,to,input) => {
            if (!from.connect(output,to,to.inputs.findIndex(i => i.name === input))) throw Error('Fixture link missing ' + input);
        };
        const anima = family === 'anima';
        const root = anima ? add('UNETLoader',{unet_name:'gamma.safetensors'})
            : add('CheckpointLoaderSimple',{ckpt_name:(family === 'xl' ? 'alpha' : 'beta')+'.safetensors'});
        const clip = anima ? add('CLIPLoader',{clip_name:'qwen_3_06b.safetensors'}) : root;
        const vae = anima ? add('VAELoader',{vae_name:'qwen_image.safetensors'}) : root;
        const lora = add('LoraLoader',{lora_name:'style.safetensors'});
        wire(root,0,lora,'model');
        wire(clip,anima ? 0 : 1,lora,'clip');
        const sampler = add('KSampler');
        wire(lora,0,sampler,'model');
        for (const name of ['positive','negative']) {
            const text = add('CLIPTextEncode',{text:name});
            wire(lora,1,text,'clip');
            wire(text,0,sampler,name);
        }
        wire(add('EmptyLatentImage'),0,sampler,'latent_image');
        const decode = add('VAEDecode');
        wire(sampler,0,decode,'samples');
        wire(vae,anima ? 0 : 2,decode,'vae');
        wire(decode,0,add('SaveImage'),'images');
        window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
        window.dispatchEvent(new CustomEvent('graphChanged'));
    },family);
    await settled(page);
    await page.evaluate(() => window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState());
}

async function verify(page, family) {
    const report = await page.evaluate(() => {
        const g = window.app.graph;
        const find = type => g._nodes.find(n => n.type === type);
        const source = (n,name) => {
            const id = n.inputs.find(i => i.name === name).link;
            const link = g.getLink?.(id) ?? g.links[id];
            return g.getNodeById(link.origin_id);
        };
        const sampler = find('KSampler');
        const steer = find('ControlNetApplyAdvanced') || find('AnimaLLLiteApply_sdscripts');
        const control = find('ControlNetLoader');
        const value = (n,k) => n.widgets.find(w => w.name === k).value;
        return {
            image:source(steer,'image').type,
            model:source(sampler,'model').type,
            upstream:control ? source(steer,'vae').type : source(steer,'model').type,
            prompts:['positive','negative'].map(k => value(source(control ? steer : sampler,k),'text')),
            inputs:['positive','negative'].map(k => source(sampler,k).type),
            control:control ? value(source(steer,'control_net'),'control_net_name') : value(steer,'lllite_name'),
        };
    });
    assert.deepEqual(report, {image:'LoadImage',model:family === 'anima' ? 'AnimaLLLiteApply_sdscripts' : 'LoraLoader',
        upstream:family === 'anima' ? 'LoraLoader' : 'CheckpointLoaderSimple', prompts:['positive','negative'],
        inputs:Array(2).fill(family === 'anima' ? 'CLIPTextEncode' : 'ControlNetApplyAdvanced'),control:family+'.safetensors'});
}

export async function exerciseWiring(page, shell, origin) {
    // The preview's quiet auto-wire button; the editor has its own, hidden while browsing.
    const apply = page.locator('.anomalous-pose-preview .anomalous-pose-wire');
    const reason = page.locator('.anomalous-pose-preview .anomalous-pose-wire-reason');
    const open = async () => {
        await shell();
        await page.locator('#anomalous-poses-btn').click();
        await page.locator('.anomalous-pose-pick').first().click();
        await apply.waitFor();
    };
    for (const family of ['xl','v15','anima']) {
        await build(page, family);
        await open();
        await page.waitForFunction(() => !document.querySelector('.anomalous-pose-preview .anomalous-pose-wire')?.disabled ||
            /^(?!正在核对).+/.test(document.querySelector('.anomalous-pose-preview .anomalous-pose-wire-reason')?.textContent || ''));
        assert.equal(await apply.isEnabled(),true,family+' '+await reason.textContent());
        await apply.click();
        await page.waitForFunction(() => !document.querySelector('.anomalous-pose-preview .anomalous-pose-wire') ||
            document.querySelector('.anomalous-pose-note.is-bad'));
        assert.equal(await apply.count(),0,family+' '+await page.locator('.anomalous-pose-note').allTextContents());
        await verify(page,family);
        await open();
        await reason.filter({hasText:'已有控制'}).waitFor();
        assert.equal(await apply.isDisabled(),true);
        assert.equal(await page.locator('.anomalous-pose-preview .anomalous-pose-insert').isEnabled(),true);
        await page.locator('#anomalous-close').click();
        await settled(page);
        const history = await page.evaluate(() => {
            const tracker = window.app.extensionManager.workflow.activeWorkflow.changeTracker;
            const old = tracker.undoQueue?.at(-1);
            const diff = tracker.activeState.nodes.flatMap(n => {
                const other = old?.nodes.find(item => item.id === n.id);
                if (!other) return [n.type];
                return Object.keys(n).filter(k => JSON.stringify(n[k]) !== JSON.stringify(other[k])).map(k => n.type+'.'+k);
            });
            const size = state => state?.nodes.find(n => n.type === 'LoadImage')?.size;
            return {diff, prior:old?.nodes?.length, count:tracker.activeState.nodes.length,
                sizes:[size(old),size(tracker.activeState)]};
        });
        await page.keyboard.press('Control+z');
        await page.waitForFunction(() => window.app.graph._nodes.some(n => n.type === 'LoraLoader') &&
            !window.app.graph._nodes.some(n => n.type === 'LoadImage')).catch(() => {
            throw Error(family+' undo did not restore the graph '+JSON.stringify(history));
        });
        assert.equal(await page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoraLoader').length),1);
    }
    // A canvas edit between preflight and rendering cancels the insertion, without undoing that edit.
    await build(page,'xl');
    await open();
    await page.waitForFunction(() => document.querySelector('.anomalous-pose-preview .anomalous-pose-wire:enabled') != null);
    await page.route('**/anomalous/poses/block', async route => {
        await page.evaluate(() => {
            const sampler = window.app.graph._nodes.find(n => n.type === 'KSampler');
            sampler.widgets.find(w => w.name === 'steps').value = 42;
        });
        await route.continue();
    },{times:1});
    await apply.click();
    await page.locator('.anomalous-pose-note.is-bad').filter({hasText:'已变更'}).waitFor();
    assert.deepEqual(await page.evaluate(() => {
        const nodes = window.app.graph._nodes;
        const steps = nodes.find(n => n.type === 'KSampler').widgets.find(w => w.name === 'steps').value;
        return [nodes.length,steps];
    }),[8,42]);
    await page.locator('#anomalous-close').click();
    await build(page,'xl');
    const call = async () => (await (await page.request.post(origin+'/anomalous/mcp', {
        data:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'add_nodes',arguments:{pose_id:'wave'}}},
    })).json()).result;
    const placed = await call();
    assert.ok(placed && !placed.isError,JSON.stringify(placed?.content));
    await verify(page,'xl');
    // Async preview layout can still change size. Compare every node, setting and link.
    const contents = () => page.evaluate(() => {
        const graph = window.app.graph.serialize();
        return {nodes:graph.nodes.map(({id,type,pos,mode,widgets_values}) =>
            ({id,type,pos,mode,widgets_values})), links:graph.links};
    });
    const before = await contents();
    const refused = await call();
    assert.ok(refused.isError);
    assert.match(JSON.stringify(refused.content),/已有控制|Controls already present/);
    assert.deepEqual(await contents(),before);
}

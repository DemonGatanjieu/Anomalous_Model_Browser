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
    for (const [id,name] of [['thibauld_openpose_sdxl','xl'],['union_promax_sdxl','union'],['openpose_sd15_fp16','v15'],['anima_lllite_pose','anima']]) {
        const stamp = await write('controlnet',name+'.safetensors',['input_hint_block.'+name+'.weight']);
        Object.assign(models[id], stamp);
    }
    // Pose models known only by name, so SDXL has more than the Control menu lists before AMB's model picker.
    for (const name of ['noobai_xl_openpose','sdxl_openpose_extra']) await write('controlnet',name+'.safetensors',['input_hint_block.'+name+'.weight']);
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
        // ComfyUI keeps a node's last picture by its number across clear(); a new node with that number would show it.
        const outputs = window.app.nodeOutputs || {};
        for (const id of Object.keys(outputs)) delete outputs[id];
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

/** Verify the user's detached placement against the host's own graph, selection and undo stack. */
export async function exerciseModules(page, shell, check) {
    // One "Place on canvas" for everything; the Control chip beside the output size says what it brings.
    const main = page.locator('.anomalous-pose-insert:visible');
    const chip = page.locator('.anomalous-pose-module-chip:visible');
    const ghost = page.locator('.anomalous-pose-follow');
    const menu = page.locator('.anomalous-pose-module-menu');
    const choose = async name => {
        await chip.click();
        await menu.waitFor();
        await (name ? menu.locator('button[title="'+name+'.safetensors"]') : menu.getByRole('button',{name:/只放骨架图/})).click();
        await menu.waitFor({state:'detached'});
    };
    const storage = () => page.evaluate(() => localStorage.getItem('anomalous_pose_controls_v1'));
    const open = async () => {
        await shell();
        await page.locator('#anomalous-poses-btn').click();
        await page.locator('.anomalous-pose-pick[data-id="wave"]').click();
        await page.locator('.anomalous-pose-module-chip:visible:enabled').waitFor();
    };
    const base = async family => {
        if (family) await build(page, family);
        await page.evaluate(empty => {
            const {canvas,graph} = window.app;
            canvas.ds.scale = 1;
            canvas.ds.offset[0] = canvas.ds.offset[1] = 0;
            if (empty) {
                graph.clear();
                for (const id of Object.keys(window.app.nodeOutputs || {})) delete window.app.nodeOutputs[id];
            }
            else for (const n of graph._nodes) n.pos = [-900,-900];
            window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
        }, !family);
        await settled(page);
    };
    const graph = () => page.evaluate(() => window.app.graph._nodes.map(n=>({
        id:n.id, type:n.type, pos:[...n.pos], pins:(n.inputs || []).map(i=>[i.name,i.link]),
        // ComfyUI rebuilds the transient preview on restore. Compare the actual workflow values.
        values:Object.fromEntries((n.widgets || []).filter(w=>w.type !== 'button' && w.name !== '$$canvas-image-preview')
            .map(w=>[w.name,w.value])),
    })));
    const complete = async (before, name, count, x=526, y=235) => {
        await ghost.waitFor({state:'detached'});
        await page.waitForFunction(() => !document.querySelector('.anomalous-pose-preview') ||
            document.querySelector('.anomalous-pose-note.is-bad'));
        assert.equal(await main.count(),0,name+' '+await page.locator('.anomalous-pose-note').allTextContents());
        await settled(page);
        const after = await graph();
        assert.deepEqual(after.slice(0,before.length), before);
        const added = after.slice(before.length);
        assert.equal(added.length,count);
        const image = added.find(n => n.type === 'LoadImage');
        assert.match(image.values.image,/^amb_pose_.*\.png$/);
        assert.deepEqual(image.pos,[x,y]);
        const pins = added.flatMap(n => n.pins.filter(([,id])=>id!=null).map(([pin])=>pin));
        assert.deepEqual(pins.sort(), ['image', ...Array(count-2).fill('control_net')].sort());
        const models = added.map(n => n.values.control_net_name || n.values.lllite_name).filter(Boolean);
        assert.deepEqual(models,[name+'.safetensors']);
        if (name === 'union') assert.equal(added.find(n=>n.type==='SetUnionControlNetType').values.type,'openpose');
        const selected = await page.evaluate(() => Object.values(window.app.canvas.selected_nodes || {}).map(n => n.id));
        assert.deepEqual(selected.sort(),added.map(n=>n.id).sort());
        await page.keyboard.press('Control+z');
        await page.waitForFunction(count => window.app.graph._nodes.length === count, before.length);
        await settled(page);
        assert.deepEqual(await graph(),before);
    };
    await base('xl');
    await open();
    // Four SDXL models and nothing chosen yet: the image only, until a model is picked. Six models in all, so the
    // menu is short: this workflow's family, then every model in AMB's picker.
    assert.match(await chip.textContent(),/只放骨架图/);
    await chip.click();
    await menu.waitFor();
    await check('.anomalous-pose-module-menu');
    assert.equal(await menu.locator('.anomalous-pose-module-pick').count(),5);
    assert.match(await menu.locator('.anomalous-pose-module-all').textContent(),/浏览全部控制模型（6）/);
    assert.match(await menu.textContent(),/SDXL 底模会记住这个选择/);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'detached'});
    // Picking only chooses: nothing follows the pointer, and the choice is remembered at once.
    await choose('union');
    assert.equal(await ghost.count(),0);
    assert.match(await chip.textContent(),/union/);
    const prior = await storage();
    assert.ok(prior);
    await main.click();
    await ghost.waitFor();
    await page.keyboard.press('Escape');
    await ghost.waitFor({state:'detached'});
    const original = await graph();
    await main.click();
    await ghost.waitFor();
    await page.mouse.click(526,235);
    await complete(original,'union',4);
    await open();
    assert.match(await chip.textContent(),/union/);
    await choose('xl');
    assert.notEqual(await storage(),prior);
    await main.click();
    await ghost.waitFor();
    await page.mouse.click(526,235);
    await complete(original,'xl',3);
    // AMB's model picker holds every model; its pick becomes the choice and leads the recent ones.
    await open();
    await chip.click();
    await menu.locator('.anomalous-pose-module-all').click();
    const picker = page.locator('.anomalous-ai-connect-overlay').filter({hasText:'选择姿势控制模型'});
    await picker.waitFor();
    await check('.anomalous-ai-connect-overlay');
    await picker.locator('.anomalous-ai-pick-grid button, .anomalous-ai-pick-card').filter({hasText:/noobai_xl_openpose/}).first().click();
    await picker.getByRole('button',{name:/^好了$/}).click();
    await picker.waitFor({state:'detached'});
    assert.match(await chip.textContent(),/noobai_xl_openpose/);
    await chip.click();
    await menu.waitFor();
    assert.match(await menu.locator('.anomalous-pose-module-heading').first().textContent(),/最近用过/);
    assert.match(await menu.locator('.anomalous-pose-module-pick[aria-pressed="true"]').textContent(),/noobai_xl_openpose/);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'detached'});
    await page.locator('#anomalous-close').click();
    for (const [family,name,count] of [['v15','v15',3],['anima','anima',2],['','anima',2]]) {
        await base(family);
        const before = await graph();
        await open();
        assert.ok((await chip.textContent()).includes(name));
        await main.click();
        await ghost.waitFor();
        await page.mouse.click(526,235);
        await complete(before,name,count);
    }
    // The image only is a choice too, remembered for SDXL: one LoadImage, no control nodes.
    await base('xl');
    let before = await graph();
    await open();
    await choose('');
    assert.match(await chip.textContent(),/只放骨架图/);
    await main.click();
    await ghost.waitFor();
    await page.mouse.click(526,235);
    await ghost.waitFor({state:'detached'});
    await settled(page);
    const added = (await graph()).slice(before.length);
    assert.deepEqual(added.map(n => n.type),['LoadImage']);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(count => window.app.graph._nodes.length === count, before.length);
    await settled(page);
    await open();
    assert.match(await chip.textContent(),/只放骨架图/);
    // A drag of the editor's button with a model chosen drops the group on empty canvas.
    await choose('xl');
    before = await graph();
    await page.locator('.anomalous-pose-edit').click();
    await page.getByRole('button',{name:'镜像',exact:true}).click();
    await main.scrollIntoViewIfNeeded();
    const box = await main.boundingBox();
    await page.mouse.move(box.x+24,box.y+12);
    await page.mouse.down();
    await page.mouse.move(box.x+48,box.y+18,{steps:4});
    await page.locator('.anomalous-material-drag-hint').waitFor();
    await page.mouse.move(525,234,{steps:12});
    await page.mouse.move(526,235);
    await page.mouse.up();
    await complete(before,'xl',3);
    // Leave the image only chosen, as a new user has it.
    await page.evaluate(() => localStorage.removeItem('anomalous_pose_controls_v1'));
}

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
    await write('diffusion_models','moss-image.safetensors',['model.diffusion_model.moss.weight']);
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

/** A plain text-to-image canvas: 'xl', 'v15', 'anima', or 'moss' (known by its file's name). */
export async function build(page, family) {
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
        const anima = family === 'anima' || family === 'moss';
        const root = anima ? add('UNETLoader',{unet_name:(family === 'moss' ? 'moss-image' : 'gamma')+'.safetensors'})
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

/** The pose library on a fresh window: choose `id`, wait until the bar has looked at the canvas. */
async function library(page, shell, id = 'wave') {
    await shell();
    await page.locator('#anomalous-poses-btn').click();
    await page.locator(`.anomalous-pose-pick[data-id="${id}"]`).click();
    await page.locator('.anomalous-pose-module-chip:visible:enabled').waitFor();
    await page.waitForFunction(() => document.querySelector('.anomalous-pose-use-go[aria-busy="false"]'));
}

/** In the open Control panel: wire up pose control, "Change", and `name` in AMB's model picker (one click closes it). */
async function pickModel(page, name) {
    const menu = page.locator('.anomalous-pose-module-menu');
    const auto = menu.locator('[data-choice="auto"]');
    if (await auto.getAttribute('aria-checked') !== 'true') await auto.click();
    await menu.locator('.anomalous-pose-module-change').first().click();
    await menu.waitFor({state:'detached'});
    const picker = page.locator('.anomalous-ai-connect-overlay').filter({hasText:'选择姿势控制模型'});
    await picker.waitFor();
    await picker.locator(`.anomalous-ai-pick-card[title$="(${name}.safetensors)"]`).click();
    await picker.waitFor({state:'detached'});
}

/** Pick `name` (a model file without .safetensors, or '' for the image only) in the Control panel. */
async function choose(page, name) {
    const menu = page.locator('.anomalous-pose-module-menu');
    await page.locator('.anomalous-pose-module-chip:visible').click();
    await menu.waitFor();
    if (name) await pickModel(page, name);
    else {
        await menu.locator('[data-choice="image"]').click();
        await menu.waitFor({state:'detached'});
    }
    await page.waitForFunction(() => document.querySelector('.anomalous-pose-use-go[aria-busy="false"]'));
}

export async function exerciseWiring(page, shell, origin) {
    const go = page.locator('.anomalous-pose-use-go');
    const closed = () => page.locator('.is-pose-picker').waitFor({state:'detached'});
    const picture = () => page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage')
        .map(n => n.widgets.find(w => w.name === 'image').value));
    for (const family of ['xl','v15','anima']) {
        await build(page, family);
        await page.evaluate(() => localStorage.removeItem('anomalous_pose_controls_v1'));
        await library(page, shell);
        // The model chosen in Control is the one wired, not the server's own pick.
        await choose(page, family);
        await go.filter({hasText:'接到画布上'}).waitFor();
        assert.match(await page.locator('.anomalous-pose-use-status').textContent(),/自动接好控制/);
        await go.click();
        await closed();
        await verify(page,family);
        const [wired] = await picture();
        // Now a pose picture is in use: the same button swaps it, nothing else changes.
        await library(page, shell, 'relaxed');
        await go.filter({hasText:'换成这个'}).waitFor();
        assert.match(await page.locator('.anomalous-pose-use-status').textContent(),/画布上正在用「挥手/);
        // The control model's row agrees: the canvas's own stays.
        assert.match(await page.locator('.anomalous-pose-module-chip:visible').textContent(),/画布上的，不动/);
        const count = await page.evaluate(() => window.app.graph._nodes.length);
        await go.click();
        await closed();
        await verify(page,family);
        const [swapped] = await picture();
        assert.notEqual(swapped,wired);
        assert.equal(await page.evaluate(() => window.app.graph._nodes.length),count);
        await settled(page);
        await page.keyboard.press('Control+z');
        await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
            n.widgets.find(w => w.name === 'image').value === file),wired);
        await settled(page);
        const history = await page.evaluate(() => {
            const tracker = window.app.extensionManager.workflow.activeWorkflow.changeTracker;
            const old = tracker.undoQueue?.at(-1);
            const diff = tracker.activeState.nodes.flatMap(n => {
                const other = old?.nodes.find(item => item.id === n.id);
                if (!other) return [n.type];
                return Object.keys(n).filter(k => JSON.stringify(n[k]) !== JSON.stringify(other[k])).map(k => n.type+'.'+k);
            });
            return {diff, prior:old?.nodes?.length, count:tracker.activeState.nodes.length};
        });
        await page.keyboard.press('Control+z');
        await page.waitForFunction(() => window.app.graph._nodes.some(n => n.type === 'LoraLoader') &&
            !window.app.graph._nodes.some(n => n.type === 'LoadImage')).catch(() => {
            throw Error(family+' undo did not restore the graph '+JSON.stringify(history));
        });
        assert.equal(await page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoraLoader').length),1);
    }
    // A canvas edit between the check and the wiring cancels it, without undoing that edit.
    await build(page,'xl');
    await library(page, shell);
    await choose(page,'xl');
    await go.filter({hasText:'接到画布上'}).waitFor();
    await page.route('**/anomalous/poses/block', async route => {
        await page.evaluate(() => {
            const sampler = window.app.graph._nodes.find(n => n.type === 'KSampler');
            sampler.widgets.find(w => w.name === 'steps').value = 42;
        });
        await route.continue();
    },{times:1});
    await go.click();
    await page.locator('.anomalous-pose-use .anomalous-pose-note.is-bad').filter({hasText:'已变更'}).waitFor();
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

/** A canvas AMB cannot wire: the group goes right of the workflow, checked against the host's graph, selection and undo. */
export async function exerciseModules(page, shell, check) {
    const go = page.locator('.anomalous-pose-use-go');
    const chip = page.locator('.anomalous-pose-module-chip:visible');
    const menu = page.locator('.anomalous-pose-module-menu');
    const status = page.locator('.anomalous-pose-use-status');
    const storage = () => page.evaluate(() => localStorage.getItem('anomalous_pose_controls_v1'));
    // A workflow with two samplers (or none at all): nothing to auto-wire into.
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
            else graph.add(window.LiteGraph.createNode('KSampler'));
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
    // Right of the whole workflow, level with its top (pose_use.js).
    const beside = () => page.evaluate(() => {
        const nodes = window.app.graph._nodes;
        if (!nodes.length) return [80,80];
        return [Math.round(Math.max(...nodes.map(n => n.pos[0] + n.size[0])) + 80), Math.round(Math.min(...nodes.map(n => n.pos[1])))];
    });
    const complete = async (before, spot, name, count) => {
        await page.waitForFunction(() => !document.querySelector('.is-pose-picker') ||
            document.querySelector('.anomalous-pose-note.is-bad'));
        assert.equal(await go.count(),0,name+' '+await page.locator('.anomalous-pose-note').allTextContents());
        await settled(page);
        const after = await graph();
        assert.deepEqual(after.slice(0,before.length), before);
        const added = after.slice(before.length);
        assert.equal(added.length,count);
        const image = added.find(n => n.type === 'LoadImage');
        assert.match(image.values.image,/^amb_pose_.*\.png$/);
        assert.equal(Math.round(Math.min(...added.map(n => n.pos[0]))),spot[0]);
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
    await page.evaluate(() => localStorage.removeItem('anomalous_pose_controls_v1'));
    await base('xl');
    await library(page, shell);
    // Nothing chosen yet: the family's first verified model. The panel lists no models: two cards, and under the first
    // the one model in use with "Change (6)", AMB's picker.
    assert.match(await chip.textContent(),/union/);
    await go.filter({hasText:'放一组控制节点'}).waitFor();
    // Two ways, a button each; this canvas cannot take the wiring, so Home's stands out. Edit pose and ⋯ sit by the name.
    assert.equal(await page.locator('.anomalous-pose-way:visible').count(),2);
    assert.match(await page.locator('.anomalous-pose-way.is-main:visible').getAttribute('class'),/anomalous-pose-use-draw/);
    assert.equal(await page.locator('.anomalous-pose-use-head:visible :is(.anomalous-pose-use-edit, .anomalous-pose-use-more)').count(),2);
    assert.match(await status.textContent(),/多个采样器.*会在工作流右边放一组控制节点/);
    await chip.click();
    await menu.waitFor();
    await check('.anomalous-pose-module-menu');
    assert.equal(await menu.locator('[data-choice="auto"]').getAttribute('aria-checked'),'true');
    assert.equal(await menu.locator('[data-choice="image"]').getAttribute('aria-checked'),'false');
    const slot = menu.locator('.anomalous-pose-module-slot');
    assert.match(await slot.locator('.anomalous-pose-module-label').textContent(),/当前模型 · SDXL/);
    assert.match(await slot.locator('.anomalous-pose-module-change').textContent(),/更换 \(6\)/);
    assert.match(await slot.locator('.anomalous-pose-module-first').textContent(),/union/);
    assert.doesNotMatch(await menu.textContent(),/未核验|会记住/);
    assert.ok((await menu.boundingBox()).height < 330, 'a small panel: ' + (await menu.boundingBox()).height);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'detached'});
    // Picking only chooses, and is remembered at once.
    await choose(page,'union');
    assert.match(await chip.textContent(),/union/);
    const prior = await storage();
    assert.ok(prior);
    const original = await graph();
    let spot = await beside();
    await go.click();
    await complete(original,spot,'union',4);
    await library(page, shell);
    assert.match(await chip.textContent(),/union/);
    await choose(page,'xl');
    assert.notEqual(await storage(),prior);
    await go.click();
    await complete(original,spot,'xl',3);
    // AMB's model picker holds every model; one click picks it and closes, no Done button.
    await library(page, shell);
    await chip.click();
    await menu.locator('.anomalous-pose-module-change').click();
    const picker = page.locator('.anomalous-ai-connect-overlay').filter({hasText:'选择姿势控制模型'});
    await picker.waitFor();
    await check('.anomalous-ai-connect-overlay');
    assert.equal(await picker.getByRole('button',{name:/^好了$/}).count(),0);
    const chosenCard = picker.locator('.anomalous-ai-pick-card.is-on');
    const [badgeBox, typeBox] = [
        await chosenCard.locator('.anomalous-ai-pick-badge').boundingBox(),
        await chosenCard.locator('.anomalous-ai-pick-type').boundingBox(),
    ];
    assert.ok(badgeBox && typeBox && badgeBox.x + badgeBox.width <= typeBox.x + 1, 'Selected badge stays clear of the type pill');
    await picker.locator('.anomalous-ai-pick-card').filter({hasText:/noobai_xl_openpose/}).first().click();
    await picker.waitFor({state:'detached'});
    assert.match(await chip.textContent(),/noobai_xl_openpose/);
    await chip.click();
    await menu.waitFor();
    assert.match(await menu.locator('.anomalous-pose-module-first').textContent(),/noobai_xl_openpose/);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'detached'});
    // ⋯ keeps the group the button would place as one of the user's combos, the canvas untouched; the Combos page
    // files it under Skeleton, labelled, with the skeleton as its picture.
    const untouched = await graph();
    // A second click on ⋯ closes its menu (it used to reopen it: a flicker, and the menu stayed).
    const moreButton = page.locator('.anomalous-pose-use-tools:visible .anomalous-pose-use-more');
    await moreButton.click();
    await page.locator('.anomalous-action-menu').waitFor();
    await moreButton.click();
    await page.locator('.anomalous-action-menu').waitFor({state:'detached'});
    assert.equal(await moreButton.getAttribute('aria-expanded'),'false');
    await moreButton.click();
    await page.locator('.anomalous-action-menu').getByText('存为搭配').click();
    const keep = page.locator('.anomalous-structure-dialog');
    await keep.waitFor();
    assert.match(await keep.locator('.anomalous-structure-name').inputValue(),/^挥手问候 · .*noobai_xl_openpose/);
    await keep.getByRole('button',{name:'保存搭配'}).click();
    await page.locator('.anomalous-pose-note').filter({hasText:/已存为搭配「挥手问候 · /}).waitFor();
    assert.deepEqual(await graph(),untouched);
    // Chips show once there are two categories to tell apart: a prompt-only combo beside it.
    const plain = {filename:'smoke-plain.json', name:'smoke-plain', data:{name:'smoke-plain', promptEn:'a lake', loras:[], mainModel:null}};
    await page.evaluate(note => fetch('/anomalous/save_notebook', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(note)}), plain);
    await page.evaluate(() => window.anomalousBrowserInstance.show({page:'combos'}));
    const skeleton = page.locator('.anomalous-combo-kind-chip[data-kind="pose"]');
    await skeleton.waitFor();
    await skeleton.click();
    const kept = page.locator('.anomalous-combo-card').filter({hasText:'挥手问候'});
    await kept.waitFor();
    assert.equal(await page.locator('.anomalous-combo-card').count(),1);
    assert.equal(await kept.locator('.anomalous-combo-kind').textContent(),'骨架');
    await page.waitForFunction(() => document.querySelector('.anomalous-combo-cover.is-pose img')?.naturalWidth > 0);
    await check('.anomalous-combo-grid');
    const file = await page.evaluate(async () => (await (await fetch('/anomalous/notebooks?summary=1')).json()).notebooks
        ?.find(note => note.card?.combo_kind === 'pose')?.filename);
    assert.ok(file);
    for (const name of [file, plain.filename]) await page.evaluate(name => fetch('/anomalous/delete_notebook', {method:'POST',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({filename:name})}), name);
    await page.locator('#anomalous-close').click();
    await library(page, shell);
    // A remembered model that is gone: the button asks for a new pick.
    await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem('anomalous_pose_controls_v1'));
        localStorage.setItem('anomalous_pose_controls_v1', JSON.stringify({...saved, SDXL:'gone', last:'gone'}));
        window.dispatchEvent(new Event('focus'));
    });
    await go.filter({hasText:'重新选控制模型'}).waitFor();
    await go.click();
    await menu.waitFor();
    assert.match(await menu.locator('.anomalous-pose-module-slot').textContent(),/上次的模型不见了/);
    await pickModel(page,'xl');
    await page.locator('#anomalous-close').click();
    for (const [family,name,count] of [['v15','v15',3],['anima','anima',2],['','anima',2]]) {
        await base(family);
        const before = await graph();
        spot = await beside();
        await library(page, shell);
        assert.ok((await chip.textContent()).includes(name));
        await go.filter({hasText:'放一组控制节点'}).waitFor();
        await go.click();
        await complete(before,spot,name,count);
    }
    // The image only is a choice too, remembered for SDXL: one LoadImage right of the workflow, no control nodes.
    await base('xl');
    const before = await graph();
    spot = await beside();
    await library(page, shell);
    await choose(page,'');
    assert.match(await chip.textContent(),/只放骨架图/);
    // The image only: the model box folds away; wiring up again takes this base's last model back, then off again.
    await chip.click();
    await menu.waitFor();
    assert.equal(await menu.locator('.anomalous-pose-module-slot').count(),0);
    await menu.locator('[data-choice="auto"]').click();
    await menu.locator('.anomalous-pose-module-slot').waitFor();
    assert.match(await menu.locator('.anomalous-pose-module-first').textContent(),/xl/);
    await menu.locator('[data-choice="image"]').click();
    await menu.waitFor({state:'detached'});
    assert.match(await chip.textContent(),/只放骨架图/);
    await go.filter({hasText:'放进画布'}).waitFor();
    await go.click();
    await page.locator('.is-pose-picker').waitFor({state:'detached'});
    await settled(page);
    const added = (await graph()).slice(before.length);
    assert.deepEqual(added.map(n => [n.type, n.pos]),[['LoadImage', spot]]);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(count => window.app.graph._nodes.length === count, before.length);
    await settled(page);
    await library(page, shell);
    assert.match(await chip.textContent(),/只放骨架图/);
    await page.locator('#anomalous-close').click();
    // Leave nothing chosen, as a new user has it.
    await page.evaluate(() => localStorage.removeItem('anomalous_pose_controls_v1'));
}

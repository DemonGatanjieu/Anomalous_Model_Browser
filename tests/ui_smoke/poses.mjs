/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI with a private graph and input directory. */
import assert from 'node:assert/strict';

/** Browse, preview (still), edit (drafts, undo, hide, save), size, auto-wire checks, place, drop, replace and the dock. */
export async function exercisePoses(page, { shell, check }) {
    const loc = s => page.locator(s);
    const still = loc('#anomalous-pose-panel .anomalous-pose-preview .anomalous-pose-stage');
    const stage = loc('#anomalous-pose-panel .anomalous-pose-editor .anomalous-pose-stage');
    const preview = loc('#anomalous-pose-panel .anomalous-pose-preview');
    const ghost = loc('.anomalous-pose-follow');
    const button = name => loc('.is-pose-picker').getByRole('button', {name, exact:true});
    const card = id => loc(`.anomalous-pose-pick[data-id="${id}"]`);
    const open = async () => {
        await shell();
        await loc('#anomalous-poses-btn').click();
        await loc('.anomalous-pose-pick').first().waitFor();
    };
    const edit = async id => {
        await card(id).click();
        await preview.waitFor();
        await button('编辑姿势').click();
        await stage.locator('svg').waitFor();
    };
    await loc('#anomalous-more-btn').click();
    await loc('[data-rail-more="pin:poses"]').click();
    await page.keyboard.press('Escape');
    await open();
    await check('.is-pose-picker');
    // Browse is only the grid: nothing to bend, nothing selected.
    assert.equal(await preview.count(), 0);
    assert.equal(await loc('.anomalous-pose-pick[aria-pressed="true"]').count(), 0);
    await card('relaxed').click();
    await still.locator('svg').waitFor();
    await check('#anomalous-pose-panel');
    // The preview cannot be bent by a stray drag.
    const stillJoint = still.locator('[data-joint="7"]');
    const at = await stillJoint.getAttribute('cx');
    const spot = await stillJoint.boundingBox();
    await page.mouse.move(spot.x + 2, spot.y + 2);
    await page.mouse.down();
    await page.mouse.move(spot.x + 40, spot.y - 30, {steps:4});
    await page.mouse.up();
    assert.equal(await stillJoint.getAttribute('cx'), at);
    assert.equal(await loc('.anomalous-pose-badge.is-draft:visible').count(), 0);
    await card('relaxed').focus();
    await page.keyboard.press('Escape');
    await preview.waitFor({state:'detached'});
    assert.equal(await loc('#anomalous-container').isVisible(), true);
    const search = loc('.anomalous-pose-search');
    await search.fill('Wave');
    assert.equal(await loc('.anomalous-pose-pick').count(), 1);
    await search.press('Enter');
    await still.waitFor();
    assert.match(await preview.locator('.anomalous-pose-preview-title').textContent(), /挥手/);
    await search.fill('挥手');
    assert.equal(await loc('.anomalous-pose-pick').getAttribute('data-id'), 'wave');
    await search.fill('no-match-123');
    await loc('.anomalous-pose-empty').waitFor();
    await search.press('Escape');
    assert.equal(await search.inputValue(), '');
    await button('控制模型').click();
    await loc('.anomalous-pose-models').waitFor();
    await page.keyboard.press('Escape');
    await loc('.anomalous-pose-models').waitFor({state:'detached'});
    await page.setViewportSize({width:1366,height:790});
    await edit('relaxed');
    await check('#anomalous-pose-panel');
    assert.ok((await stage.boundingBox()).height > 285);
    const joint = stage.locator('[data-joint="7"]');
    const before = await joint.getAttribute('cx');
    const box = await joint.boundingBox();
    await page.mouse.move(box.x+box.width/2, box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+27,box.y-25,{steps:6});
    await page.mouse.up();
    const moved = await joint.getAttribute('cx');
    assert.notEqual(moved, before);
    await page.keyboard.press('ArrowLeft');
    const nudged = await joint.getAttribute('cx');
    assert.notEqual(nudged,moved);
    await page.keyboard.press('Control+z');
    assert.equal(await joint.getAttribute('cx'),moved);
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await joint.getAttribute('cx'),nudged);
    // Back keeps the draft: the card shows it, the preview says so.
    await button('返回').click();
    await still.waitFor();
    await card('relaxed').locator('.anomalous-pose-draft svg').waitFor();
    await preview.locator('.anomalous-pose-badge.is-draft').waitFor();
    await edit('companions');
    await button('隐藏关节').click();
    await loc('.anomalous-pose-editor-hide select').selectOption('1');
    await button('手腕').click();
    assert.equal(await joint.first().getAttribute('opacity'),'1');
    assert.ok(Number(await joint.last().getAttribute('opacity')) < .5);
    await button('全部恢复').click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await still.waitFor();
    await search.fill('wave');
    await search.press('Escape');
    await edit('relaxed');
    assert.equal(await joint.getAttribute('cx'),nudged);
    await button('撤销').click();
    await button('撤销').click();
    assert.equal(await loc('.anomalous-pose-draft').count(),0);
    await button('重做').click();
    assert.equal(await joint.getAttribute('cx'),moved);
    await button('撤销').click();
    assert.equal(await joint.getAttribute('cx'),before);
    await button('隐藏关节').click();
    await button('手腕').click();
    assert.ok(Number(await joint.getAttribute('opacity')) < .5);
    await button('镜像').click();
    await button('存为我的姿势').click();
    await loc('.anomalous-pose-save-name').press('Escape');
    await loc('.anomalous-pose-save-name').waitFor({state:'detached'});
    assert.equal(await stage.isVisible(), true);
    await button('存为我的姿势').click();
    await loc('.anomalous-pose-save-name').fill('Smoke pose');
    await loc('.anomalous-pose-save button[type=submit]').click();
    await button('另存为新姿势').waitFor();
    assert.ok(Number(await joint.getAttribute('opacity')) < .5);
    await joint.click();
    await button('保存').click();
    await loc('.anomalous-pose-editor .anomalous-pose-note.is-ok').waitFor();
    assert.equal(await loc('.anomalous-pose-pick[data-id^="user:"]').count(),1);
    await page.evaluate(() => {
        const {graph, canvas} = window.app;
        graph.clear();
        canvas.ds.scale = 1;
        canvas.ds.offset[0] = canvas.ds.offset[1] = 0;
        window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    const nodes = () => page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage')
        .map(n => ({ id:n.id, file:n.widgets.find(w => w.name === 'image').value, pos:[...n.pos] })));
    const closed = () => loc('.is-pose-picker').waitFor({state:'detached'});
    const reason = loc('.anomalous-pose-editor .anomalous-pose-wire-reason');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('graphChanged')));
    await reason.filter({hasText:'需要采样器'}).waitFor();
    assert.equal(await button('自动接线').isDisabled(),true);
    assert.equal(await page.evaluate(() => window.app.graph._nodes.length),0);
    // Without a canvas size the output follows the pose's own framing; a 16:9 pick reframes the stage.
    const sizeChip = loc('.anomalous-pose-editor .anomalous-pose-size-chip');
    const viewBox = async () => (await stage.locator('svg').getAttribute('viewBox')).split(' ').slice(2).map(Number);
    await sizeChip.click();
    await loc('.anomalous-pose-size-panel').waitFor();
    const checked = loc('.anomalous-pose-size-mode[aria-checked="true"]');
    assert.match(await checked.textContent(), /^原始构图/);
    const own = (await checked.locator('small').textContent()).split(' × ').map(Number);
    assert.deepEqual(await viewBox(), own);
    await loc('.anomalous-pose-size-ratio').filter({hasText:'16:9'}).click();
    await page.keyboard.press('Escape');
    await loc('.anomalous-pose-size-panel').waitFor({state:'detached'});
    assert.equal(await stage.isVisible(), true);
    const [wide, high] = await viewBox();
    assert.ok(Math.abs(wide / high - 16 / 9) < 0.01 && wide % 8 === 0, 'A ratio pick reframes the stage');
    assert.match(await sizeChip.textContent(), new RegExp('自定义' + wide + ' × ' + high));
    await sizeChip.click();
    await loc('.anomalous-pose-size-mode').filter({hasText:'原始构图'}).click();
    await page.keyboard.press('Escape');
    assert.deepEqual(await viewBox(), own);
    await page.evaluate(() => {
        for (let i=0; i<2; i++) window.app.graph.add(window.LiteGraph.createNode('KSampler'));
    });
    const graphState = () => page.evaluate(() => JSON.stringify(window.app.graph._nodes.map(n => [
        n.id, n.type, n.inputs.map(i => i.link), n.widgets.map(w => w.value),
    ])));
    const two = await graphState();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('graphChanged')));
    await reason.filter({hasText:'多个采样器'}).waitFor();
    assert.equal(await button('自动接线').isDisabled(),true);
    assert.equal(await graphState(),two);
    await page.evaluate(() => {
        window.app.graph.clear();
        window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    const renders = [];
    const watchRender = req => { if (req.url().includes('/poses/render')) renders.push(req.url()); };
    page.on('request', watchRender);
    await page.evaluate(() => {
        const refresh = window.app.refreshComboInNodes;
        window.restorePoseRefresh = () => { window.app.refreshComboInNodes = refresh; };
        window.poseRefreshes = 0;
        window.app.refreshComboInNodes = function (...args) {
            window.poseRefreshes++;
            return refresh.apply(this, args);
        };
    });
    await button('放入骨架图片').click();
    await ghost.waitFor();
    const follow = async (x,y) => {
        await page.mouse.move(x,y);
        await page.waitForFunction(({x,y}) => {
            const box = document.querySelector('.anomalous-pose-follow')?.getBoundingClientRect();
            return box?.x === x + 12 && box.y === y + 12;
        },{x,y});
    };
    await follow(780,250);
    const start = await ghost.boundingBox();
    await follow(880,320);
    assert.equal((await ghost.boundingBox()).x - start.x, 100);
    assert.deepEqual(await nodes(),[]);
    await page.keyboard.press('Escape');
    await ghost.waitFor({state:'detached'});
    assert.equal(renders.length,0);
    assert.equal(await button('保存').isVisible(),true);
    await button('放入骨架图片').click();
    await ghost.waitFor();
    const canvasSpot = async (x,y) => page.evaluate(([clientX,clientY]) =>
        [...window.app.canvas.convertEventToCanvasOffset({clientX,clientY})], [x,y]);
    const expected = await canvasSpot(735,235);
    await page.mouse.click(735,235);
    await closed();
    assert.equal(renders.length,1);
    page.off('request', watchRender);
    assert.equal((await nodes()).length,1);
    assert.deepEqual((await nodes())[0].pos,expected);
    const listed = () => page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage').every(n => {
        const widget = n.widgets.find(w => w.name === 'image');
        const values = widget.options.values;
        return (typeof values === 'function' ? widget.options.values() : values).includes(widget.value);
    }));
    assert.equal(await listed(),true);
    assert.equal(await page.evaluate(() => window.poseRefreshes),0);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !window.app.graph._nodes.some(n => n.type === 'LoadImage'));
    async function drop(source, x, y, docked = false) {
        await source.scrollIntoViewIfNeeded();
        const r = await source.boundingBox();
        await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
        await page.mouse.down();
        await page.mouse.move(r.x+10,r.y+10,{steps:5});
        await loc('.anomalous-material-drag-hint').waitFor();
        if (docked) assert.equal(await loc('#anomalous-modal.anomalous-material-dragging').count(),0);
        else await loc('#anomalous-modal.anomalous-material-dragging').waitFor({state:'attached'});
        await page.mouse.move(x,y,{steps:15});
        await page.mouse.move(x+1,y+1);
        await page.mouse.up();
        if (!docked) await closed();
    }
    await open();
    await drop(card('wave'),520,340);
    const [original] = await nodes();
    assert.match(original.file,/^amb_pose_.*\.png$/);
    const link = () => page.evaluate(() => window.app.graph._nodes.find(n => n.type === 'PreviewImage').inputs[0].link);
    await page.evaluate(id => {
        const previewNode = window.LiteGraph.createNode('PreviewImage');
        previewNode.pos = [900, 340];
        window.app.graph.add(previewNode);
        window.app.graph.getNodeById(id).connect(0,previewNode,0);
        window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    },original.id);
    const wire = await link();
    assert.ok(wire != null);
    await open();
    await edit('wave');
    await button('镜像').click();
    await drop(button('放入骨架图片'),570,363);
    const replaced = await nodes();
    assert.equal(await link(),wire);
    assert.equal(replaced.length,1);
    assert.equal(replaced[0].id,original.id);
    assert.notEqual(replaced[0].file,original.file);
    assert.equal(await listed(),true);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
        n.widgets.find(w => w.name === 'image').value === file),original.file);
    assert.equal(await link(), wire);

    // The dock uses its own width. It stays open, and the canvas owns undo after a placement.
    await open();
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor();
    assert.equal(await preview.count(), 0);
    await card('chair').click();
    await still.waitFor();
    await check('#anomalous-pose-panel');
    assert.ok((await loc('.anomalous-pose-grid').boundingBox()).height > 110, 'The grid stays usable above the preview');
    await button('编辑姿势').click();
    await stage.waitFor();
    await check('#anomalous-pose-panel');
    await button('镜像').click();
    await button('放入骨架图片').click();
    await ghost.waitFor();
    const dockSpot = await canvasSpot(1030,160);
    await page.mouse.click(1030,160);
    await ghost.waitFor({state:'detached'});
    const docked = await nodes();
    assert.equal(docked.length,2);
    assert.deepEqual(docked.at(-1).pos,dockSpot);
    assert.equal(await stage.isVisible(),true);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage').length === 1);
    assert.equal(await link(),wire);
    await button('返回').click();
    await still.waitFor();
    await card('chair').focus();
    await page.keyboard.press('Escape');
    await preview.waitFor({state:'detached'});
    await drop(card('chair'),995,145,true);
    await page.waitForFunction(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage').length === 2);
    assert.equal((await nodes()).at(-1).file, docked.at(-1).file);
    assert.equal(await loc('.anomalous-pose-grid').isVisible(),true);
    assert.equal(await listed(),true);
    assert.equal(await page.evaluate(() => window.poseRefreshes),0);
    await page.evaluate(() => window.restorePoseRefresh());
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-home-btn').click();

    // Reopen a legacy raster in English and the dark palette, under the same disposable host.
    const imported = await page.request.post(new URL('/anomalous/poses/save', page.url()).href, {
        data:{name:'legacy', image:original.file, title:{zh:'旧图片',en:'Old picture'}},
    });
    assert.equal(imported.ok(),true);
    await shell();
    await page.evaluate(() => {
        window.anomalous_browser_lang = 'en';
        localStorage.setItem('anomalous_theme','dark');
        document.documentElement.classList.remove('amb-theme-light');
    });
    await loc('#anomalous-poses-btn').click();
    await card('user:legacy').click();
    await still.locator('img').evaluate(img => img.decode());
    assert.equal(await still.locator('circle').count(),0);
    await button('Adjust picture').click();
    await stage.locator('img').waitFor();
    assert.equal(await button('Hide joints').isVisible(),false);
    await check('.is-pose-picker');
    await button('Back').click();
    for (const height of [760,600]) {
        await page.setViewportSize({width:1536,height});
        await check('#anomalous-pose-panel');
        const extraScroll = await loc('#anomalous-pose-panel').evaluate(el => el.scrollHeight - el.clientHeight);
        assert.ok(extraScroll <= 1, 'The shell should not also scroll around the pose grid');
    }
    await page.setViewportSize({width:1366,height:790});
    await loc('#anomalous-home-btn').click();
    await loc('#anomalous-close').click();
    await page.evaluate(() => {
        window.anomalous_browser_lang = 'zh';
        localStorage.setItem('anomalous_theme','light');
        document.documentElement.classList.add('amb-theme-light');
    });
}

/** Import a frame from the file manager, cancel a PNG and reopen the downloaded editable copy. */
export async function exerciseExchange(page, {shell, check}, origin) {
    await shell();
    await page.locator('#anomalous-poses-btn').click();
    const picker = page.locator('#anomalous-pose-panel');
    const file = picker.locator('input[type=file]');
    const preview = page.locator('.is-pose-import');
    const title = picker.locator('.anomalous-pose-preview-title');
    const list = async () => (await (await page.request.get(origin+'/anomalous/poses')).json()).items;
    const start = (await list()).length;
    const png = await page.request.get(origin+'/anomalous/poses/preview?id=wave&w=176&h=256');
    const uploaded = [];
    const count = request => { if (/upload\/image|poses\/save/.test(request.url())) uploaded.push(request.url()); };
    page.on('request',count);
    await file.setInputFiles({name:'source.png',mimeType:'image/png',buffer:await png.body()});
    await preview.locator('canvas').waitFor();
    await page.keyboard.press('Escape');
    await preview.waitFor({state:'detached'});
    assert.equal(uploaded.length,0);
    assert.equal((await list()).length,start);
    const payload = {canvas_width:768,canvas_height:432,
        people:[{pose_keypoints_2d:Array.from({length:25},(_,i) => [100+14*i,60+12*i,1]).flat()}]};
    const paste = text => picker.locator('.anomalous-pose-search').evaluate((input,text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        return input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    }, text);
    assert.equal(await paste('wave'),true);
    assert.equal(await paste('{"nodes":[]}'),true);
    assert.equal(await paste(JSON.stringify(payload)),false);
    await preview.locator('svg').waitFor();
    await page.keyboard.press('Escape');
    await preview.waitFor({state:'detached'});
    assert.equal(uploaded.length,0);
    await picker.locator('.anomalous-pose-grid').evaluate((grid, payload) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([JSON.stringify([payload])],'outside.json',{type:'application/json'}));
        for (const type of ['dragenter','dragover','drop']) grid.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}));
    },payload);
    await preview.locator('svg').waitFor();
    await check('.is-pose-import');
    assert.equal(await preview.locator('circle').count(),18);
    assert.equal(uploaded.length,0);
    await preview.locator('button[type=submit]').click();
    await title.filter({hasText:'outside'}).waitFor();
    assert.equal(uploaded.length,1);
    assert.equal((await list()).length,start+1);
    // Export sits in the preview's ⋯ menu, a floating menu that leaves the layout alone.
    const panel = await picker.locator('.anomalous-pose-preview').boundingBox();
    await picker.getByRole('button',{name:'更多操作'}).click();
    await page.getByRole('menuitem',{name:'导出可编辑 JSON'}).waitFor();
    assert.deepEqual(await picker.locator('.anomalous-pose-preview').boundingBox(), panel);
    const pending = page.waitForEvent('download');
    await page.getByRole('menuitem',{name:'导出可编辑 JSON'}).click();
    const download = await pending;
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const copy = JSON.parse(body.toString());
    assert.equal(copy.ratio,768/432);
    assert.equal(copy.people[0].length,18);
    assert.equal(copy.revision,undefined);
    await file.setInputFiles({name:'copy.json',mimeType:'application/json',buffer:body});
    await preview.locator('.anomalous-pose-save-name').fill('Returned copy');
    await preview.locator('button[type=submit]').click();
    await title.filter({hasText:'Returned copy'}).waitFor();
    assert.equal((await list()).length,start+2);
    await file.setInputFiles({name:'source.png',mimeType:'image/png',buffer:await png.body()});
    await preview.locator('canvas').waitFor();
    const savedPng = page.waitForRequest(request => request.url().endsWith('/poses/save'));
    await preview.locator('button[type=submit]').click();
    assert.equal((await savedPng).postDataJSON().type,'temp');
    await title.filter({hasText:'source'}).waitFor();
    assert.equal((await list()).length,start+3);
    assert.equal(await picker.locator('.anomalous-pose-preview .anomalous-pose-stage img').count(),1);
    page.off('request',count);
    await page.locator('#anomalous-home-btn').click();
    await page.locator('#anomalous-close').click();
}

/** Exercise the actual local bridge. Saving must not open or switch workflow tabs. */
export async function exercisePoseMcp(page, origin) {
    const call = async (name, args) => {
        const response = await page.request.post(origin + '/anomalous/mcp', {
            data:{jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}},
            timeout:22000,
        });
        const {result, error} = await response.json();
        assert.ok(result && !result.isError, JSON.stringify(error || result?.content));
        return result.structuredContent;
    };
    const graph = () => page.evaluate(() => JSON.stringify(window.app.graph.serialize()));
    const count = async () => (await (await page.request.get(origin+'/anomalous/poses')).json()).items.length;
    const canvasPolicy = async policy => {
        const response = await page.request.post(origin + '/anomalous/ai_gates', { data:{gate:'canvas', policy} });
        assert.equal((await response.json()).policies.canvas, policy);
    };
    await canvasPolicy('never');
    const guide = await call('get_toolbox', {skill:'poses'});
    assert.ok(guide.poses.includes('companions'));
    const imported = await call('get_toolbox', {skill:'poses:Returned copy'});
    assert.equal(imported.poses.length,1);
    const [external] = imported.poses;
    assert.equal(imported.personal[external], 'Returned copy');
    assert.deepEqual(imported.images_only,[]);
    const before = await graph(), start = await count();
    const propose = () => call('add_nodes', {pose_id:'companions',
        pose_options:{person:2, adjust:{head:'tilt_left'}, to:'save', title:'Smoke pair'}});
    for (const agree of [false,true]) {
        const pending = propose();
        const dialog = page.locator('.anomalous-ai-connect-dialog').filter({has:page.locator('.anomalous-pose-confirm')});
        await Promise.race([dialog.waitFor(), pending.then(() => {throw Error('Missing confirmation');})]);
        await dialog.locator('img').evaluate(image => image.decode());
        await dialog.getByRole('button', {name:agree?'另存为新姿势':'取消', exact:true}).click();
        const answer = await pending;
        assert.equal(answer.saved,agree);
        assert.equal(await graph(),before);
        assert.equal(await count(),start+Number(agree));
    }
    await canvasPolicy('auto');
    const image = await call('add_nodes', {pose_id:'wave', pose_options:{to:'image',adjust:{left_hand:'higher'}}});
    assert.ok(image.node_id != null, JSON.stringify(image));
    const changed = await call('add_nodes', {pose_id:'chair', pose_options:{to:'image',node_id:image.node_id}});
    assert.equal(changed.updated,true);
    assert.equal(changed.node_id,image.node_id);
    const adjusted = await call('add_nodes', {pose_id:external, pose_options:{
        to:'image', node_id:image.node_id, adjust:{left_hand:'higher'},
    }});
    assert.equal(adjusted.updated,true);
    assert.equal(adjusted.node_id,image.node_id);
}

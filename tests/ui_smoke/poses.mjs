/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI with a private graph and input directory. */
import assert from 'node:assert/strict';

export async function exercisePoses(page, { shell, check }) {
    const loc = s => page.locator(s);
    const stage = loc('.anomalous-pose-stage');
    const button = name => loc('.is-pose-picker').getByRole('button', {name, exact:true});
    const open = async () => {
        await shell();
        await loc('#anomalous-poses-btn').click();
        await stage.locator('svg').waitFor();
    };
    await loc('#anomalous-more-btn').click();
    await loc('[data-rail-more="pin:poses"]').click();
    await page.keyboard.press('Escape');
    await open();
    await check('.is-pose-picker');
    await page.setViewportSize({width:1366,height:790});
    const joint = stage.locator('[data-joint="7"]');
    const before = await joint.getAttribute('cx');
    const box = await joint.boundingBox();
    await page.mouse.move(box.x+box.width/2, box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+27,box.y-25,{steps:6});
    await page.mouse.up();
    assert.notEqual(await joint.getAttribute('cx'), before);
    await button('撤销').click();
    assert.equal(await joint.getAttribute('cx'),before);
    await button('隐藏').click();
    await button('手腕').click();
    assert.ok(Number(await joint.getAttribute('opacity')) < .5);
    await button('镜像').click();
    await button('存为我的姿势').click();
    await loc('.anomalous-pose-save-name').fill('Smoke pose');
    await loc('.anomalous-pose-save button[type=submit]').click();
    await button('另存为新姿势').waitFor();
    assert.ok(Number(await joint.getAttribute('opacity')) < .5);
    await joint.click();
    await button('保存').click();
    await loc('.anomalous-pose-note.is-ok').waitFor();
    assert.equal(await loc('.anomalous-pose-card.is-custom').count(),1);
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
    await button('放入画布').click();
    await closed();
    assert.equal((await nodes()).length,1);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !window.app.graph._nodes.some(n => n.type === 'LoadImage'));
    async function drop(source, x, y) {
        await source.scrollIntoViewIfNeeded();
        const r = await source.boundingBox();
        await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
        await page.mouse.down();
        await page.mouse.move(r.x+10,r.y+10,{steps:5});
        await loc('.anomalous-ai-connect-overlay.anomalous-material-dragging').waitFor({state:'attached'});
        await page.mouse.move(x,y,{steps:15});
        await page.mouse.move(x+1,y+1);
        await page.mouse.up();
        await closed();
    }
    await open();
    await drop(loc('[data-id="wave"].anomalous-pose-pick'),520,340);
    const [original] = await nodes();
    assert.match(original.file,/^amb_pose_.*\.png$/);
    const link = () => page.evaluate(() => window.app.graph._nodes.find(n => n.type === 'PreviewImage').inputs[0].link);
    await page.evaluate(id => {
        const preview = window.LiteGraph.createNode('PreviewImage');
        preview.pos = [900, 340];
        window.app.graph.add(preview);
        window.app.graph.getNodeById(id).connect(0,preview,0);
        window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    },original.id);
    const wire = await link();
    assert.ok(wire != null);
    await open();
    await button('镜像').click();
    await drop(button('放入画布'),570,363);
    const replaced = await nodes();
    assert.equal(await link(),wire);
    assert.equal(replaced.length,1);
    assert.equal(replaced[0].id,original.id);
    assert.notEqual(replaced[0].file,original.file);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
        n.widgets.find(w => w.name === 'image').value === file),original.file);
    assert.equal(await link(), wire);

    // Reopen a legacy raster in English and the dark palette, under the same disposable host.
    const imported = await page.request.post(new URL('/anomalous/poses/save', page.url()).href, {
        data:{name:'legacy', image:original.file, title:{zh:'旧图片',en:'Old picture'}},
    });
    assert.equal(imported.ok(),true);
    await shell();
    await page.evaluate(() => {
        window.anomalous_browser_lang = 'en';
        document.documentElement.classList.remove('amb-theme-light');
    });
    await loc('#anomalous-poses-btn').click();
    await button('Place on canvas').waitFor();
    await loc('.anomalous-pose-pick[data-id="user:legacy"]').click();
    await stage.locator('img').evaluate(img => img.decode());
    assert.equal(await stage.locator('circle').count(),0);
    assert.equal(await button('Hide').isVisible(),false);
    await check('.is-pose-picker');
    await loc('.is-pose-picker .anomalous-ai-connect-close').click();
    await loc('#anomalous-close').click();
    await page.evaluate(() => {
        window.anomalous_browser_lang = 'zh';
        document.documentElement.classList.add('amb-theme-light');
    });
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
}

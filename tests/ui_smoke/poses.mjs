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
    await open();
    await button('镜像').click();
    await drop(button('放入画布'),570,363);
    const replaced = await nodes();
    assert.equal(replaced.length,1);
    assert.equal(replaced[0].id,original.id);
    assert.notEqual(replaced[0].file,original.file);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
        n.widgets.find(w => w.name === 'image').value === file),original.file);
}

/** The control library's depth tab and reading a pose or a depth map out of a picture, through ComfyUI's real queue with
 * stand-in reader nodes: no model, no download. Runs only inside tools/ui_smoke.mjs's disposable ComfyUI. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

/** Two reader nodes in the fixture copy of the plugin, with the shape ComfyUI's own packs give them. */
export async function controlFixtures(plugin) {
    await fs.appendFile(path.join(plugin, '__init__.py'), `
import json as _json
class PoseReaderFixture:
    @classmethod
    def INPUT_TYPES(cls):
        switch = (["enable", "disable"],)
        return {"required":{"image":("IMAGE",)}, "optional":{"detect_hand":switch, "detect_body":switch, "detect_face":switch,
                "resolution":("INT",{"default":512}), "bbox_detector":(["yolox_l.torchscript.pt"],),
                "pose_estimator":(["dw-ll_ucoco_384_bs5.torchscript.pt"],), "scale_stick_for_xinsr_cn":(["disable","enable"],)}}
    RETURN_TYPES = ("IMAGE","POSE_KEYPOINT")
    FUNCTION = "read"
    def read(self, image, **kwargs):
        h, w = image.shape[1:3]
        body = [[.5,.15],[.5,.3],[.4,.3],[.35,.42],[.33,.55],[.6,.3],[.65,.42],[.67,.55],[.45,.55],[.44,.75],[.44,.95],[.55,.55],[.56,.75],[.56,1.004],[.48,.13],[.52,.13],[.46,.14],[.54,.14]]
        points = [n for x, y in body for n in (x * w, y * h, 1.0)]
        frame = {"people":[{"pose_keypoints_2d":points}], "canvas_width":w, "canvas_height":h}
        return {"ui":{"openpose_json":[_json.dumps([frame])]}, "result":(image * 0, [frame])}
class DepthReaderFixture:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required":{"image":("IMAGE",)}, "optional":{"ckpt_name":(["depth_anything_v2_vitl.pth"],), "resolution":("INT",{"default":512})}}
    RETURN_TYPES = ("IMAGE",)
    FUNCTION = "read"
    def read(self, image, **kwargs):
        import torch
        h, w = image.shape[1:3]
        return (torch.linspace(0, 1, h).view(1, h, 1, 1).expand(1, h, w, 3).clone(),)
NODE_CLASS_MAPPINGS["DWPreprocessor"] = PoseReaderFixture
NODE_CLASS_MAPPINGS["DepthAnythingV2Preprocessor"] = DepthReaderFixture
`);
}

const photoOf = page => photo(page, 300, 300);

/** A colourful picture, plainly no skeleton and no depth map. */
async function photo(page, width = 320, height = 448, type = 'image/png') {
    const url = await page.evaluate(([width, height, type]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width, height });
        const paint = canvas.getContext('2d');
        const sky = paint.createLinearGradient(0, 0, width, height);
        sky.addColorStop(0, '#3aa0ff');
        sky.addColorStop(1, '#ffb03a');
        paint.fillStyle = sky;
        paint.fillRect(0, 0, width, height);
        paint.fillStyle = '#c03040';
        paint.fillRect(width * .35, height * .2, width * .3, height * .7);
        return canvas.toDataURL(type);
    }, [width, height, type]);
    return Buffer.from(url.split(',')[1], 'base64');
}

/** The editor over an extracted pose: the picture under it, and its people as whole figures. */
async function editorTools(page, check, item, origin) {
    const panel = page.locator('#anomalous-pose-panel');
    const stage = panel.locator('.anomalous-pose-editor .anomalous-pose-stage');
    const tool = name => panel.locator('.anomalous-pose-editor').getByRole('button', { name, exact: true });
    const joints = () => stage.locator('svg circle[data-joint]').count();
    const trace = stage.locator('.anomalous-pose-trace');
    // The picture it was read from lies under the figure, exactly on its frame, and can be dimmed or put away.
    await trace.evaluate(image => image.decode());
    const [photo, whole] = [await trace.boundingBox(), await stage.boundingBox()];
    const ratio = await trace.evaluate(image => image.naturalWidth / image.naturalHeight);
    assert.ok(Math.abs(photo.width / photo.height - ratio) < .02 && photo.height <= whole.height + 1);
    await tool('垫图').click();
    await panel.locator('.is-trace input[type=range]').fill('0.8');
    assert.equal(await trace.evaluate(image => image.style.opacity), '0.8');
    await check('#anomalous-pose-panel');
    await tool('显示原图').click();
    await trace.waitFor({ state: 'detached' });
    await tool('显示原图').click();
    await trace.waitFor();
    // A picture of the user's own stays still over the whole output.
    await panel.locator('.anomalous-pose-trace-file').setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: await photoOf(page) });
    await page.waitForFunction(() => document.querySelector('.anomalous-pose-trace')?.src.startsWith('blob:'));

    await tool('人物').click();
    assert.equal(await tool('删除人物').isDisabled(), true);
    await tool('添加人物').click();
    assert.equal(await joints(), 36);
    assert.equal(await panel.locator('.is-people .anomalous-pose-people button').count(), 2);
    assert.equal(await tool('人物 2').getAttribute('aria-pressed'), 'true');
    await check('#anomalous-pose-panel');
    // Drag the new person by its middle, then by a corner; the first one stays as it is.
    const figure = n => stage.locator('svg circle[data-person="' + n + '"]').evaluateAll(dots => dots.map(dot => [+dot.getAttribute('cx'), +dot.getAttribute('cy')]));
    const spot = async n => {
        const box = await stage.locator('.anomalous-pose-group-box polygon').boundingBox();
        return [box.x + box.width * n[0], box.y + box.height * n[1]];
    };
    const drag = async (from, dx, dy) => {
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move(from[0] + dx, from[1] + dy, { steps: 4 });
        await page.mouse.up();
    };
    const span = dots => Math.max(...dots.map(dot => dot[1])) - Math.min(...dots.map(dot => dot[1]));
    const one = JSON.stringify(await figure(0)), start = await figure(1);
    await drag(await spot([1, 0]), -20, 80);
    const smaller = await figure(1);
    assert.ok(span(smaller) < span(start) * .95);
    await drag(await spot([.5, .5]), 12, -30);
    const moved = await figure(1);
    assert.ok(Math.abs(span(moved) - span(smaller)) < 1 && moved[1][1] < smaller[1][1] - 5);
    assert.equal(JSON.stringify(await figure(0)), one);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await figure(1), start);
    // Nothing of the picture or the box goes into the map or the card's draft; saving keeps both people and no picture.
    await panel.getByRole('button', { name: '放大视图', exact: true }).click();
    assert.equal(await panel.locator('.anomalous-pose-map :is(.anomalous-pose-trace, .anomalous-pose-group-box)').count(), 0);
    await panel.getByRole('button', { name: '适合', exact: true }).click();
    const saved = page.waitForRequest(request => request.url().endsWith('/poses/save'));
    await tool('保存').click();
    assert.ok(!/blob:|\/view\?|data:image/.test((await saved).postData()));
    await panel.locator('.anomalous-pose-editor-heading .is-kept').waitFor();
    assert.equal((await item()).count, 2);
    // The save left the editor as it was, on the People row.
    await tool('删除人物').click();
    assert.equal(await joints(), 18);
    await page.keyboard.press('Control+z');
    assert.equal(await joints(), 36);
}

/** The built-in way opened on a canvas of its own, saved as a workflow, chosen, used, and put back. */
async function ownWay(page, { open, tab, ways, list, readFile }, origin) {
    const names = () => page.evaluate(() => window.app.graph._nodes.map(node => node.type).sort());
    // A list read before the workflow was saved must not hide it.
    await ways.getByRole('button', { name: '选工作流', exact: true }).first().click();
    await page.waitForTimeout(300);
    if (await page.locator('.is-workflow-pick').count()) await page.keyboard.press('Escape');
    const tabs = () => page.evaluate(() => window.app.extensionManager.workflow.openWorkflows.length);
    const before = await tabs();
    const here = await page.evaluate(() => JSON.stringify(window.app.graph.serialize().nodes.map(node => [node.id, node.type])));
    await ways.getByRole('button', { name: '放到新画布上改', exact: true }).first().click();
    await ways.waitFor({ state: 'detached' });
    assert.equal(await tabs(), before + 1);
    assert.deepEqual(await names(), ['DepthAnythingV2Preprocessor', 'LoadImage', 'PreviewImage']);
    const workflow = await page.evaluate(() => window.app.graph.serialize());
    const kept = await (await page.request.post(origin + '/anomalous/save_recipe', { data: { name: '我的深度', workflow } })).json();
    assert.equal(kept.status, 'success', JSON.stringify(kept));
    // Closed for good: a tab left open would be the canvas of the routes after this one.
    await page.evaluate(async () => {
        const { workflow, command } = window.app.extensionManager;
        workflow.activeWorkflow.changeTracker.reset();
        workflow.activeWorkflow.isModified = false;
        await command.execute('Workspace.CloseWorkflow');
    });
    assert.equal(await tabs(), before);
    const stored = () => page.evaluate(() => JSON.stringify(window.app.graph.serialize().nodes.map(node => [node.id, node.type])));
    assert.equal(await stored(), here, 'back on the canvas it was opened from');
    await open();
    await tab('depth').click();
    await page.locator('.anomalous-control-ways').click();
    await ways.getByRole('button', { name: '选工作流', exact: true }).first().click();
    const picker = page.locator('.is-workflow-pick');
    await picker.getByText('我的深度').first().click();
    await picker.locator('.anomalous-ai-start-go').click();
    await ways.locator('.anomalous-extract-way-card.is-on').filter({ hasText: '我的深度' }).waitFor();
    await page.keyboard.press('Escape');
    await ways.waitFor({ state: 'detached' });
    const count = (await list('depth')).length;
    const asked = page.waitForRequest(request => request.url().endsWith('/anomalous/extract'));
    await readFile.setInputFiles({ name: 'own.png', mimeType: 'image/png', buffer: await photo(page) });
    assert.ok((await asked).postDataJSON().prompt, 'the saved workflow is what runs');
    await page.locator('.anomalous-pose-pick').filter({ hasText: 'own' }).waitFor({ timeout: 20000 });
    assert.equal((await list('depth')).length, count + 1);
    await page.locator('.anomalous-control-ways').click();
    await ways.getByRole('radio', { name: /自带方式/ }).first().click();
    await ways.locator('.anomalous-extract-way-card.is-on').filter({ hasText: '我的深度' }).waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await ways.waitFor({ state: 'detached' });
}

export async function exerciseControl(page, { shell, check }, origin) {
    const loc = s => page.locator(s);
    const list = async kind => (await (await page.request.get(origin + '/anomalous/poses?kind=' + kind)).json()).items;
    const mine = async () => (await list('pose')).filter(item => item.id.startsWith('user:')).length;
    const graph = () => page.evaluate(() => JSON.stringify(window.app.graph.serialize()));
    const tab = name => loc('.anomalous-control-tab[data-kind="' + name + '"]');
    const open = async () => { await shell(); await page.evaluate(() => window.anomalousBrowserInstance.goTo('poses')); await loc('.anomalous-control-head').waitFor(); };
    const readFile = loc('#anomalous-pose-panel input.anomalous-control-photo');
    await page.setViewportSize({ width: 1366, height: 790 });

    await open();
    assert.match(await loc('#anomalous-pose-panel').innerText(), /从照片提取姿势/);
    // Two steps the canvas could take back: no key pressed in the editor may take one.
    for (const title of ['one', 'two']) await page.evaluate(title => {
        const note = window.LiteGraph.createNode('Note');
        note.title = title;
        window.app.graph.add(note);
        window.app.extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    }, title);
    const before = await graph(), poses = await mine(), depths = (await list('depth')).length;
    // A picture chosen on the pose tab: read off the canvas, saved, and open in the editor over the picture.
    await readFile.setInputFiles({ name: 'street photo.jpg', mimeType: 'image/jpeg', buffer: await photo(page, 320, 448, 'image/jpeg') });
    const stage = loc('#anomalous-pose-panel .anomalous-pose-editor .anomalous-pose-stage');
    await stage.locator('svg circle').first().waitFor({ timeout: 20000 });
    assert.equal(await stage.locator('svg circle').count(), 18);
    assert.match(await loc('.anomalous-pose-editor-name').inputValue(), /street photo/);
    assert.equal(await mine(), poses + 1);
    assert.equal(await graph(), before, 'the canvas is as it was');
    await loc('.anomalous-extract-jobs').waitFor({ state: 'detached' });
    await check('#anomalous-pose-panel');
    await editorTools(page, check, async () => (await list('pose')).find(item => /street/.test(JSON.stringify(item.title))), origin);
    await page.evaluate(() => new Promise(done => setTimeout(done, 250)));
    assert.equal(await graph(), before, 'undo in the editor leaves the canvas alone');
    await loc('.is-pose-picker').getByRole('button', { name: '返回', exact: true }).click();

    // The depth tab: its own words, its own list, the same way in; a dropped picture is read for its depth.
    await tab('depth').click();
    await loc('.anomalous-pose-empty').filter({ hasText: '还没有深度图' }).waitFor();
    assert.equal(await loc('.anomalous-pose-chips').isVisible(), false);
    assert.match(await loc('.anomalous-pose-use').innerText(), /深度图有什么用/);
    await check('#anomalous-pose-panel');
    const bytes = [...await photo(page)];
    await loc('.anomalous-pose-grid').evaluate((grid, bytes) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([new Uint8Array(bytes)], 'room.png', { type: 'image/png' }));
        for (const type of ['dragenter', 'dragover', 'drop']) grid.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, bytes);
    const card = loc('.anomalous-pose-pick[data-id^="depth:"]');
    await card.waitFor({ timeout: 20000 });
    assert.equal((await list('depth')).length, depths + 1);
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.match(await card.innerText(), /room/);
    assert.equal(await graph(), before);
    await check('#anomalous-pose-panel');
    // A picture that already is a depth map is offered as it is, not read again.
    const made = await page.request.get(origin + '/anomalous/poses/preview?' + new URLSearchParams({ id: (await list('depth'))[0].id, w: '256', h: '320' }));
    const ready = [...await made.body()];
    await loc('.anomalous-pose-grid').evaluate((grid, bytes) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([new Uint8Array(bytes)], 'ready.png', { type: 'image/png' }));
        grid.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, ready);
    const preview = loc('.is-pose-import');
    await preview.locator('canvas').waitFor();
    await check('.is-pose-import');
    assert.match(await preview.innerText(), /改为提取深度图/);
    await preview.locator('button[type=submit]').click();
    await card.filter({ hasText: 'ready' }).waitFor();
    assert.equal((await list('depth')).length, depths + 2);
    // Moved about and saved, it is one more, open and clean from then on; saved again with nothing moved, it is no third.
    const depthPanel = loc('#anomalous-pose-panel'), named = depthPanel.locator('.anomalous-pose-editor-name');
    await depthPanel.getByRole('button', { name: '调整图片', exact: true }).click();
    await named.waitFor();
    await page.keyboard.press('Shift+ArrowDown');
    await depthPanel.locator('.anomalous-pose-editor-heading .is-draft').waitFor();
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('.anomalous-pose-editor-name')?.value === 'ready 2');
    assert.equal(await depthPanel.locator('.anomalous-pose-editor-heading .anomalous-pose-badge').isVisible(), false);
    await page.keyboard.press('Control+s');
    await depthPanel.getByRole('button', { name: '返回', exact: true }).click();
    assert.equal((await list('depth')).length, depths + 3);

    // "How it reads": both kinds, the built-in way chosen.
    await loc('.anomalous-control-ways').click();
    const ways = loc('.is-extract-ways');
    await ways.locator('.anomalous-extract-way-card.is-on').first().waitFor();
    assert.equal(await ways.locator('.anomalous-extract-way-card.is-on').count(), 2);
    assert.match(await ways.innerText(), /提取深度图[\s\S]*自带方式[\s\S]*我的工作流[\s\S]*提取姿势/);
    await check('.is-extract-ways');
    await ownWay(page, { open, tab, ways, list, readFile }, origin);

    // Docked: the tabs and both buttons stay on one row above the list.
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor();
    await check('#anomalous-pose-panel');
    const [left, right] = [await tab('pose').boundingBox(), await loc('.anomalous-control-read').boundingBox()];
    assert.ok(Math.abs(left.y + left.height / 2 - right.y - right.height / 2) < 3, 'One row: tabs and From a picture');
    assert.ok((await loc('.anomalous-pose-grid').boundingBox()).height > 110);
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor({ state: 'detached' });

    // The depth map goes on the canvas as a Load Image of its own.
    await page.evaluate(() => {
        window.app.graph.clear();
        // ComfyUI keeps a node's last result by its number across clear(); a new node with that number would show it.
        for (const id of Object.keys(window.app.nodeOutputs || {})) delete window.app.nodeOutputs[id];
        window.dispatchEvent(new CustomEvent('graphChanged'));
    });
    const go = loc('.anomalous-pose-use-go');
    await go.filter({ hasText: '放进画布' }).waitFor();
    await go.click();
    await page.waitForFunction(() => window.app.graph._nodes.some(node => /^amb_depth_/.test(node.widgets?.find(w => w.name === 'image')?.value)));

    // The right-click entries: a Load Image is read, a depth node that ran gives its result with no run.
    const kept = await page.evaluate(async () => {
        const menu = await import('/extensions/Anomalous_Model_Browser/modules/canvas_menu.js');
        const browser = () => window.anomalousBrowserInstance;
        const flat = node => menu.nodeMenuItems(node, browser).flatMap(item => item?.submenu?.options || [item]).filter(Boolean);
        const g = window.app.graph;
        const source = g._nodes.find(node => node.type === 'LoadImage');
        const reader = window.LiteGraph.createNode('DepthAnythingV2Preprocessor');
        const view = window.LiteGraph.createNode('PreviewImage');
        g.add(reader);
        g.add(view);
        source.connect(0, reader, 0);
        reader.connect(0, view, 0);
        window.anomalousMenuFixture = { flat, source, reader, view };
        return { load: flat(source).map(item => item.content), reader: flat(reader).map(item => item.content) };
    });
    assert.ok(kept.load.includes('提取为可编辑姿势') && kept.load.includes('提取深度图入库'), kept.load.join(' / '));
    assert.ok(kept.reader.includes('结果收进控制素材库') && !kept.reader.includes('提取深度图入库'), kept.reader.join(' / '));
    const pick = (from, label) => page.evaluate(([from, label]) => {
        const { flat, [from]: node } = window.anomalousMenuFixture;
        flat(node).find(item => item.content === label).callback();
    }, [from, label]);
    const toast = loc('.anomalous-mixer-toast');
    await pick('reader', '结果收进控制素材库');
    await toast.filter({ hasText: '还没跑过' }).waitFor();
    await page.evaluate(() => window.app.queuePrompt(0));
    await page.waitForFunction(() => window.app.nodeOutputs?.[window.anomalousMenuFixture.view.id]?.images?.length, null, { timeout: 20000 });
    const asked = [];
    const watch = request => { if (/\/anomalous\/extract$|\/prompt$/.test(request.url())) asked.push(request.url()); };
    page.on('request', watch);
    await pick('reader', '结果收进控制素材库');
    await toast.filter({ hasText: '深度图已存进控制素材库' }).waitFor();
    assert.deepEqual(asked, [], 'nothing ran again');
    page.off('request', watch);
    assert.equal((await list('depth')).length, depths + 5);
    assert.equal((await list('depth'))[0].title.zh, '深度', 'no fingerprint for a name');
    await pick('source', '提取为可编辑姿势');
    await toast.filter({ hasText: '姿势已存进控制素材库' }).waitFor({ timeout: 20000 });
    assert.equal(await mine(), poses + 2);
    // Its message opens the library on the new pose, in the editor.
    await toast.getByText('改姿势', { exact: true }).click();
    await stage.locator('svg circle').first().waitFor();
    assert.equal(await tab('pose').getAttribute('aria-selected'), 'true');
    await loc('.is-pose-picker').getByRole('button', { name: '返回', exact: true }).click();
    await page.evaluate(() => { delete window.anomalousMenuFixture; window.app.graph.clear(); });
    await loc('#anomalous-home-btn').click();
    // English and light, where the words are longer: the docked library, the ways and the editor's rows.
    const look = (lang, light) => page.evaluate(([lang, light]) => {
        window.anomalous_browser_lang = lang;
        localStorage.setItem('anomalous_theme', light ? 'light' : 'dark');
        document.documentElement.classList.toggle('amb-theme-light', light);
    }, [lang, light]);
    const wasLight = await page.evaluate(() => document.documentElement.classList.contains('amb-theme-light'));
    await look('en', true);
    await open();
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor();
    await tab('depth').click();
    await card.first().click();
    await check('#anomalous-pose-panel');
    await loc('.anomalous-control-ways').click();
    await ways.locator('.anomalous-extract-way-card').first().waitFor();
    await check('.is-extract-ways');
    await page.keyboard.press('Escape');
    await tab('pose').click();
    await loc('.anomalous-pose-pick[data-id="embrace"]').dblclick();
    await stage.locator('svg circle').first().waitFor();
    for (const name of ['People', 'Trace']) {
        await loc('.anomalous-pose-editor').getByRole('button', { name, exact: true }).click();
        await check('#anomalous-pose-panel');
    }
    await loc('.is-pose-picker').getByRole('button', { name: 'Back', exact: true }).first().click();
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor({ state: 'detached' });
    await look('zh', wasLight);
    await loc('#anomalous-home-btn').click();
    await loc('#anomalous-close').click();
}

/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: Tab on the canvas (tab_complete.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from './pose_wiring.mjs';

/** A sampler picked and Tab pressed: the choices show dashed with nothing changed, Tab puts one on as one undo step, the next Tab
 *  goes on from it; Esc, text boxes and the switch in Settings leave the canvas alone. */
export async function exerciseTab(page, { check }, plugin) {
    if (await page.locator('#anomalous-close').isVisible()) await page.locator('#anomalous-close').click();
    await page.setViewportSize({ width: 1536, height: 760 });
    // An AI put a pose on in a step before: its card lies over the canvas until it is closed.
    const card = page.locator('.anomalous-ai-float').getByRole('button', { name: '收起挂牌（AI 照常工作）' });
    if (await card.isVisible()) await card.click();
    await build(page, 'xl');
    const saved = await page.evaluate(() => {
        const flow = window.app.graph.serialize();
        flow.nodes.find(node => node.type === 'SaveImage').type = 'PreviewImage';
        return flow;
    });
    // A picture in ComfyUI's input folder: the node that loads it grows when it comes, and that must be no undo step of its own.
    const input = path.join(plugin, '../../input');
    await fs.mkdir(input, { recursive: true });
    await fs.writeFile(path.join(input, 'a-tab.png'), await page.screenshot({ clip: { x: 0, y: 0, width: 64, height: 96 } }));
    await page.evaluate(() => window.app.refreshComboInNodes());
    // The user's own habit: their pictures end in a preview.
    const own = path.join(plugin, '../../user/default/workflows');
    await fs.mkdir(own, { recursive: true });
    await fs.writeFile(path.join(own, 'tab.json'), JSON.stringify(saved));
    await page.evaluate(() => {
        const { graph, extensionManager } = window.app;
        graph.arrange();
        graph.remove(graph._nodes.find(node => node.type === 'SaveImage'));
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    const rows = page.locator('.anomalous-tab-row'), chosen = page.locator('.anomalous-tab-row[aria-selected="true"] strong');
    const ghosts = page.locator('.anomalous-tab-node');
    const graph = () => page.evaluate(() => JSON.stringify(window.app.graph._nodes.map(node => [node.type, [...node.pos], (node.inputs || []).map(input => input.link)])));
    const kinds = () => page.evaluate(() => window.app.graph._nodes.map(node => node.type));
    const picked = () => page.evaluate(() => Object.values(window.app.canvas.selected_nodes).map(node => node.type));
    const pick = async (type) => {
        const [x, y] = await page.evaluate((type) => {
            const { canvas, graph } = window.app, node = graph._nodes.find(item => item.type === type), area = canvas.canvas.getBoundingClientRect();
            Object.assign(canvas.ds, { scale: 0.8 });
            [canvas.ds.offset[0], canvas.ds.offset[1]] = [700 / 0.8 - node.pos[0], 250 / 0.8 - node.pos[1]];
            canvas.setDirty(true, true);
            return [area.left + 745, area.top + 240];
        }, type);
        await page.waitForTimeout(150);
        await page.mouse.click(x, y);
        await page.waitForFunction(type => Object.values(window.app.canvas.selected_nodes).some(node => node.type === type), type);
    };
    const open = async () => { await page.keyboard.press('Tab'); await chosen.waitFor(); };

    // The decode is without a save: what the user does leads, a video comes last, nothing is on the canvas yet.
    await pick('VAEDecode');
    const before = await graph();
    await open();
    assert.deepEqual([await rows.locator('strong').first().textContent(), await rows.locator('small').first().textContent()], ['预览图片', '你常这样接']);
    assert.ok(!/视频/.test(await rows.locator('strong').nth(1).textContent()));
    assert.deepEqual(await ghosts.allTextContents(), ['预览图片']);
    await check('.anomalous-tab-list');
    assert.equal(await graph(), before);
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('.anomalous-tab-node')?.textContent === '保存图片');
    await page.keyboard.press('Escape');
    await rows.first().waitFor({ state: 'detached' });
    assert.equal(await graph(), before);

    // Put on, picked, and taken back with one Ctrl+Z.
    await open();
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.app.graph._nodes.some(node => node.type === 'PreviewImage'));
    assert.deepEqual(await picked(), ['PreviewImage']);
    assert.equal(await ghosts.count(), 0);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !window.app.graph._nodes.some(node => node.type === 'PreviewImage'));

    // A ControlNet on the sampler: before it, its picture node picked; the prompts go through it.
    await pick('KSampler');
    await open();
    await page.keyboard.press('ArrowDown');
    while (!/姿势/.test(await chosen.textContent())) await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.anomalous-tab-node').length > 3);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.app.graph._nodes.some(node => node.type === 'ControlNetApplyAdvanced'));
    assert.deepEqual(await picked(), ['LoadImage']);
    await page.waitForFunction(() => window.app.graph._nodes.find(node => node.type === 'LoadImage').imgs?.length);
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => {
        const { graph } = window.app, sampler = graph._nodes.find(node => node.type === 'KSampler');
        return ['positive', 'negative'].map(name => graph.getNodeById(graph.getLink(sampler.inputs.find(input => input.name === name).link).origin_id).type);
    }), ['ControlNetApplyAdvanced', 'ControlNetApplyAdvanced']);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !window.app.graph._nodes.some(node => node.type === 'ControlNetApplyAdvanced'));

    // A lone sampler: all it lacks, put before it.
    await page.evaluate(() => {
        const { graph, extensionManager } = window.app;
        graph.clear();
        graph.add(window.LiteGraph.createNode('KSampler'));
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    await pick('KSampler');
    await open();
    assert.match(await chosen.textContent(), /^补上缺的：/);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.app.graph._nodes.filter(node => node.type === 'CLIPTextEncode').length === 2);
    assert.ok(await page.evaluate(() => window.app.graph._nodes.find(node => node.type === 'KSampler').inputs.filter(input => !input.widget).every(input => input.link != null)));

    // In a text box, and switched off, Tab is ComfyUI's.
    const count = (await kinds()).length;
    await page.evaluate(async () => {
        const { openSettingsPage } = await import('/extensions/Anomalous_Model_Browser/modules/ui_settings_page.js');
        window.anomalousBrowserInstance.show();
        openSettingsPage(window.anomalousBrowserInstance, { tab: 'look', section: 'canvas' });
    });
    const line = page.locator('#anomalous-settings-panel [data-setting=canvasTab]');
    assert.match(await line.textContent(), /按 Tab 接节点.*虚线/);
    await line.locator('input').uncheck();
    await page.locator('#anomalous-close').click();
    await pick('KSampler');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(400);
    assert.equal(await rows.count(), 0);
    await page.evaluate(() => localStorage.removeItem('anomalous_tab_complete'));
    await pick('KSampler');
    const words = page.locator('textarea.comfy-multiline-input').first();
    await words.focus();
    await page.keyboard.press('Tab');
    await page.waitForTimeout(400);
    assert.deepEqual([await rows.count(), (await kinds()).length], [0, count]);
    await build(page, 'xl'); // the steps after this one work on it
}

/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: Tab on the canvas (tab_complete.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from './pose_wiring.mjs';

/** The nodes the list lies on, there or to come, by type. */
export const covered = page => page.evaluate(() => {
    const list = document.querySelector('.anomalous-tab-list').getBoundingClientRect(), { canvas, graph } = window.app;
    const area = canvas.canvas.getBoundingClientRect(), { scale, offset } = canvas.ds, head = window.LiteGraph.NODE_TITLE_HEIGHT;
    const there = graph._nodes.map(({ type, pos: [x, y], size }) => {
        const left = (x + offset[0]) * scale + area.left, bottom = (y + size[1] + offset[1]) * scale + area.top;
        return [type, { left, right: left + size[0] * scale, bottom, top: bottom - (size[1] + head) * scale }];
    });
    const come = [...document.querySelectorAll('.anomalous-tab-node')].map(box => [box.dataset.type, box.getBoundingClientRect()]);
    return [...there, ...come].filter(([, box]) => box.left < list.right - 1 && box.right > list.left + 1 && box.top < list.bottom - 1 && box.bottom > list.top + 1).map(([type]) => type);
});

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
    const drawn = () => ghosts.evaluateAll(boxes => boxes.map(box => box.dataset.type));
    /** ComfyUI's drawing of the first new node is there: its middle is not empty. */
    const inked = () => page.evaluate(() => {
        const sheet = document.querySelector('.anomalous-tab-layer canvas'), box = document.querySelector('.anomalous-tab-node');
        const ratio = sheet.width / sheet.clientWidth, at = name => Math.round(box[name] * ratio);
        return sheet.getContext('2d').getImageData(at('offsetLeft') + 8, at('offsetTop') + 8, at('offsetWidth') - 16, at('offsetHeight') - 16).data.some(Boolean);
    });
    const view = () => page.evaluate(() => { const { scale, offset } = window.app.canvas.ds; return [scale, ...offset].map(value => Math.round(value * 1000)).join(); });
    const settled = async () => { await page.waitForTimeout(260); return view(); }; // a glide takes 180 ms
    const graph = () => page.evaluate(() => JSON.stringify(window.app.graph._nodes.map(node => [node.type, [...node.pos], (node.inputs || []).map(input => input.link)])));
    const kinds = () => page.evaluate(() => window.app.graph._nodes.map(node => node.type));
    const picked = () => page.evaluate(() => Object.values(window.app.canvas.selected_nodes).map(node => node.type));
    const pick = async (type) => {
        await settled(); // a glide still under way would carry the node away from the press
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
    assert.deepEqual(await drawn(), ['PreviewImage']);
    assert.ok(await inked());
    await check('.anomalous-tab-list');
    assert.equal(await graph(), before);
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('.anomalous-tab-node')?.dataset.type === 'SaveImage');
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

    // Through the whole list and round again: the view moves outwards at most, the second time not at all; Esc brings it back,
    // a press on the canvas leaves it under the pointer.
    await pick('KSampler');
    const at = await view();
    await open();
    const seen = [];
    for (let left = 2 * await rows.count(); left; left -= 1) { seen.push(await settled()); await page.keyboard.press('ArrowDown'); }
    assert.deepEqual([...new Set(seen.slice(seen.length / 2 - 1))], [seen.at(-1)]);
    const scales = seen.map(item => Number(item.split(',')[0]));
    assert.ok(scales.every((scale, index) => !index || scale <= scales[index - 1]) && scales.at(-1) < scales[0]);
    await page.keyboard.press('Escape');
    assert.equal(await settled(), at);
    await open();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    const out = await settled();
    assert.notEqual(out, at);
    await page.mouse.click(1100, 640);
    await rows.first().waitFor({ state: 'detached' });
    assert.equal(await settled(), out);

    // A ControlNet on the sampler: before it, its picture node picked; the prompts go through it.
    await pick('KSampler');
    await open();
    await page.keyboard.press('ArrowDown');
    while (!/姿势/.test(await chosen.textContent())) await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.anomalous-tab-node').length > 3);
    await page.waitForTimeout(600); // the picture is loaded meanwhile: it must stay with the node that loads it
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

    // A lone sampler with a picture under it, where the list would stand: that lies on neither, nor on what is to come, for any choice.
    await page.evaluate(() => {
        const { graph, extensionManager } = window.app;
        graph.clear();
        const sampler = window.LiteGraph.createNode('KSampler'), picture = window.LiteGraph.createNode('LoadImage');
        graph.add(sampler);
        graph.add(picture);
        picture.pos = [sampler.pos[0] - 40, sampler.pos[1] + sampler.size[1] + 60];
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    await pick('KSampler');
    await open();
    for (let left = await rows.count(); left; left -= 1) {
        await settled();
        assert.deepEqual(await covered(page), [], await chosen.textContent());
        await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Escape');
    // Alone: all it lacks, put before it.
    await page.evaluate(() => {
        const { graph, extensionManager } = window.app;
        graph.remove(graph._nodes.find(node => node.type === 'LoadImage'));
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    await pick('KSampler');
    await open();
    assert.match(await chosen.textContent(), /^补上缺的：/);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.app.graph._nodes.filter(node => node.type === 'CLIPTextEncode').length === 2);
    assert.ok(await page.evaluate(() => window.app.graph._nodes.find(node => node.type === 'KSampler').inputs.filter(input => !input.widget).every(input => input.link != null)));

    // The user's own combos: a LoRA set goes into the model's line with its strengths, as one undo step.
    const main = await page.evaluate(() => window.app.graph._nodes.find(node => ['CheckpointLoaderSimple', 'UNETLoader'].includes(node.type)).type);
    const file = await page.evaluate(async () => {
        const keep = (name, structure, values = {}) => fetch('/anomalous/save_notebook', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: `${name}.json`, data: { name, kind: 'nodes', structure: { version: 1, slots: [], ...structure }, values } }) });
        const node = (key, type, x, widgets = []) => ({ key, type, title: '', pos: [x, 0], size: [240, 90], widgets });
        const lora = window.LiteGraph.createNode('LoraLoaderModelOnly').widgets[0].value;
        const wire = (from, fromName, to, toName) => ({ from, fromSlot: 0, fromName, to, toSlot: 0, toName, type: fromName });
        await keep('Tab 两个 LoRA', { nodes: [node('a', 'LoraLoaderModelOnly', 0, [['lora_name', lora], ['strength_model', 0.65]]), node('b', 'LoraLoaderModelOnly', 280, [['lora_name', lora], ['strength_model', 0.35]])],
            links: [wire('a', 'MODEL', 'b', 'model')], open: [{ node: 'a', name: 'model', type: 'MODEL' }] });
        const slot = (id, node) => ({ id, node, widget: 'text', kind: 'text', role: id, label: id });
        await keep('Tab 一整套', { nodes: [node('i', 'EmptyImage', 0, [['width', 64]]), node('p', 'PreviewImage', 280), node('a', 'CLIPTextEncode', 0), node('b', 'CLIPTextEncode', 280), node('c', 'CLIPTextEncode', 560)],
            links: [wire('i', 'IMAGE', 'p', 'images')], open: [], slots: [slot('positive', 'a'), slot('negative', 'b'), slot('style', 'c')] }, { positive: 'silver hair', negative: 'lowres' });
        return lora;
    });
    const line = () => page.evaluate(() => {
        const { graph } = window.app, came = [];
        for (let node = graph._nodes.find(item => item.type === 'KSampler'); node;) {
            const link = graph.getLink(node.inputs?.find(input => input.name === 'model')?.link);
            node = link && graph.getNodeById(link.origin_id);
            if (node) came.push(/^Lora/.test(node.type) ? node.widgets[1].value : node.type);
        }
        return came;
    });
    assert.ok(file);
    await pick(main);
    await open();
    while (await chosen.textContent() !== 'Tab 两个 LoRA') await page.keyboard.press('ArrowDown');
    assert.equal(await rows.locator('small').first().textContent(), '你存的搭配');
    assert.deepEqual(await drawn(), ['LoraLoaderModelOnly', 'LoraLoaderModelOnly']);
    await check('.anomalous-tab-list');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.app.graph._nodes.filter(node => node.type === 'LoraLoaderModelOnly').length === 2);
    assert.deepEqual(await line(), [0.35, 0.65, main]);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !window.app.graph._nodes.some(node => node.type === 'LoraLoaderModelOnly'));
    assert.deepEqual(await line(), [main]);

    // Nothing picked: a press on an empty place, and Tab begins there with a whole combo, or a loader.
    const full = (await kinds()).length;
    await page.evaluate(() => { const { ds } = window.app.canvas; ds.offset[0] -= 5000; window.app.canvas.setDirty(true, true); });
    await page.waitForTimeout(150);
    await page.mouse.click(600, 200);
    await open();
    assert.equal(await chosen.textContent(), 'Tab 一整套');
    assert.ok((await rows.locator('strong').allTextContents()).includes('载入图片'));
    await page.keyboard.press('Tab');
    await page.waitForFunction(count => window.app.graph._nodes.length === count, full + 5);
    // Each text box has its own words, one that was kept without any has none; the first is picked, to write in.
    assert.deepEqual(await page.evaluate(() => window.app.graph._nodes.filter(node => node.type === 'CLIPTextEncode').slice(-3).map(node => node.widgets[0].value)), ['silver hair', 'lowres', '']);
    assert.deepEqual(await picked(), ['CLIPTextEncode']);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(count => window.app.graph._nodes.length === count, full);
    for (const name of ['Tab 两个 LoRA', 'Tab 一整套']) await fs.rm(path.join(plugin, `../../user/workflows/anomalous_notebooks/${name}.json`)); // the steps after this one count them

    // In a text box, and switched off, Tab is ComfyUI's.
    const count = (await kinds()).length;
    await page.evaluate(async () => {
        const { openSettingsPage } = await import('/extensions/Anomalous_Model_Browser/modules/ui_settings_page.js');
        window.anomalousBrowserInstance.show();
        openSettingsPage(window.anomalousBrowserInstance, { tab: 'look', section: 'canvas' });
    });
    const setting = page.locator('#anomalous-settings-panel [data-setting=canvasTab]');
    assert.match(await setting.textContent(), /按 Tab 接节点.*虚线/);
    await setting.locator('input').uncheck();
    await page.locator('#anomalous-settings-panel [data-setting=tabEnglish] input').check();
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
    // The list in English, as asked for in Settings above: ComfyUI's own names, which the page does not have, also of a node whose name is its type and of one that has none.
    await page.evaluate(() => {
        window.app.graph.clear();
        window.app.graph.add(window.LiteGraph.createNode('KSampler'));
    });
    await pick('KSampler');
    await open();
    const said = () => page.locator('.anomalous-tab-list').innerText();
    assert.match(await said(), /VAE Decode[^]*Tab puts it on/);
    assert.doesNotMatch(await said(), /[\u4e00-\u9fff]/);
    await page.keyboard.press('Escape');
    // And as ComfyUI speaks again, although AMB was in another language when the page was loaded.
    const chosenLanguage = await page.evaluate(() => {
        const own = localStorage.getItem('anomalous_lang');
        for (const key of ['anomalous_tab_english', 'anomalous_lang']) localStorage.removeItem(key);
        window.anomalous_browser_lang = 'en';
        return own;
    });
    await open();
    assert.match(await said(), /解码成图[^]*Tab 放上/);
    await page.keyboard.press('Escape');
    await page.evaluate(own => own && localStorage.setItem('anomalous_lang', own), chosenLanguage);
    await build(page, 'xl'); // the steps after this one work on it
}

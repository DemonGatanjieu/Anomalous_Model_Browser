/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: Tab while a wire is being drawn (tab_drag.js, tab_port.js), on ComfyUI's
 *  classic canvas and on Nodes 2.0, and the wires drawn by hand that Tab learns from (tab_habits.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from './pose_wiring.mjs';

const rowsOf = page => page.locator('.anomalous-tab-row');
const names = page => rowsOf(page).locator('strong').allTextContents();
const step = (page, run, arg) => page.evaluate(run, arg);
/** What AMB calls a node of `type` in the list. */
const called = (page, type) => step(page, async (type) => {
    const { calledNode } = await import('/extensions/Anomalous_Model_Browser/modules/tab_ghost.js');
    return calledNode({ type, title: window.LiteGraph.registered_node_types[type].title });
}, type);

/** The canvas seen as it is to begin with: what was put on last may have moved it. */
const look = page => step(page, () => {
    const { canvas } = window.app;
    canvas.ds.scale = 0.7;
    [canvas.ds.offset[0], canvas.ds.offset[1]] = [200, 200];
    canvas.setDirty(true, true);
});

/** A picture workflow spread out so there is room under and right of it, all in sight. */
async function spread(page) {
    if (await page.locator('#anomalous-close').isVisible()) await page.locator('#anomalous-close').click();
    await page.setViewportSize({ width: 1536, height: 900 });
    await build(page, 'xl');
    await step(page, () => {
        const { graph, extensionManager } = window.app;
        const at = { CheckpointLoaderSimple: [0, 0], LoraLoader: [0, 180], EmptyLatentImage: [0, 400], KSampler: [820, 0], VAEDecode: [1150, 0], SaveImage: [1400, 0] };
        let words = 0;
        for (const node of graph._nodes) node.pos = at[node.type] || [380, 260 * words++];
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    await look(page);
    await page.waitForTimeout(250);
}

/** Where on the page the socket `name` of the `nth` node of `type` is; on Nodes 2.0 it is an element of its own. */
const socket = (page, type, name, isInput, nth = 0) => step(page, ([type, name, isInput, nth]) => {
    const { canvas, graph } = window.app, node = graph._nodes.filter(item => item.type === type)[nth];
    const slot = (isInput ? node.inputs : node.outputs).findIndex(item => item.name === name);
    const dot = window.LiteGraph.vueNodesMode && document.querySelector(`[data-node-id="${node.id}"] [data-slot-key="${node.id}-${isInput ? 'in' : 'out'}-${slot}"]`);
    if (dot) { const box = dot.getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; }
    const [x, y] = isInput ? node.getInputPos(slot) : node.getOutputPos(slot), area = canvas.canvas.getBoundingClientRect();
    return [(x + canvas.ds.offset[0]) * canvas.ds.scale + area.left, (y + canvas.ds.offset[1]) * canvas.ds.scale + area.top];
}, [type, name, isInput, nth]);

/** Takes a wire off a socket and carries it to `to` on the page, the button still down. */
async function draw(page, from, to) {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
    await page.mouse.move(...to, { steps: 4 });
}

/** What ComfyUI shows of a wire: whether one is being drawn, and how many of its own search boxes and menus are open. */
const native = page => step(page, () => {
    const { linkConnector } = window.app.canvas;
    const open = [...document.querySelectorAll('[role=search], .comfy-vue-node-search-container, .litecontextmenu, .litesearchbox, [role=dialog]')].filter(item => item.checkVisibility());
    return [linkConnector.isConnecting, linkConnector.renderLinks.length, open.length];
});
const links = page => step(page, () => JSON.stringify(window.app.graph._nodes.map(node => [node.id, node.type, [...node.pos].map(Math.round), (node.widgets || []).map(box => box.value),
    (node.inputs || []).map((input) => { const link = input.link != null && window.app.graph.getLink(input.link); return link ? [input.name, link.origin_id, link.origin_slot] : input.name; })])));
const count = page => step(page, () => window.app.graph._nodes.length);
/** Where the socket the wire goes to stands in the preview, on the page: the new node's left edge. */
const ghostLeft = (page, type) => page.locator(`.anomalous-tab-node[data-type="${type}"]`).first().boundingBox();

async function choose(page, type) {
    const name = await called(page, type);
    for (let left = (await names(page)).length; left && await page.locator('.anomalous-tab-row[aria-selected="true"] strong').textContent() !== name; left -= 1) await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('.anomalous-tab-row[aria-selected="true"] strong').textContent(), name);
    await page.waitForFunction(() => document.querySelector('.anomalous-tab-node'));
}
const still = async (page) => { await page.waitForTimeout(350); };

/** The wire is gone as the choices come; the hand moves on a little, over the list too, and the choices stay as they are, then
 *  and when the button is let go; neither the canvas nor ComfyUI's own search box moves. */
async function pressAndLetGo(page, at) {
    const view = () => step(page, () => [window.app.canvas.ds.scale, ...window.app.canvas.ds.offset].join());
    const held = await view();
    await page.keyboard.press('Tab');
    await page.locator('.anomalous-tab-row[aria-selected="true"]').waitFor();
    assert.deepEqual((await native(page)).slice(0, 2), [false, 0], 'no wire hangs on the pointer');
    const said = () => step(page, () => [...document.querySelectorAll('.anomalous-tab-row')].map(row => row.textContent + row.getAttribute('aria-selected')).join());
    await still(page);
    const before = await said(), row = await rowsOf(page).last().boundingBox();
    await page.mouse.move(at[0] + 30, at[1] + 25, { steps: 3 });
    await page.mouse.move(row.x + 20, row.y + 8, { steps: 3 });
    await page.mouse.move(at[0] + 8, at[1] + 4, { steps: 3 });
    await page.mouse.up();
    await still(page);
    assert.deepEqual([await said(), await view()], [before, held]);
    assert.deepEqual(await native(page), [false, 0, 0]);
}

/** A socket nothing usually goes to: the wire stays in the hand, and let go in an empty place it opens ComfyUI's own search, whatever
 *  the user has set for that, or goes into the socket it is carried on to. An answer that comes late finds a wire let go before it. */
async function nothingToOffer(page, check) {
    const said = page.locator('.anomalous-mixer-toast').filter({ hasText: '这个口没找到常接的节点' });
    const from = () => socket(page, 'KSampler', 'LATENT', false), at = [980, 700], before = await links(page);
    const empty = route => route.request().url().includes('port=') ? route.fulfill({ json: { after: {}, before: [], needs: {}, set: {}, pieces: [], combos: [] } }) : route.continue();
    await page.route('**/anomalous/next_nodes?*', empty);
    for (const [action, open] of [['search box', '[role=search], .comfy-vue-node-search-container, [role=dialog]'], ['context menu', '.litecontextmenu']]) {
        await step(page, action => window.app.extensionManager.setting.set('Comfy.LinkRelease.Action', action), action);
        await draw(page, await from(), at);
        await page.keyboard.press('Tab');
        await said.filter({ hasText: '线还在你手上' }).last().waitFor();
        assert.deepEqual([await native(page), await rowsOf(page).count()], [[true, 1, 0], 0]);
        await check('.anomalous-mixer-toast');
        await page.mouse.move(at[0] + 30, at[1] + 10, { steps: 3 });
        await page.mouse.up();
        await page.locator(open).first().waitFor();
        assert.deepEqual((await native(page)).slice(0, 2), [true, 1], 'ComfyUI keeps the wire for what is picked there');
        await page.keyboard.press('Escape');
        await still(page);
        await page.mouse.click(620, 800); // beside the menu
        await still(page);
        assert.deepEqual(await native(page), [false, 0, 0]);
    }
    await step(page, () => window.app.extensionManager.setting.set('Comfy.LinkRelease.Action', 'search box'));
    assert.equal(await links(page), before);
    // On to a socket, as if Tab had not been pressed.
    await draw(page, await socket(page, 'CheckpointLoaderSimple', 'MODEL', false), at);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => !document.querySelector('.anomalous-tab-list'));
    await page.mouse.move(...await socket(page, 'KSampler', 'model', true), { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => {
        const { graph } = window.app, input = graph._nodes.find(node => node.type === 'KSampler').inputs.find(item => item.name === 'model');
        return graph.getNodeById(graph.getLink(input.link).origin_id).type === 'CheckpointLoaderSimple';
    });
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => {
        const { graph } = window.app, input = graph._nodes.find(node => node.type === 'KSampler').inputs.find(item => item.name === 'model');
        return graph.getNodeById(graph.getLink(input.link).origin_id).type === 'LoraLoader';
    });
    await still(page);
    await page.unroute('**/anomalous/next_nodes?*', empty);
    // Let go while the answer is still on its way: no box of ComfyUI's, and the choices come all the same.
    const slow = async (route) => { await new Promise(resolve => setTimeout(resolve, 600)); await route.continue(); };
    await page.route('**/anomalous/next_nodes?*', slow);
    await draw(page, await from(), at);
    await page.keyboard.press('Tab');
    assert.deepEqual(await native(page), [true, 1, 0]);
    await page.mouse.up();
    assert.deepEqual(await native(page), [false, 0, 0]);
    await page.locator('.anomalous-tab-row[aria-selected="true"]').waitFor();
    assert.deepEqual(await native(page), [false, 0, 0]);
    await page.keyboard.press('Escape');
    // Esc before the answer: the wire is the user's again.
    await draw(page, await from(), at);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);
    assert.deepEqual([(await native(page)).slice(1), await rowsOf(page).count()], [[1, 0], 0]);
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('[role=search], .comfy-vue-node-search-container, [role=dialog]')?.checkVisibility());
    await page.keyboard.press('Escape');
    await page.mouse.click(1100, 780);
    await still(page);
    await page.unroute('**/anomalous/next_nodes?*', slow);
    assert.deepEqual([await native(page), await links(page)], [[false, 0, 0], before]);
}

/** From an output that feeds something already, to an empty place; from an input; the user's combo; Esc; then ComfyUI's own way again. */
export async function exerciseTabDrag(page, { check }, plugin) {
    await spread(page);
    const start = await links(page), full = await count(page);
    const drop = [980, 640];

    // An output that is wired already: a branch where the pointer is, the VAE found on the canvas, the old wire left alone.
    await draw(page, await socket(page, 'KSampler', 'LATENT', false), drop);
    assert.equal((await native(page))[0], true);
    await pressAndLetGo(page, drop);
    await check('.anomalous-tab-list');
    const said = await names(page), decode = await called(page, 'VAEDecode');
    assert.ok(said.includes(decode) && !said.some(name => /补上缺的|接到「|加一个 LoRA/.test(name)), said.join());
    assert.equal(await links(page), start, 'nothing is on the canvas yet');
    await choose(page, 'VAEDecode');
    const ghost = await ghostLeft(page, 'VAEDecode');
    assert.ok(Math.abs(ghost.x - drop[0]) < 12 && drop[1] > ghost.y && drop[1] < ghost.y + ghost.height, `the new node stands at the pointer: ${JSON.stringify(ghost)}`);
    await page.keyboard.press('Tab');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
    assert.deepEqual(await step(page, () => {
        const { graph } = window.app, sampler = graph._nodes.find(node => node.type === 'KSampler'), added = graph._nodes.at(-1);
        return [added.type, ...added.inputs.map(input => graph.getNodeById(graph.getLink(input.link).origin_id).type), sampler.outputs[0].links.length];
    }), ['VAEDecode', 'KSampler', 'CheckpointLoaderSimple', 2]);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(full => window.app.graph._nodes.length === full, full);
    assert.equal(await links(page), start, 'one Ctrl+Z takes all of it back');

    // An input of a second sampler: what gives that one, and no other input of the node there is touched.
    await step(page, () => {
        const { graph, extensionManager } = window.app, node = window.LiteGraph.createNode('KSampler');
        node.pos = [1000, 480];
        graph.add(node);
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    await still(page);
    const second = await links(page), at = await socket(page, 'KSampler', 'positive', true, 1);
    await draw(page, at, [at[0] - 90, at[1] + 60]);
    await pressAndLetGo(page, [at[0] - 90, at[1] + 60]);
    assert.ok(!(await names(page)).includes(decode));
    await choose(page, 'CLIPTextEncode');
    await page.keyboard.press('Enter');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 2, full);
    assert.deepEqual(await step(page, () => {
        const { graph } = window.app, sampler = graph._nodes.filter(node => node.type === 'KSampler')[1], added = graph._nodes.at(-1);
        const clip = graph.getNodeById(graph.getLink(added.inputs.find(input => input.name === 'clip').link).origin_id).type;
        return [added.type, clip, sampler.inputs.filter(input => input.link != null).map(input => input.name)];
    }), ['CLIPTextEncode', 'LoraLoader', ['positive']]);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
    assert.equal(await links(page), second);

    // The picture's output: what saves it, and the ready enlargement that goes there; no ControlNet, which goes in between.
    const picture = [1200, 420];
    await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), picture);
    await pressAndLetGo(page, picture);
    await check('.anomalous-tab-list');
    const saved = await names(page);
    assert.ok(saved.includes(await called(page, 'SaveImage')) && saved.includes('放大') && !saved.some(name => /姿势|深度/.test(name)), saved.join());
    await page.keyboard.press('Escape');
    // With an upscale model here it can be put on, beside the save.
    const model = path.join(plugin, '../../models/upscale_models/4x-UltraSharp.safetensors');
    await fs.mkdir(path.dirname(model), { recursive: true });
    await fs.writeFile(model, 'x');
    await step(page, () => window.app.refreshComboInNodes());
    await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), picture);
    await pressAndLetGo(page, picture);
    for (let left = 7; left && await page.locator('.anomalous-tab-row[aria-selected="true"] strong').textContent() !== '放大'; left -= 1) await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.anomalous-tab-node').length > 5);
    await check('.anomalous-tab-list');
    await page.keyboard.press('Tab');
    await page.waitForFunction(full => window.app.graph._nodes.length > full + 5, full);
    assert.deepEqual(await step(page, () => {
        const { graph } = window.app, output = graph._nodes.find(node => node.type === 'VAEDecode').outputs[0];
        return output.links.map(id => graph.getNodeById(graph.getLink(id).target_id).type).sort();
    }), ['ImageUpscaleWithModel', 'SaveImage']);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
    assert.equal(await links(page), second);
    await fs.rm(model);
    await look(page);

    // The user's own combo that waits for such a wire comes first, as a branch: what the output fed stays wired to it.
    await step(page, () => fetch('/anomalous/save_notebook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: 'Tab 分支.json', data: {
        name: 'Tab 分支', kind: 'nodes', values: {}, structure: { version: 1, slots: [], open: [{ node: 'a', name: 'model', type: 'MODEL' }], links: [{ from: 'a', fromSlot: 0, fromName: 'MODEL', to: 'b', toSlot: 0, toName: 'model', type: 'MODEL' }],
            nodes: ['a', 'b'].map((key, at) => ({ key, type: 'LoraLoaderModelOnly', title: '', pos: [280 * at, 0], size: [240, 90], widgets: [['strength_model', 0.65]] })) } } }) }));
    await draw(page, await socket(page, 'CheckpointLoaderSimple', 'MODEL', false), [420, 640]);
    await pressAndLetGo(page, [420, 640]);
    await check('.anomalous-tab-list');
    assert.deepEqual([(await names(page))[0], await rowsOf(page).locator('small').first().textContent()], ['Tab 分支', '你存的搭配']);
    await page.keyboard.press('Tab');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 3, full);
    assert.deepEqual(await step(page, () => {
        const { graph } = window.app, loader = graph._nodes.find(node => node.type === 'CheckpointLoaderSimple');
        return loader.outputs[0].links.map(id => graph.getNodeById(graph.getLink(id).target_id).type);
    }), ['LoraLoader', 'LoraLoaderModelOnly']);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
    assert.equal(await links(page), second);
    await fs.rm(path.join(plugin, '../../user/workflows/anomalous_notebooks/Tab 分支.json')); // the steps after this one count them

    // Esc with the button still down; then ComfyUI's own drag: a release in an empty place opens its search box, as without AMB.
    await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), [1200, 420]);
    await page.keyboard.press('Tab');
    await page.locator('.anomalous-tab-row[aria-selected="true"]').waitFor();
    await page.keyboard.press('Escape');
    await rowsOf(page).first().waitFor({ state: 'detached' });
    await page.mouse.up();
    await still(page);
    assert.deepEqual(await native(page), [false, 0, 0]);
    assert.equal(await links(page), second);
    await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), [1200, 420]);
    await page.mouse.up();
    await page.waitForFunction(() => window.app.canvas.linkConnector.isConnecting);
    await still(page);
    assert.ok((await native(page))[2] > 0, 'ComfyUI opens its own box for a release without Tab');
    await page.keyboard.press('Escape');
    await still(page);
    await page.mouse.click(1100, 760);
    await still(page);
    assert.deepEqual(await native(page), [false, 0, 0]);
    // A window that loses the keyboard leaves nothing behind either, and a box drawn round nodes picks them as ever.
    await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), [1200, 420]);
    await page.keyboard.press('Tab');
    await page.locator('.anomalous-tab-row[aria-selected="true"]').waitFor();
    await step(page, () => window.dispatchEvent(new Event('blur')));
    assert.equal(await rowsOf(page).count(), 0);
    await page.mouse.up();
    await page.keyboard.down('Control');
    await draw(page, [1230, 620], [800, 380]);
    await page.mouse.up();
    await page.keyboard.up('Control');
    await still(page);
    assert.ok(await step(page, () => Object.keys(window.app.canvas.selected_nodes).length), 'a box picks nodes');
    assert.equal(await links(page), second);
    // The end of a wire pulled out of its socket: Tab offers a branch and the wire goes back where it was.
    await draw(page, await socket(page, 'VAEDecode', 'samples', true), [1100, 420]);
    await pressAndLetGo(page, [1100, 420]);
    await choose(page, 'VAEDecode');
    await page.keyboard.press('Tab');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 2, full);
    assert.equal(await step(page, () => window.app.graph._nodes.find(node => node.type === 'KSampler').outputs[0].links.length), 2);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
    assert.equal(await links(page), second);
}

/** The same socket with nothing to offer, on the classic canvas and on Nodes 2.0. */
export async function exerciseTabNothing(page, { check }) {
    for (const nodes2 of [false, true]) {
        await step(page, on => window.app.extensionManager.setting.set('Comfy.VueNodes.Enabled', on), nodes2);
        try {
            await spread(page);
            if (nodes2) await page.locator('[data-node-id] [data-slot-key]').first().waitFor();
            await still(page);
            await nothingToOffer(page, check);
        } finally {
            await step(page, () => window.app.extensionManager.setting.set('Comfy.VueNodes.Enabled', false));
        }
    }
}

/** The same on ComfyUI's Nodes 2.0, whose sockets are page elements with a drag of their own. */
export async function exerciseTabDragNodes2(page, { check }) {
    const nodes2 = on => step(page, on => window.app.extensionManager.setting.set('Comfy.VueNodes.Enabled', on), on);
    await nodes2(true);
    try {
        await spread(page);
        await page.locator('[data-node-id] [data-slot-key]').first().waitFor();
        await still(page);
        const start = await links(page), full = await count(page);
        const drop = [980, 700];
        await draw(page, await socket(page, 'KSampler', 'LATENT', false), drop);
        assert.equal((await native(page))[0], true);
        await pressAndLetGo(page, drop);
        await check('.anomalous-tab-list');
        await choose(page, 'VAEDecode');
        await page.keyboard.press('Tab');
        await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
        assert.equal(await step(page, () => window.app.graph._nodes.at(-1).inputs.every(input => input.link != null)), true);
        await page.keyboard.press('Control+z');
        await page.waitForFunction(full => window.app.graph._nodes.length === full, full);
        assert.equal(await links(page), start);
        await still(page);
        await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), [1200, 700]);
        await page.mouse.up();
        await page.waitForFunction(() => window.app.canvas.linkConnector.isConnecting);
        await page.keyboard.press('Escape');
        await page.mouse.click(1100, 780);
        await still(page);
        // A wire drawn here by hand is heard as well.
        await step(page, () => {
            const node = window.LiteGraph.createNode('ImageInvert');
            node.pos = [1150, 560];
            window.app.graph.add(node);
        });
        await still(page);
        await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), await socket(page, 'ImageInvert', 'image', true));
        await page.mouse.up();
        await page.waitForFunction(() => window.app.graph._nodes.at(-1).inputs[0].link != null);
        assert.match(await step(page, async () => (await import('/extensions/Anomalous_Model_Browser/modules/tab_habits.js')).freshWires().fresh), /"to":"ImageInvert","input":"image"/);
        await page.keyboard.press('Control+z');
    } finally {
        await nodes2(false);
    }
}

/** Wires drawn by hand raise what they lead to, at once and for good; those a workflow brings, and those taken back, do not. */
export async function exerciseTabHabits(page, plugin) {
    const kept = path.join(plugin, '../../user/anomalous/wire_habits.json');
    await fs.rm(kept, { force: true });
    const told = [];
    page.on('request', request => new URL(request.url()).pathname === '/anomalous/wire_habits' && told.push(...request.postDataJSON().wires));
    await spread(page);
    // A canvas with three decodes and three nodes that turn a picture's colours over, some wired by the workflow itself.
    await step(page, () => {
        const { graph, extensionManager } = window.app;
        for (let row = 0; row < 3; row += 1) {
            const decode = window.LiteGraph.createNode('VAEDecode'), invert = window.LiteGraph.createNode('ImageInvert');
            [decode.pos, invert.pos] = [[820, 340 + 120 * row], [1150, 340 + 120 * row]];
            decode.title = '秘密标题';
            graph.add(decode);
            graph.add(invert);
        }
        extensionManager.workflow.activeWorkflow.changeTracker.captureCanvasState();
    });
    const wired = await step(page, () => {
        const flow = window.app.graph.serialize(), scale = [];
        for (let row = 0; row < 3; row += 1) scale.push(window.app.graph._nodes.filter(node => node.type === 'VAEDecode')[row + 1].id);
        return [flow, scale];
    });
    await step(page, async ([flow]) => {
        const decode = window.app.graph._nodes.filter(node => node.type === 'VAEDecode')[1];
        decode.connect(0, window.app.graph._nodes.find(node => node.type === 'ImageInvert'), 0);
        await window.app.loadGraphData(window.app.graph.serialize());
        await window.app.loadGraphData(flow);
    }, wired);
    await still(page);
    const ask = fresh => step(page, async (fresh) => {
        const query = new URLSearchParams({ node: 'VAEDecode', port: 'IMAGE', ...(fresh && { fresh }) });
        return (await (await fetch(`/anomalous/next_nodes?${query}`)).json()).after.IMAGE.map(row => row.node);
    }, fresh);
    const first = await ask();
    assert.ok(first.length && !first.slice(0, 2).includes('ImageInvert'), first.join());
    const wire = async (nth) => {
        await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false, nth), await socket(page, 'ImageInvert', 'image', true, nth - 1));
        await page.mouse.up();
        await page.waitForFunction(nth => window.app.graph._nodes.filter(node => node.type === 'ImageInvert')[nth - 1].inputs[0].link != null, nth);
    };
    // Twice by hand, and at the next Tab it leads, before anything is kept.
    await wire(1);
    await wire(2);
    const drop = [1300, 230], full = await count(page);
    await draw(page, await socket(page, 'VAEDecode', 'IMAGE', false), drop);
    await pressAndLetGo(page, drop);
    assert.deepEqual([(await names(page))[0], await rowsOf(page).locator('small').first().textContent()], [await called(page, 'ImageInvert'), '你常这样接']);
    await page.keyboard.press('Tab');
    await page.waitForFunction(full => window.app.graph._nodes.length === full + 1, full);
    // One more, taken back at once with Ctrl+Z: the two and the one Tab put on are kept, by type and socket alone.
    await wire(3);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => window.app.graph._nodes.filter(node => node.type === 'ImageInvert')[2].inputs[0].link == null);
    assert.deepEqual(told, []);
    for (let left = 60; left && !await fs.stat(kept).catch(() => null); left -= 1) await page.waitForTimeout(250);
    await page.waitForTimeout(9000);
    const one = { from: 'VAEDecode', kind: 'IMAGE', to: 'ImageInvert', input: 'image' };
    assert.deepEqual(told, [one, one, one]);
    assert.deepEqual(JSON.parse(await fs.readFile(kept, 'utf8')), { version: 1, wires: [['VAEDecode', 'IMAGE', 'ImageInvert', 'image', false, 3]] });
    assert.equal((await ask())[0], 'ImageInvert');
    await build(page, 'xl');
    await fs.rm(kept);
}

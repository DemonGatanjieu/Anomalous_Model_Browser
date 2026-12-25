/** Drafts in ComfyUI's real page: files imported on the drafts tab, an AI's SVG drawn by the page with its boxes, a 3D scene
 * handed over, and drafts wired as the base or as what MOSS looks at. No model runs. Only inside tools/ui_smoke.mjs. */
import assert from 'node:assert/strict';
import { build } from './pose_wiring.mjs';

const SCENE = [832, 1216];
const SVG = '<svg viewBox="0 0 832 1216"><rect width="832" height="1216" fill="#dfe8f0"/>'
    + '<g id="umbrella" data-caption="a red umbrella"><circle cx="416" cy="304" r="208" fill="#e01020"/></g>'
    + '<g id="away" data-caption="nothing to see"><rect x="-90" y="-90" width="20" height="20"/></g></svg>';
const PROP = '<svg viewBox="0 0 832 1216"><g id="cup" data-caption="a blue cup" data-behind="girl"><rect x="208" y="608" width="416" height="304" fill="#1040ff"/></g></svg>';

export async function exerciseDrafts(page, { shell, check }, origin) {
    const loc = s => page.locator(s);
    const list = async () => (await (await page.request.get(origin + '/anomalous/poses?kind=draft')).json()).items;
    const post = async (path, data) => (await page.request.post(origin + path, { data, timeout: 30000 })).json();
    const call = async (name, args) => {
        const { result, error } = await post('/anomalous/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
        assert.ok(result && !result.isError, JSON.stringify(error || result?.content));
        return result;
    };
    const tab = name => loc('.anomalous-control-tab[data-kind="' + name + '"]');
    const open = async () => {
        await shell();
        await page.evaluate(() => window.anomalousBrowserInstance.goTo('poses'));
        await loc('.anomalous-control-head').waitFor();
        await tab('draft').click();
    };
    const card = text => loc('.anomalous-pose-pick[data-id^="draft:"]').filter({ hasText: text });
    const go = loc('.anomalous-pose-use-go'), bar = loc('.anomalous-pose-use');
    const way = name => bar.getByRole('radio', { name, exact: true });
    await page.setViewportSize({ width: 1366, height: 790 });
    await post('/anomalous/ai_gates', { gate: 'canvas', policy: 'auto' });

    await open();
    const first = loc('.anomalous-draft-empty');
    await first.filter({ hasText: '还没有草稿' }).waitFor();
    assert.equal(await loc('.anomalous-control-read').isVisible(), false, 'a draft is taken as it is');
    assert.equal(await loc('.anomalous-pose-chips').isVisible(), false);
    await check('#anomalous-pose-panel');

    // No draft yet: what one is for and three ways to it, all in sight; nothing to search or use.
    assert.equal(await first.locator('.anomalous-way-step').count(), 2);
    assert.deepEqual([await loc('.anomalous-pose-bar').isVisible(), await bar.isVisible()], [false, false]);
    await page.setViewportSize({ width: 1366, height: 600 });
    assert.ok(await loc('.anomalous-pose-grid').evaluate(grid => grid.scrollHeight <= grid.clientHeight), 'no scrolling in a low window');
    await page.setViewportSize({ width: 1366, height: 790 });
    const start = name => first.locator('[data-start="' + name + '"]');
    await Promise.all([page.waitForEvent('filechooser'), start('file').click()]);
    await start('stage').click();
    await loc('.anomalous-stage-connect').waitFor();
    await page.keyboard.press('Escape');
    await loc('.anomalous-stage-connect').waitFor({ state: 'detached' });
    await start('ai').click();
    const wish = loc('.anomalous-dialog-overlay input');
    await wish.fill('女孩站左边，右手举红伞');
    await wish.press('Enter');
    await page.waitForFunction(() => window.documentPictureInPicture.window?.document.body.innerText.includes('画草稿：女孩站左边'));
    await loc('#anomalous-ai-panel .anomalous-copilot-switch-name').filter({ hasText: '画草稿：女孩站左边' }).waitFor(); // AMB's window stays, on the task too
    const [task] = (await (await page.request.get(origin + '/anomalous/ai_tasks?limit=1')).json()).tasks;
    const told = JSON.stringify(await (await page.request.get(origin + '/anomalous/ai_tasks/' + task.id)).json());
    assert.ok(told.includes('帮我画一张草稿：女孩站左边，右手举红伞') && told.includes('我说行了再出图'), told);
    await page.evaluate(() => window.documentPictureInPicture.window.close()); // the draft drawn below answers it
    await open();
    await first.waitFor();

    // An SVG and a picture with clear parts, dropped on the tab: a preview on white, then a card.
    const drop = (name, type, text) => loc('.anomalous-pose-grid').evaluate(async (grid, [name, type, text]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
        canvas.getContext('2d').fillRect(0, 0, 100, 200);
        const body = text || await new Promise(done => canvas.toBlob(done, 'image/png'));
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File([body], name, { type }));
        grid.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    }, [name, type, text]);
    const preview = loc('.is-pose-import');
    await drop('park.svg', 'image/svg+xml', SVG.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
    await preview.locator('canvas').waitFor();
    assert.match(await preview.innerText(), /草稿 · 1051×1536/);
    await check('.is-pose-import');
    await preview.locator('button[type=submit]').click();
    await card('park').waitFor();
    assert.deepEqual([await first.count(), await loc('.anomalous-pose-bar').isVisible(), await bar.isVisible()], [0, true, true], 'the library as ever');
    await drop('from ps.png', 'image/png');
    await preview.locator('canvas').waitFor();
    assert.deepEqual(await preview.locator('canvas').evaluate(canvas => [...canvas.getContext('2d').getImageData(250, 100, 1, 1).data]), [255, 255, 255, 255]);
    await preview.locator('button[type=submit]').click();
    await card('from ps').waitFor();
    assert.equal((await list()).length, 2);

    // The AI draws one: the page measures each part's box, and one outside the picture is told.
    const drawn = await call('add_nodes', { pose_id: 'draft:new', pose_options: { svg: SVG, title: '红伞' } });
    const { draft, boxes, not_seen: unseen, size } = drawn.structuredContent;
    assert.deepEqual([size, boxes, unseen], [SCENE, { umbrella: [.25, .08, .75, .42] }, ['away']]);
    assert.ok(drawn.content.some(item => item.type === 'image'), 'the AI sees what it drew');

    // A 3D scene handed over, and a prop drawn on it, hidden where the person stands.
    const [shaded, mask] = await page.evaluate(([w, h]) => ['#808080', '#000'].map((ground, at) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const paint = canvas.getContext('2d');
        paint.fillStyle = ground;
        paint.fillRect(0, 0, w, h);
        paint.fillStyle = at ? '#fff' : '#a0a0a0';
        paint.fillRect(w / 2, 0, w / 2, h);
        return canvas.toDataURL('image/png').split(',')[1];
    }), SCENE);
    // Anomalous Stage: the sentence for the AI names this ComfyUI's port, and its line turns green with the first scene.
    const stage = loc('.anomalous-stage-connect'), live = stage.locator('.anomalous-ai-connect-live');
    const openStage = () => loc('.anomalous-control-stage').click();
    await openStage();
    await live.filter({ hasText: '等第一个 3D 场景' }).waitFor();
    assert.ok((await stage.locator('.is-rules .anomalous-ai-copy-text').innerText()).includes('{"amb": "' + origin + '"}'), 'its own port');
    assert.equal(await stage.locator('.anomalous-stage-shot').evaluate(img => img.decode().then(() => img.naturalWidth)), 1000);
    await check('.anomalous-ai-connect-dialog');
    const scene = await post('/anomalous/drafts/import', { title: '公园', shaded, size: SCENE, masks: { girl: mask }, moss: {
        summary: { canvas: 'single', caption: 'One girl.' }, bbox_format: 'yxyx', bbox_coord_space: 'abs_centralized',
        items: [{ label: 'character', caption: 'a girl', bbox: [-608, 0, 608, 416] }] } });
    assert.deepEqual([scene.boxes, scene.masks], [1, ['girl']], JSON.stringify(scene));
    await live.filter({ hasText: '收到了：公园' }).waitFor();
    await page.keyboard.press('Escape');
    await stage.waitFor({ state: 'detached' });
    await card('公园').waitFor(); // the page behind the window has read its list again
    await openStage();
    await live.filter({ hasText: '已经接上，最近送来的是：公园' }).waitFor();
    assert.equal(await stage.locator('details').evaluate(node => node.open), false, 'set up already');
    await page.keyboard.press('Escape');
    await stage.waitFor({ state: 'detached' });
    const propped = (await call('add_nodes', { pose_id: 'draft:new', pose_options: { svg: PROP, over: scene.draft, title: '公园和杯子' } })).structuredContent;
    assert.deepEqual(propped.boxes, { cup: [.25, .5, .5, .75] }, 'the box is what is left to see of it');
    const seen = await page.evaluate(async id => {
        const image = new Image();
        image.src = '/anomalous/poses/preview?' + new URLSearchParams({ id, w: '350', h: '512' });
        await image.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: 832, height: 1216 });
        const paint = canvas.getContext('2d', { willReadFrequently: true });
        paint.drawImage(image, 0, 0, 832, 1216);
        return [[300, 700], [550, 700], [300, 300]].map(([x, y]) => [...paint.getImageData(x, y, 1, 1).data].slice(0, 3));
    }, propped.draft);
    assert.ok(seen[0][2] > 200 && seen[0][0] < 60, 'the cup shows beside the person');
    assert.ok(Math.abs(seen[1][0] - 160) < 8 && Math.abs(seen[1][2] - 160) < 8, 'and is hidden behind them');
    assert.ok(Math.abs(seen[2][0] - 128) < 8, 'the scene is under it');

    // On an ordinary model the draft is the base; the way back is one Ctrl+Z.
    await loc('#anomalous-close').click();
    await build(page, 'anima');
    await open();
    await card('公园和杯子').waitFor();
    assert.match(await card('公园和杯子').innerText(), /3D/);
    assert.match(await card('红伞').innerText(), /AI 画的/);
    await card('红伞').click();
    await go.filter({ hasText: '用这张草稿' }).waitFor();
    await bar.filter({ hasText: '会当底稿接好' }).waitFor();
    assert.equal(await way('当底稿').count(), 0, 'one way: nothing to choose');
    assert.equal(await loc('.anomalous-pose-module-chip').isVisible(), false);
    await check('#anomalous-pose-panel');
    await go.click();
    await page.waitForFunction(() => window.app.graph._nodes.some(node => node.type === 'VAEEncode'));
    const sampler = () => page.evaluate(() => {
        const g = window.app.graph, node = g._nodes.find(one => one.type === 'KSampler');
        const from = name => { const link = g.links[node.inputs.find(i => i.name === name).link] ?? g.links.get?.(node.inputs.find(i => i.name === name).link); return g.getNodeById(link.origin_id).type; };
        return { latent: from('latent_image'), positive: from('positive'), denoise: node.widgets.find(w => w.name === 'denoise').value };
    });
    assert.deepEqual(await sampler(), { latent: 'VAEEncode', positive: 'CLIPTextEncode', denoise: .6 });

    // Another draft while one is the base: only the picture changes.
    await open();
    await card('park').click();
    await go.filter({ hasText: '换成这个' }).waitFor();
    const nodes = () => page.evaluate(() => window.app.graph._nodes.length);
    const count = await nodes();
    await go.click();
    await loc('.anomalous-mixer-toast').filter({ hasText: '已换成' }).waitFor();
    assert.equal(await nodes(), count);

    // On MOSS both ways are offered; as a reference the boxes go into the words, whole after ComfyUI's page read them.
    await build(page, 'moss');
    await open();
    await card('公园和杯子').click();
    await way('给 MOSS 参考').waitFor();
    assert.equal(await way('给 MOSS 参考').getAttribute('aria-checked'), 'true', 'it has boxes');
    await check('#anomalous-pose-panel');
    await way('当底稿').click();
    await bar.filter({ hasText: '会当底稿接好' }).waitFor();
    await way('给 MOSS 参考').click();
    await bar.filter({ hasText: '坐标框一起写进提示词' }).waitFor();
    await go.click();
    await page.waitForFunction(() => window.app.graph._nodes.some(node => node.type === 'TextEncodeMOSSImageEdit'));
    assert.deepEqual(await sampler(), { latent: 'EmptyLatentImage', positive: 'TextEncodeMOSSImageEdit', denoise: 1 });
    const sent = await page.evaluate(async () => {
        const { output } = await window.app.graphToPrompt();
        const all = Object.values(output), empty = all.find(node => node.class_type === 'EmptyLatentImage').inputs;
        return { ...all.find(node => node.class_type === 'TextEncodeMOSSImageEdit').inputs, size: [empty.width, empty.height], texts: all.filter(node => node.class_type === 'CLIPTextEncode').length };
    });
    const words = JSON.parse(sent.prompt);
    assert.deepEqual(words.items.map(item => item.caption).slice(0, 2), ['a girl', 'a blue cup']);
    assert.ok(Array.isArray(sent['images.image_0']) && Array.isArray(sent.clip), JSON.stringify(sent));
    assert.equal(sent.texts, 1, 'the plain positive box is gone, the negative one stays');
    assert.ok(Math.abs(sent.size[0] / sent.size[1] - 832 / 1216) < .03, 'the picture takes the draft\'s shape: ' + sent.size);
    const full = words.items.at(-1).bbox;
    assert.deepEqual([full[3] - full[1], full[2] - full[0]], sent.size);

    // The AI places one the same way, on the words the canvas had when the draft brings none.
    await build(page, 'moss');
    const placed = (await call('add_nodes', { pose_id: (await list()).find(item => item.title.zh === 'from ps').id, pose_options: { use: 'reference' } })).structuredContent;
    assert.equal(placed.use, 'reference');
    assert.equal(await page.evaluate(() => window.app.graph._nodes.find(node => node.type === 'TextEncodeMOSSImageEdit').widgets.find(w => w.name === 'prompt').value), 'positive');
    void draft;

    // One with boxes and nothing said of the whole picture: the canvas's words become that.
    await build(page, 'moss');
    await call('add_nodes', { pose_id: (await call('add_nodes', { pose_id: 'draft:new', pose_options: { svg: SVG } })).structuredContent.draft, pose_options: {} });
    assert.match(await page.evaluate(() => window.app.graph._nodes.find(node => node.type === 'TextEncodeMOSSImageEdit').widgets.find(w => w.name === 'prompt').value),
        /"caption":"positive"\\\}.*a red umbrella/);

    // Asked about a draft with the co-pilot folded: the picture is on the card, and what to change is written there.
    const asked = call('add_nodes', { pose_id: 'draft:new', pose_options: { svg: SVG, title: 'ask', ask: '这张草稿行吗？' } });
    const question = loc('.anomalous-ai-float-ask');
    await question.locator('.anomalous-ai-float-asked-pic img').waitFor();
    assert.ok(await question.locator('.anomalous-ai-float-asked-pic img').evaluate(async (img) => { await img.decode(); return img.getBoundingClientRect().height > 150; }));
    await check('.anomalous-ai-float');
    await question.locator('.anomalous-ai-float-field').fill('伞再大一点');
    await question.locator('.anomalous-ai-float-field').press('Enter');
    assert.equal((await asked).structuredContent.user.text, '伞再大一点');

    // English, light and docked, where the words are longest.
    const look = (lang, light) => page.evaluate(([lang, light]) => {
        window.anomalous_browser_lang = lang;
        localStorage.setItem('anomalous_theme', light ? 'light' : 'dark'); // kept by interface_settings.js, which paints the class
        document.documentElement.classList.toggle('amb-theme-light', light);
    }, [lang, light]);
    const wasLight = await page.evaluate(() => document.documentElement.classList.contains('amb-theme-light'));
    await look('en', true);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('amb-theme-light')), true);
    await build(page, 'moss');
    await open();
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor();
    await card('红伞').click();
    await way('Show it to MOSS').waitFor();
    await check('#anomalous-pose-panel');
    // The window about Anomalous Stage opens from "Connect an AI" too, and closes back to it.
    await page.evaluate(async () => (await import('/extensions/Anomalous_Model_Browser/modules/ui_ai_connect.js')).openConnectGuide());
    await loc('.anomalous-ai-connect-stage').click();
    await live.filter({ hasText: 'Connected. The latest scene:' }).waitFor();
    await check('.anomalous-ai-connect-dialog:has(.anomalous-stage-connect)');
    await page.keyboard.press('Escape');
    await stage.waitFor({ state: 'detached' });
    await loc('.anomalous-ai-connect-stage').waitFor();
    await page.keyboard.press('Escape');
    await loc('.anomalous-ai-connect-stage').waitFor({ state: 'detached' });
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor({ state: 'detached' });
    await tab('pose').click();
    await look('zh', wasLight);
    await loc('#anomalous-home-btn').click();
    await loc('#anomalous-close').click();
    await page.evaluate(() => window.app.graph.clear());
}

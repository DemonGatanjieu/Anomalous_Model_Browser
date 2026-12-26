/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI with a private graph and input directory. */
import assert from 'node:assert/strict';

/** Browse and choose, edit (drafts, undo, hide, save), size, the one button on an empty canvas and over a pose
 *  picture in use, card drops onto the canvas and onto a Load Image, and the dock. */
export async function exercisePoses(page, { shell, check }) {
    const loc = s => page.locator(s);
    const stage = loc('#anomalous-pose-panel .anomalous-pose-editor .anomalous-pose-stage');
    const bar = loc('#anomalous-pose-panel .anomalous-pose-use');
    const go = bar.locator('.anomalous-pose-use-go');
    const said = () => bar.locator('.anomalous-pose-use-status').textContent();
    const button = name => loc('.is-pose-picker').getByRole('button', {name, exact:true});
    const card = id => loc(`.anomalous-pose-pick[data-id="${id}"]`);
    const open = async () => {
        await shell();
        await loc('#anomalous-poses-btn').click();
        await loc('.anomalous-pose-pick').first().waitFor();
    };
    const choose = async id => {
        await card(id).click();
        await page.waitForFunction(() => !document.querySelector('.anomalous-pose-use-go[aria-busy="true"]'));
    };
    const edit = async id => {
        await choose(id);
        await button('改姿势').click();
        await stage.locator('svg').waitFor();
    };
    await loc('#anomalous-more-btn').click();
    await loc('[data-rail-more="pin:poses"]').click();
    await page.keyboard.press('Escape');
    await open();
    await check('.is-pose-picker');
    // Browse: nothing chosen yet; the column says what the pictures are for and offers no button.
    assert.equal(await loc('.anomalous-pose-pick[aria-pressed="true"]').count(), 0);
    assert.match(await bar.innerText(), /挑一个姿势[\s\S]*骨架是给 AI 看的动作/);
    assert.equal(await bar.locator('.anomalous-pose-use-intro svg[aria-hidden="true"]').count(), 2, 'A skeleton, and the picture drawn after it');
    assert.equal(await go.isVisible(), false);
    // Every built-in pose is drawn on a person, so the card says how someone stands.
    assert.equal(await loc('.anomalous-pose-pick .anomalous-pose-body').count() > 28, true);
    await choose('relaxed');
    assert.equal(await card('relaxed').getAttribute('aria-pressed'), 'true');
    assert.equal(await go.isVisible(), true);
    await check('#anomalous-pose-panel');
    // Pressing the chosen card again keeps it (Esc lets go); the arrow keys move the choice.
    await choose('relaxed');
    assert.equal(await card('relaxed').getAttribute('aria-pressed'), 'true');
    await card('relaxed').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await card('relaxed').getAttribute('aria-pressed'), 'false');
    assert.equal(await loc('.anomalous-pose-pick[aria-pressed="true"]').evaluate(node => node === document.activeElement), true);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await card('relaxed').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    await bar.filter({hasText:'挑一个姿势'}).waitFor();
    assert.equal(await loc('#anomalous-container').isVisible(), true);
    // A narrow window shows the search as its magnifier: pressing it opens the field.
    const search = loc('.anomalous-pose-search'), searchBox = loc('.anomalous-pose-search-box');
    const find = async text => { await searchBox.click(); await search.fill(text); };
    await find('Wave');
    assert.equal(await loc('.anomalous-pose-pick').count(), 1);
    await search.press('Enter');
    assert.match(await bar.locator('.anomalous-pose-use-head .anomalous-pose-use-name').textContent(), /挥手/);
    await search.fill('挥手');
    assert.equal(await loc('.anomalous-pose-pick').getAttribute('data-id'), 'wave');
    await search.fill('no-match-123');
    await loc('.anomalous-pose-empty').waitFor();
    await search.press('Escape');
    assert.equal(await search.inputValue(), '');
    await page.setViewportSize({width:1366,height:790});
    await edit('relaxed');
    await check('#anomalous-pose-panel');
    assert.match(await loc('.anomalous-pose-editor-title').textContent(), /自然站立/);
    assert.equal(await bar.locator('.anomalous-pose-use-thumb').isVisible(), false);
    assert.ok((await bar.boundingBox()).height <= 54, 'Slim single-row editor footer');
    assert.ok((await stage.boundingBox()).height > 520, 'Stage fills most of the editor height');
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
    // The view zooms around the pointer and moves, never the pose; dots keep their size on screen; Fit goes back.
    const dot = await joint.boundingBox(), fitted = await stage.boundingBox();
    await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
    // The wheel does not wait for its events: six notches are e^(6 × 0.18) = 294%.
    await page.waitForFunction(() => document.querySelector('#anomalous-pose-panel .anomalous-pose-zoom-value')?.textContent === '294%');
    await loc('.anomalous-pose-map').waitFor();
    const near = await joint.boundingBox(), zoomed = await stage.boundingBox();
    assert.ok(zoomed.width > fitted.width * 2 && Math.abs(near.x - dot.x) < 3, 'Zoom around the pointer');
    assert.ok(near.width < dot.width * 1.5, 'Dots keep their size on screen');
    const view = await loc('#anomalous-pose-panel .anomalous-pose-editor .anomalous-pose-viewport').boundingBox();
    // The stage's box can still settle around it; the view's own move is its translation.
    const shift = () => stage.evaluate(s => Number(/translate\(([-\d.]+)px/.exec(s.style.transform)?.[1]));
    const t0 = await shift();
    await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
    await page.mouse.down({button:'middle'});
    await page.mouse.move(view.x + view.width / 2 + 60, view.y + view.height / 2 + 30, {steps:4});
    await page.mouse.up({button:'middle'});
    assert.ok(Math.abs(await shift() - t0 - 60) < 0.5, 'The middle button moves the view');
    assert.equal(await joint.getAttribute('cx'), nudged);
    await loc('.anomalous-pose-zoom-fit').click();
    assert.equal(await stage.evaluate(s => s.style.transform), '');
    assert.equal(await loc('.anomalous-pose-map').isVisible(), false);
    // Back keeps the draft: the card shows it and the bar's picture is the draft.
    await button('返回').click();
    await stage.waitFor({state:'detached'});
    await card('relaxed').locator('.anomalous-pose-badge.is-draft').waitFor();
    await bar.locator('.anomalous-pose-use-thumb svg').waitFor();
    await edit('companions');
    await button('隐藏关节').click();
    await loc('.anomalous-pose-editor-hide select').selectOption('1');
    await button('手腕').click();
    assert.equal(await joint.first().getAttribute('opacity'),'1');
    assert.ok(Number(await joint.last().getAttribute('opacity')) < .5);
    await button('全部恢复').click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await stage.waitFor({state:'detached'});
    await find('wave');
    await search.press('Escape');
    await edit('relaxed');
    assert.equal(await joint.getAttribute('cx'),nudged);
    await button('撤销').click();
    await button('撤销').click();
    assert.equal(await loc('.anomalous-pose-badge.is-draft:visible').count(),0);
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
    assert.match(await loc('.anomalous-pose-save-name').inputValue(), /自然站立/);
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
    // An empty canvas has no model: the button puts the picture alone on the canvas.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('graphChanged')));
    await go.filter({hasText:'放进画布'}).waitFor();
    assert.match(await said(), /只放一张骨架图/);
    assert.equal(await page.evaluate(() => window.app.graph._nodes.length),0);
    // The size chip sits on the bar under the editor too. Without a canvas size the output follows the pose's own
    // framing; a 16:9 pick reframes the stage.
    const sizeChip = bar.locator('.anomalous-pose-size-chip');
    const viewBox = async () => (await stage.locator('svg').getAttribute('viewBox')).split(' ').slice(2).map(Number);
    // An empty canvas has no size to read: nothing amber about it.
    assert.doesNotMatch(await sizeChip.getAttribute('class'), /is-unread/);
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
    // One click, one render, one Load Image just right of the (empty) workflow, picked and in view.
    await go.click();
    await closed();
    assert.equal(renders.length,1);
    page.off('request', watchRender);
    const [first] = await nodes();
    assert.deepEqual(first.pos,[80,80]);
    assert.deepEqual(await page.evaluate(() => Object.keys(window.app.canvas.selected_nodes)), [String(first.id)]);
    const listed = () => page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage').every(n => {
        const widget = n.widgets.find(w => w.name === 'image');
        const values = widget.options.values;
        return (typeof values === 'function' ? widget.options.values() : values).includes(widget.value);
    }));
    assert.equal(await listed(),true);
    assert.equal(await page.evaluate(() => window.poseRefreshes),0);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !window.app.graph._nodes.some(n => n.type === 'LoadImage'));
    await page.evaluate(() => {
        const {canvas} = window.app;
        canvas.ds.scale = 1;
        canvas.ds.offset[0] = canvas.ds.offset[1] = 0;
    });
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
    // A pose picture in use: the button swaps it in place and says which pose the canvas uses now.
    await open();
    await edit('wave');
    await go.filter({hasText:'换成这个'}).waitFor();
    assert.match(await said(), /画布上正在用「挥手/);
    // Following a canvas whose size cannot be read says so (amber, its own words on hover), not as a choice made.
    assert.match(await sizeChip.getAttribute('class'), /is-unread/);
    assert.match(await sizeChip.getAttribute('title'), /没读到画布的尺寸/);
    await button('镜像').click();
    await go.click();
    await closed();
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
    // A card dropped on that Load Image replaces its picture, wires kept.
    await open();
    await drop(card('relaxed'),570,363);
    const dropped = await nodes();
    assert.equal(dropped.length,1);
    assert.notEqual(dropped[0].file,original.file);
    assert.equal(await link(),wire);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
        n.widgets.find(w => w.name === 'image').value === file),original.file);

    // The dock uses its own width. It stays open, and the canvas owns undo after a placement.
    await open();
    await loc('#anomalous-dock-btn').click();
    await loc('#anomalous-container.anomalous-docked').waitFor();
    // Docked poses fold the 60px nav rail away: the header has the way back to the page before (mini-widget feel).
    assert.equal(await loc('#anomalous-rail').isVisible(), false, 'Rail folds away in docked pose library');
    const back = loc('#anomalous-page-back'), railToggle = loc('#anomalous-list-toggle');
    assert.match(await back.getAttribute('aria-label'), /返回/);
    assert.ok((await back.innerText()).trim(), 'It names the page it goes to');
    const backBox = await back.boundingBox();
    assert.ok(backBox.width >= 64 && backBox.height >= 32, 'Docked back button is large enough to click comfortably');
    await back.click();
    await loc('#anomalous-rail').waitFor();
    assert.equal(await loc('#anomalous-container').getAttribute('data-page') !== 'poses', true, 'Back returns from docked pose library');
    await loc('#anomalous-poses-btn').click();
    await loc('.anomalous-pose-pick').first().waitFor();
    assert.equal(await loc('#anomalous-rail').isVisible(), false, 'Re-entering docked pose library folds rail again');
    // Docked, the search bar is one row: the search is its magnifier until pressed, then takes the families' row.
    const families = loc('.anomalous-pose-chips');
    assert.ok((await searchBox.boundingBox()).width < 40);
    const middle = box => box.y + box.height / 2;
    assert.ok(Math.abs(middle(await searchBox.boundingBox()) - middle(await families.boundingBox())) < 3, 'One row: search and families');
    await searchBox.click();
    await page.keyboard.type('chair');
    assert.equal(await families.isVisible(), false);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert.ok((await searchBox.boundingBox()).width < 40);
    assert.equal(await families.isVisible(), true);
    await choose('chair');
    await check('#anomalous-pose-panel');
    assert.ok((await loc('.anomalous-pose-grid').boundingBox()).height > 110, 'The grid stays usable above the bar');
    // Docked: two columns. The poses one list on the left, the chosen pose large on the right with its controls.
    const [one, two] = [await loc('.anomalous-pose-card').nth(0).boundingBox(), await loc('.anomalous-pose-card').nth(1).boundingBox()];
    assert.ok(Math.abs(one.x - two.x) < 2 && two.y >= one.y + one.height, 'One list, a pose a row');
    const list = await loc('.anomalous-pose-grid').boundingBox(), side = await bar.boundingBox();
    assert.ok(list.width <= 180, 'Docked pose list stays compact');
    assert.ok(side.x >= list.x + list.width - 1 && side.height > 300 && side.width > 300, 'The bar is a roomy column right of the list');
    assert.ok((await bar.locator('.anomalous-pose-use-thumb').boundingBox()).height > 150, 'The chosen pose large');
    assert.ok(Math.abs((await go.boundingBox()).width - (await bar.locator('.anomalous-pose-use-settings').boundingBox()).width) < 2, 'The button fills its row');
    // The list scans at a glance: family titles over All, a line saying what each pose is, the figure filling its tile.
    // The poses saved above come first, under 我的.
    const titles = await loc('#anomalous-pose-panel .anomalous-pose-group').allInnerTexts();
    assert.ok(/我的/.test(titles[0]) && titles.some(title => /站姿/.test(title)), 'Family titles: ' + titles.join(' / '));
    assert.equal(await card('relaxed').locator('.anomalous-pose-card-desc').isVisible(), true);
    assert.ok(await card('relaxed').locator('.anomalous-pose-body').count(), 'A person in each tile');
    // Editing borrows the whole page, remembered nowhere; a use gives the dock back with the canvas in sight.
    const saved = () => page.evaluate(() => [localStorage.getItem('anomalous_docked'), localStorage.getItem('anomalous_maximized')].join('/'));
    await button('改姿势').click();
    await stage.waitFor();
    await loc('#anomalous-container.anomalous-maximized:not(.anomalous-docked)').waitFor();
    assert.equal(await loc('#anomalous-rail').isVisible(), false, 'Rail stays folded while editing a pose');
    // While editing, the editor toolbar already has Back, so the header toggle peeks the nav rail and Esc closes only it.
    assert.match(await railToggle.getAttribute('class'), /is-rail-mode/);
    assert.equal(await railToggle.getAttribute('aria-expanded'), 'false');
    await railToggle.click();
    assert.equal(await loc('#anomalous-rail').isVisible(), true);
    assert.equal(await railToggle.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await loc('#anomalous-rail').isVisible(), false, 'Esc closes peeked rail without leaving editor');
    assert.equal(await stage.isVisible(), true);
    assert.equal(await saved(), 'true/false');
    await check('#anomalous-pose-panel');
    await button('镜像').click();
    await go.filter({hasText:'换成这个'}).waitFor();
    await go.click();
    await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
        n.widgets.find(w => w.name === 'image').value !== file),original.file);
    const docked = await nodes();
    assert.equal(docked.length,1);
    await stage.waitFor({state:'detached'});
    await loc('#anomalous-container.anomalous-docked:not(.anomalous-maximized)').waitFor();
    await card('chair').locator('.anomalous-pose-badge.is-draft').waitFor();
    await page.keyboard.press('Control+z');
    await page.waitForFunction(file => window.app.graph._nodes.some(n => n.type === 'LoadImage' &&
        n.widgets.find(w => w.name === 'image').value === file),original.file);
    assert.equal(await link(),wire);
    // The full-window button while editing puts the dock back too.
    await button('改姿势').click();
    await loc('#anomalous-container.anomalous-maximized').waitFor();
    await loc('#anomalous-max-btn').click();
    await loc('#anomalous-container.anomalous-docked:not(.anomalous-maximized)').waitFor();
    await button('返回').click();
    await stage.waitFor({state:'detached'});
    assert.equal(await saved(), 'true/false');
    await card('chair').focus();
    await page.keyboard.press('Escape');
    await bar.filter({hasText:'挑一个姿势'}).waitFor();
    await drop(card('chair'),995,145,true);
    await page.waitForFunction(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage').length === 2);
    assert.equal((await nodes()).at(-1).file, docked[0].file);
    assert.equal(await loc('.anomalous-pose-grid').isVisible(),true);
    assert.equal(await listed(),true);
    assert.equal(await page.evaluate(() => window.poseRefreshes),0);
    await page.evaluate(() => window.restorePoseRefresh());
    await loc('#anomalous-dock-btn').click();
    assert.equal(await loc('#anomalous-rail').isVisible(), true, 'Wide pose browsing restores the nav rail');
    assert.equal(await railToggle.isDisabled(), true);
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
    await choose('user:legacy');
    await button('Adjust picture').click();
    await stage.locator('img').waitFor();
    assert.equal(await stage.locator('circle').count(),0);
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
    const file = picker.locator('input.anomalous-pose-file');
    const preview = page.locator('.is-pose-import');
    const title = picker.locator('.anomalous-pose-use-head .anomalous-pose-use-name');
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
    // Export sits in the bar's ⋯ menu, a floating menu that leaves the layout alone.
    const panel = await picker.locator('.anomalous-pose-use').boundingBox();
    await picker.getByRole('button',{name:'更多操作'}).click();
    await page.getByRole('menuitem',{name:'导出可编辑 JSON'}).waitFor();
    assert.deepEqual(await picker.locator('.anomalous-pose-use').boundingBox(), panel);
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
    assert.equal(await picker.locator('.anomalous-pose-use-thumb img').count(),1);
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

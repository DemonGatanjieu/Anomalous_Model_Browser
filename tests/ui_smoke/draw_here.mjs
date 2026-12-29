/** Home's box in ComfyUI's real page: a draft taken from the library, the words, and the run they make on AMB's own examples,
 * wired after the draft where the picture begins, the open canvas left alone; then the picture under the box. No model runs:
 * the queue answers here. Only inside tools/ui_smoke.mjs, after drafts.mjs, whose drafts it uses. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const example = name => JSON.parse(readFileSync(new URL(`../../api/examples/${name}.json`, import.meta.url), 'utf8')).workflow;
/** `workflow` with `file` in its checkpoint loader, when a file is named. */
const loading = (workflow, file) => {
    if (file) workflow.nodes.find(node => node.type === 'CheckpointLoaderSimple').widgets_values[0] = file;
    return workflow;
};
const MODEL = { value: 'smoke.safetensors', base: 'Illustrious', family: 'SDXL' };

export async function exerciseDrawHere(page, { check }, origin) {
    const loc = selector => page.locator(selector);
    const go = loc('#anomalous-home-panel .anomalous-draw-go'), say = loc('#anomalous-home-panel .anomalous-draw-say');
    let use = '', queued = null, history = {}, checkpoint = '';
    await page.route('**/anomalous/draw_here*', route => route.fulfill({ json: new URL(route.request().url()).searchParams.has('model')
        ? { name: use, workflow: loading(example(use), checkpoint) } : { models: [MODEL] } }));
    await page.route('**/api/prompt', (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        queued = route.request().postDataJSON();
        return route.fulfill({ json: { prompt_id: 'smoke-draw', number: 1, node_errors: {} } });
    });
    await page.route('**/history/smoke-draw', route => route.fulfill({ json: history }));
    const onCanvas = () => page.evaluate(() => JSON.stringify(window.app.graph.serialize().nodes));

    // From Home's shelf to the newest draft in the library, and from there into the box.
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'home' }));
    const shelf = kind => loc(`.anomalous-shelf-tile[data-kind="${kind}"]`);
    const [newest] = (await (await page.request.get(origin + '/anomalous/shelf')).json()).controls.items;
    await shelf('controls').locator(`.anomalous-shelf-cover:first-child img[src*="${encodeURIComponent(newest.id)}"]`).waitFor(); // not what an earlier visit saw
    assert.ok(Number(await shelf('controls').locator('.anomalous-shelf-count').innerText()) > 0);
    assert.match(await shelf('cast').innerText(), /挑张图、起个名字/, 'with none yet: how the first comes in');
    // Every tile's page has the way back to Home in its header, to where Home was scrolled; opened from the rail it has none.
    const back = loc('#anomalous-page-back'), home = loc('#anomalous-home-panel');
    for (const kind of ['words', 'models', 'cast', 'workflows', 'pictures', 'controls']) {
        await shelf(kind).locator('.anomalous-shelf-open').scrollIntoViewIfNeeded();
        const at = await home.evaluate(node => node.scrollTop);
        await shelf(kind).locator('.anomalous-shelf-open').click();
        assert.equal((await back.innerText()).trim(), '主页', kind);
        assert.equal(await loc('#anomalous-list-toggle').isVisible(), kind === 'models', 'no greyed button beside it');
        await back.click();
        await home.waitFor();
        assert.equal(await back.isVisible(), false);
        await loc('.anomalous-activity-list.is-compact > *').first().waitFor(); // what comes last
        assert.equal(await home.evaluate(node => node.scrollTop), at, kind);
    }
    await loc('#anomalous-rail [data-page="models"]').first().click();
    assert.equal(await back.isVisible(), false);
    await loc('#anomalous-rail [data-page="home"]').first().click();
    await shelf('controls').locator('.anomalous-shelf-open').click();
    assert.match(newest.id, /^draft:/);
    await loc('.anomalous-control-tabs [data-kind="draft"][aria-selected="true"]').waitFor(); // on it, and chosen
    await loc('.anomalous-pose-use-draw').click();
    await loc('#anomalous-home-panel .anomalous-draw-draft > img').waitFor();
    await check('#anomalous-home-panel');
    await loc('#anomalous-home-panel .anomalous-draw-draft-out').click();
    assert.equal(await loc('#anomalous-home-panel .anomalous-draw-draft > img').count(), 0);

    // In the box: the library's drafts to choose from.
    await loc('#anomalous-home-panel .anomalous-draw-words').fill('a girl under a tree');
    await loc('#anomalous-home-panel .anomalous-draw-draft').click();
    await check('.anomalous-draft-pick');
    await loc('.anomalous-draft-pick-card').first().click();
    await loc('.anomalous-draft-pick').waitFor({ state: 'detached' });
    const before = await onCanvas();
    for (use of ['text_to_picture', 'text_to_picture_anima', 'text_to_picture_moss', 'two_pass_anima']) {
        queued = null;
        await go.click();
        await page.waitForFunction(() => document.querySelector('#anomalous-home-panel .anomalous-draw-go.is-stop'));
        await page.waitForFunction(() => !/正在准备/.test(document.querySelector('#anomalous-home-panel .anomalous-draw-say').textContent));
        assert.ok(queued, await say.innerText());
        const of = type => Object.entries(queued.prompt).filter(([, node]) => node.class_type === type);
        const [[picture, load]] = of('LoadImage'), [[encoded, encode]] = of('VAEEncode');
        assert.match(load.inputs.image, /^amb_draft_/);
        assert.equal(encode.inputs.pixels[0], picture);
        const passes = of('KSampler').map(([, node]) => node.inputs);
        assert.deepEqual(passes.filter(run => run.latent_image[0] === encoded).map(run => run.denoise), [0.6], use + ': the first pass alone paints over it');
        assert.ok(of('CLIPTextEncode').some(([, node]) => node.inputs.text === 'a girl under a tree'));
        assert.ok(queued.extra_data.extra_pnginfo.workflow.nodes.some(node => node.type === 'LoadImage'), 'the picture carries the whole workflow');
        if (use !== 'two_pass_anima') {
            await go.click(); // Stop
            await page.waitForFunction(() => !document.querySelector('#anomalous-home-panel .anomalous-draw-go.is-stop'));
        }
    }
    assert.equal(await onCanvas(), before, 'the open canvas is left as it was');
    history = { 'smoke-draw': { status: { status_str: 'success' }, outputs: { 9: { images: [{ filename: 'amb-smoke.png', subfolder: '', type: 'output' }] } } } };
    await page.evaluate(() => window.app.api.dispatchCustomEvent('execution_success', { prompt_id: 'smoke-draw' }));
    await loc('#anomalous-home-panel .anomalous-draw-picture').waitFor();
    assert.equal(await loc('#anomalous-home-panel .anomalous-draw-next .anomalous-draw-small').count(), 3);
    await check('#anomalous-home-panel');
    await loc('#anomalous-home-panel .anomalous-draw-draft-out').click();
    // A pose goes the same way, changes and all: wired with a control model of the model's base, the picture in its shape.
    const pose = loc('.anomalous-pose-pick[data-id="wave"]'), library = () => page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'poses' }));
    const panel = loc('#anomalous-pose-panel');
    await library();
    await loc('.anomalous-control-tabs [data-kind="pose"]').click();
    await pose.click();
    await panel.getByRole('button', { name: '改姿势', exact: true }).click();
    // A change made to it by a route before this one is still there: from the original, then mirrored.
    if (await panel.getByRole('button', { name: '复原', exact: true }).isEnabled()) await panel.getByRole('button', { name: '复原', exact: true }).click();
    await panel.getByRole('button', { name: '镜像', exact: true }).click();
    await loc('.anomalous-pose-use-draw').click();
    await loc('#anomalous-home-panel .anomalous-draw-draft .anomalous-pose-body').waitFor(); // the figure itself, as it was changed
    await check('#anomalous-home-panel');
    [use, checkpoint, queued] = ['text_to_picture', 'alpha.safetensors', null];
    await go.click();
    await page.waitForFunction(() => document.querySelector('#anomalous-home-panel .anomalous-draw-go.is-stop') && !/正在准备/.test(document.querySelector('#anomalous-home-panel .anomalous-draw-say').textContent));
    assert.ok(queued, await say.innerText());
    const made = type => Object.entries(queued.prompt).filter(([, node]) => node.class_type === type);
    const [[steer, control]] = made('ControlNetApplyAdvanced'), [[drawnPose, load]] = made('LoadImage');
    assert.match(load.inputs.image, /^amb_pose_/);
    assert.equal(control.inputs.image[0], drawnPose);
    assert.deepEqual(made('KSampler').map(([, node]) => [node.inputs.positive[0], node.inputs.negative[0], node.inputs.denoise]), [[steer, steer, 1]]);
    const [[, { inputs: size }]] = made('EmptyLatentImage');
    assert.ok(size.height > size.width * 1.2, 'as tall as the pose, not square');
    await go.click(); // Stop
    await page.waitForFunction(() => !document.querySelector('#anomalous-home-panel .anomalous-draw-go.is-stop'));
    // With no control model for the base, Home says so and where to get one.
    await page.evaluate(() => {
        const ask = window.fetch;
        window.fetch = function (route, ...rest) {
            if (!String(route).includes('/poses/block')) return ask.call(this, route, ...rest);
            window.fetch = ask; // refused once, on the page: a refusal over the wire is counted as a fault of the run
            return Promise.resolve(new Response(JSON.stringify({ error: 'none', reason: 'missing_model', family: 'SDXL' }), { status: 409 }));
        };
    });
    await go.click();
    await say.filter({ hasText: '要先给 SDXL 装一个控制模型' }).waitFor();
    await say.getByRole('button', { name: '获取控制模型' }).click();
    await loc('.anomalous-ai-connect-dialog').filter({ hasText: '姿势控制模型' }).waitFor();
    await page.keyboard.press('Escape');
    // Its tile goes back to it in the library, still changed.
    await loc('#anomalous-home-panel .anomalous-draw-draft').click();
    await pose.locator('.anomalous-pose-badge.is-draft').waitFor();
    assert.equal(await pose.getAttribute('aria-pressed'), 'true');
    await panel.getByRole('button', { name: '改姿势', exact: true }).click();
    await panel.getByRole('button', { name: '撤销', exact: true }).click();
    await panel.getByRole('button', { name: '返回', exact: true }).click();
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'home' }));
    await loc('#anomalous-home-panel .anomalous-draw-draft-out').click();
    // The library as the next route expects it: on its poses.
    await library();
    await loc('.anomalous-control-tabs [data-kind="pose"]').click();
    await loc('#anomalous-home-btn').click();
    await loc('#anomalous-close').click();
    for (const path of ['**/anomalous/draw_here*', '**/api/prompt', '**/history/smoke-draw']) await page.unroute(path);
}

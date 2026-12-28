// A workflow's missing models on its details page (ui_recipe_models.js): the bar says how many and leads to them, they stand
// first and marked, the very same file under another name goes in with one press, and a covered preview this small has only a
// small eye (ui_visibility.js), its reason in the eye's tooltip.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const NAME = '冒烟 · 缺模型';

export async function exerciseMissingModel(page, { openPage, check, toast, back }, plugin) {
    const loc = selector => page.locator(selector);
    const bytes = await fs.readFile(path.join(plugin, '../../models/diffusion_models/gamma.safetensors')); // pose_wiring.mjs puts it there
    const flow = {
        nodes: [['VAELoader', ['qwen_image.safetensors']], ['VAELoader', ['never.safetensors']], ['UNETLoader', ['gone.safetensors', 'default']]]
            .map(([type, widgets_values], at) => ({ id: at + 1, type, widgets_values, pos: [at * 320, 0], size: [300, 80], flags: {}, order: at, mode: 0, inputs: [], outputs: [], properties: {} })),
        links: [], groups: [], config: {}, version: 0.4, last_node_id: 3, last_link_id: 0,
        extra: { anomalous_hashes: { '3_gone.safetensors': { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length } } },
    };
    const text = JSON.stringify(flow);
    const file = `workflows/${NAME}.json`;
    await page.evaluate(async ([to, body]) => { await (await import('/scripts/api.js')).api.storeUserData(to, body, { stringify: false }); }, [file, text]);
    await openPage();
    await loc('.anomalous-wf-card.is-comfy').filter({ hasText: NAME }).click();
    const detail = loc('.anomalous-recipe-detail-view');
    const rows = detail.locator('.anomalous-recipe-model-reference');
    await detail.locator('.anomalous-rv-mode').filter({ hasText: '参数' }).click();
    await detail.locator('button.anomalous-wfd-status').filter({ hasText: '缺 2 个模型 · 本机找到 1 个可换的' }).click();
    await detail.locator('.anomalous-recipe-model-reference.is-fixable.is-pointed').waitFor();
    await detail.locator('.anomalous-wfd-fold-note').filter({ hasText: '缺 2 个：never、gone' }).waitFor();
    const said = await rows.allInnerTexts();
    assert.match(said[0], /缺\s*never[\s\S]*本机没找到\s*换一个/, JSON.stringify(said));
    assert.match(said[1], /缺\s*gone[\s\S]*本机找到\s*gamma\s*指纹一致 · 同一个文件\s*换上它/, JSON.stringify(said));
    assert.doesNotMatch(said[2], /缺/, 'the one here comes last');

    const eyes = '/extensions/Anomalous_Model_Browser/modules/ui_visibility.js';
    const before = await page.evaluate(async (from) => {
        const view = await import(from);
        const was = view.visibility();
        view.setVisibility('blur', false);
        const picture = document.createElement('img');
        picture.dataset.ambRating = 'sensitive';
        picture.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        document.querySelector('.anomalous-recipe-model-preview').replaceChildren(picture);
        return was;
    }, eyes);
    const eye = rows.first().locator('button.amb-mask-control');
    await eye.hover();
    assert.deepEqual([await eye.getAttribute('title'), (await eye.boundingBox()).width <= 30, await rows.first().locator('.amb-mask-why').count()], ['敏感', true, 0]);
    await check('.anomalous-recipe-detail-view');
    await page.evaluate(async ([from, was]) => (await import(from)).setVisibility(was, false), [eyes, before]);

    await rows.nth(1).getByRole('button', { name: '换上它' }).click();
    await toast('已换上并存进工作流');
    await detail.locator('.anomalous-wfd-status').filter({ hasText: /^缺 1 个模型$/ }).waitFor();
    const now = await page.evaluate(async (at) => {
        const { recipeDetailFilename: card } = window.anomalousBrowserInstance;
        const { data } = await fetch(`/anomalous/recipe_full?filename=${encodeURIComponent(card)}`).then(response => response.json());
        return [data.workflow.nodes[2].widgets_values[0], await (await (await import('/scripts/api.js')).api.getUserData(at)).text()];
    }, file);
    assert.deepEqual(now, ['gamma.safetensors', text], 'in the card; ComfyUI\'s file is as it was');

    // the version before the fix: said to be the older one, and nothing to put back when only its file is gone
    await detail.locator('.anomalous-rv-mode').filter({ hasText: '版本' }).click();
    const older = detail.locator('.anomalous-ver-card').nth(1);
    await older.filter({ hasText: '修模型之前的样子' }).locator('.anomalous-ver-pick:not(:disabled)').click();
    await older.filter({ hasText: '和现在一样，只是那时的模型文件已经不在了，留着现在的就好。' }).waitFor();
    assert.equal(await older.locator('.anomalous-ver-button').count(), 0);
    await detail.locator('.anomalous-wfd-status.is-old').filter({ hasText: '你点开的旧版：缺 2 个模型' }).waitFor();
    await detail.locator('.anomalous-wfd-primary').filter({ hasText: '打开这个旧版' }).waitFor();
    await check('.anomalous-recipe-detail-view');
    await back();
    const all = loc('.anomalous-wf-card').filter({ hasText: NAME });
    await loc('.anomalous-wf-card.is-comfy').filter({ hasText: NAME }).waitFor({ state: 'detached' });
    assert.equal(await all.count(), 1, 'mended in AMB, it is still one workflow');
    await all.locator('.anomalous-comfy-sketch').waitFor(); // no picture made with it yet
}

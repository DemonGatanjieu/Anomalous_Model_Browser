// 比一比 on a workflow's page as a person uses it (ui_workflow_compare.js): a workflow that runs without a model is changed in
// two places, four pictures are really made from one seed and stand side by side, two at a time finds the best one, and
// 用这一套 saves it back; a workflow of one set says how to come by another.
import assert from 'node:assert/strict';

const NAME = '冒烟 · 比一比';

/** Saves a workflow that needs no model: a plain picture, noise on it, kept. Its file. */
const seed = page => page.evaluate(async (name) => {
    const at = file => import(`/extensions/Anomalous_Model_Browser/modules/${file}`);
    const [{ captureRecipeDraft }, { persistRecipe }, { app }] = [await at('recipe_parser.js'), await at('recipe_save.js'), await import('/scripts/app.js')];
    const node = (id, type, values, inputs, outputs) => ({
        id, type, pos: [id * 260, 0], size: [220, 120], flags: {}, order: id, mode: 0, properties: {}, widgets_values: values,
        inputs: inputs.map(link => ({ name: type === 'SaveImage' ? 'images' : 'image', type: 'IMAGE', link })), outputs: outputs.map(link => ({ name: 'IMAGE', type: 'IMAGE', links: [link], slot_index: 0 })),
    });
    await app.loadGraphData({
        last_node_id: 3, last_link_id: 2, version: 0.4, config: {}, extra: {}, groups: [],
        nodes: [node(1, 'EmptyImage', [128, 160, 1, 4227264], [], [1]), node(2, 'ImageAddNoise', [7, 'fixed', 0.2], [1], [2]), node(3, 'SaveImage', ['smoke-compare'], [2], [])],
        links: [[1, 1, 0, 2, 0, 'IMAGE'], [2, 2, 0, 3, 0, 'IMAGE']],
    }, true, false);
    const { payload } = await persistRecipe(captureRecipeDraft(app.graph), { name, tags: [], notes: '', thumbnail: null, sourceImage: null });
    return payload.filename;
}, NAME);

export async function exerciseWorkflowCompare(page, { shell, check }) {
    const filename = await seed(page);
    const loc = selector => page.locator(selector);
    const tab = name => loc('.anomalous-rv-mode').filter({ hasText: name });
    const main = loc('.anomalous-cmp-tools .is-main');
    const column = name => loc('.anomalous-cmp-column').filter({ has: page.locator('.anomalous-cmp-name', { hasText: name }) });
    const saved = () => page.evaluate(async file => (await fetch(`/anomalous/recipe_full?filename=${encodeURIComponent(file)}`).then(response => response.json())).data.workflow.nodes
        .find(node => node.type === 'ImageAddNoise').widgets_values[2], filename);
    const type = async (name, value) => {
        await loc('.anomalous-wfd-value').filter({ hasText: name }).first().locator('.is-editable').click();
        await page.keyboard.type(value);
        await page.keyboard.press('Enter');
    };
    await shell();
    await page.evaluate((file) => { void window.anomalousBrowserInstance.openRecipeByFilename(file); }, filename);
    await tab('比一比').click();
    await loc('.anomalous-cmp-nothing').filter({ hasText: '只有一套数值' }).waitFor();
    await loc('.anomalous-cmp-nothing button').click();
    await type('强度', '0.6');
    await type('宽', '192');
    await loc('.anomalous-saveback.is-page .anomalous-saveback-btn').filter({ hasText: '比一比' }).click();
    assert.deepEqual(await loc('.anomalous-cmp-name').allInnerTexts().then(names => names.map(name => name.replace(/ .*/, ''))), ['默认参数', '只改分辨率', '只改', '几处都改']);
    await main.filter({ hasText: '开始跑 4 张' }).waitFor();
    assert.equal(await loc('.anomalous-cmp-cell img').count(), 0, 'nothing runs before it is pressed');
    await check('.anomalous-recipe-detail-view');
    await main.click();
    await page.waitForFunction(() => document.querySelectorAll('.anomalous-cmp-cell img').length === 4, null, { timeout: 30000 });
    await main.filter({ hasText: '两张两张比' }).waitFor();
    assert.match(await column('几处都改').innerText(), /192×160[\s\S]*强度 0\.6/);

    await loc('.anomalous-cmp-picture').nth(1).click();
    await loc('.anomalous-ai-board').waitFor();
    await page.keyboard.press('Escape');
    await loc('.anomalous-ai-board').waitFor({ state: 'detached' });
    assert.equal(await loc('.anomalous-cmp-board').count(), 1, 'Esc closes the big view alone');

    // the picture of the changed noise alone, by its column: which of the four is done first differs from run to run
    const best = await loc('.anomalous-cmp-column').nth(2).locator('.anomalous-cmp-cell img').evaluate(img => new URL(img.src).searchParams.get('filename'));
    await main.click();
    await loc('.anomalous-cmp-blind').waitFor();
    assert.doesNotMatch(await loc('.anomalous-cmp-blind').innerText(), /默认参数|只改|强度/, 'which is which is not said');
    await check('.anomalous-recipe-detail-view');
    // six pairs; that picture is the better one each time, told by its file as an eye would
    for (let pair = 0; pair < 6; pair += 1) {
        const files = await loc('.anomalous-cmp-pair img').evaluateAll(all => all.map(img => new URL(img.src).searchParams.get('filename')));
        const side = files.indexOf(best);
        await page.keyboard.press(['ArrowDown', 'ArrowLeft', 'ArrowRight'][side + 1]);
    }
    const winner = loc('.anomalous-cmp-place.is-winner');
    await winner.filter({ hasText: /只改 [\s\S]*强度 0\.6[\s\S]*比了 3 次，选了它 3 次/ }).waitFor();
    await check('.anomalous-recipe-detail-view');
    await winner.locator('.anomalous-saveback-btn').filter({ hasText: '用这一套' }).click();
    await loc('.anomalous-wfd-value').filter({ hasText: '强度' }).filter({ hasText: '0.6' }).waitFor();
    assert.equal(await saved(), 0.6);
    assert.equal(await loc('.anomalous-saveback.is-page').isVisible(), false, 'nothing is left to save');
    await tab('比一比').click();
    await loc('.anomalous-cmp-nothing').waitFor();
}

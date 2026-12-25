// A saved workflow's page as a person uses it (ui_recipe_detail.js): 阅读 with its presets, a press on a preset shows
// the page by it and Open puts it on the canvas with its values; 参数 says what it changes and lists the values.
import assert from 'node:assert/strict';

const NAME = '冒烟 · 两套参数';

/** Saves a small workflow and a preset of it (another size, fewer steps) the way the page does; returns the workflow's file. */
const seed = page => page.evaluate(async (name) => {
    const at = file => import(`/extensions/Anomalous_Model_Browser/modules/${file}`);
    const [{ captureRecipeDraft }, { persistRecipe }, { app }] = [await at('recipe_parser.js'), await at('recipe_save.js'), await import('/scripts/app.js')];
    const node = (id, type, values, inputs = [], outputs = []) => ({
        id, type, pos: [id * 260, 0], size: [220, 120], flags: {}, order: id, mode: 0, properties: {}, widgets_values: values,
        inputs: inputs.map(([input, kind, link]) => ({ name: input, type: kind, link })), outputs: outputs.map(([kind, links]) => ({ name: kind, type: kind, links, slot_index: 0 })),
    });
    const flow = (size, steps) => ({
        last_node_id: 7, last_link_id: 9, version: 0.4, config: {}, extra: {}, groups: [],
        nodes: [
            node(1, 'CheckpointLoaderSimple', ['smoke.safetensors'], [], [['MODEL', [1]], ['CLIP', [2, 3]], ['VAE', [8]]]),
            node(2, 'CLIPTextEncode', ['a fennec girl by a lake'], [['clip', 'CLIP', 2]], [['CONDITIONING', [4]]]),
            node(3, 'CLIPTextEncode', ['blurry'], [['clip', 'CLIP', 3]], [['CONDITIONING', [5]]]),
            node(4, 'EmptyLatentImage', [...size, 1], [], [['LATENT', [6]]]),
            node(5, 'KSampler', [7, 'fixed', steps, 4.5, 'euler', 'normal', 1], [['model', 'MODEL', 1], ['positive', 'CONDITIONING', 4], ['negative', 'CONDITIONING', 5], ['latent_image', 'LATENT', 6]], [['LATENT', [7]]]),
            node(6, 'VAEDecode', [], [['samples', 'LATENT', 7], ['vae', 'VAE', 8]], [['IMAGE', [9]]]),
            node(7, 'SaveImage', ['smoke'], [['images', 'IMAGE', 9]]),
        ],
        links: [[1, 1, 0, 5, 0, 'MODEL'], [2, 1, 1, 2, 0, 'CLIP'], [3, 1, 1, 3, 0, 'CLIP'], [4, 2, 0, 5, 1, 'CONDITIONING'], [5, 3, 0, 5, 2, 'CONDITIONING'],
            [6, 4, 0, 5, 3, 'LATENT'], [7, 5, 0, 6, 0, 'LATENT'], [8, 1, 2, 6, 1, 'VAE'], [9, 6, 0, 7, 0, 'IMAGE']],
    });
    const draft = async (...values) => { await app.loadGraphData(flow(...values), true, false); return captureRecipeDraft(app.graph); };
    const own = await draft([832, 1216], 30);
    const { payload } = await persistRecipe(own, { name, tags: [], notes: '冒烟用的工作流', thumbnail: null, sourceImage: null });
    const set = await draft([1344, 768], 12);
    const saved = await fetch('/anomalous/save_parameter', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '横图', tags: [], notes: '', params: set.metadata, workflow: set.workflow, recipe_filename: payload.filename }),
    });
    if (!saved.ok) throw new Error(`preset not saved: ${saved.status}`);
    return payload.filename;
}, NAME);

/** The size and steps on the canvas now. */
const onCanvas = page => page.evaluate(() => {
    const value = (type, name) => window.app.graph._nodes.find(node => node.type === type)?.widgets.find(widget => widget.name === name)?.value;
    return [value('EmptyLatentImage', 'width'), value('EmptyLatentImage', 'height'), value('KSampler', 'steps')];
});

export async function exerciseWorkflowPage(page, { shell, check }) {
    const filename = await seed(page);
    const loc = selector => page.locator(selector);
    const tab = name => loc('.anomalous-rv-mode').filter({ hasText: name });
    const openButton = loc('.anomalous-recipe-detail-view .anomalous-wfd-primary'); // the Combos page's bar has one too
    const preset = loc('.anomalous-wfd-preset').filter({ hasText: '横图' });
    const open = async () => {
        await shell();
        await page.evaluate((file) => { void window.anomalousBrowserInstance.openRecipeByFilename(file); }, filename);
        await tab('阅读').click();
        await loc('.anomalous-rv.is-page').waitFor();
    };
    await open();
    assert.match(await preset.innerText(), /1344×768[\s\S]*步数 12/, 'a preset says in words what it changes');
    const prompts = loc('.anomalous-rv-prompt-text');
    assert.deepEqual(await prompts.allInnerTexts(), ['a fennec girl by a lake', 'blurry'], '阅读 has the prompts');
    await check('.anomalous-recipe-detail-view');

    await preset.click();
    await loc('.anomalous-rv-param-value.is-changed').filter({ hasText: '12' }).waitFor();
    await loc('.anomalous-wfd-side').filter({ hasText: '这个预设还没出过图' }).waitFor(); // no picture of other values stands in for it
    await tab('参数').click();
    assert.match(await loc('.anomalous-wfd-changes').innerText(), /832×1216\s*1344×768/, '参数 says it in full, from what to what');
    assert.equal(await preset.getAttribute('aria-pressed'), 'true', 'the preset stays chosen on the other page');
    const value = name => loc('.anomalous-wfd-value').filter({ hasText: name }).first();
    assert.match(await value('步数').innerText(), /步数[\s\S]*12[\s\S]*30/, 'a changed value beside the own one');
    await value('步数').hover();
    await value('步数').locator('.anomalous-wfd-focus-star').click();
    await loc('.anomalous-wfd-focus-tile').filter({ hasText: '步数' }).waitFor();
    const roles = loc('.anomalous-wfd-prompt-role');
    await roles.nth(1).selectOption('ignored');
    await page.waitForFunction(() => document.querySelectorAll('.anomalous-wfd-prompt-role')[1]?.value === 'ignored' && !document.querySelectorAll('.anomalous-wfd-prompt-role')[1].disabled);
    await tab('阅读').click();
    await loc('.anomalous-rv-prompt-text').first().waitFor();
    assert.deepEqual(await prompts.allInnerTexts(), ['a fennec girl by a lake'], 'a prompt set aside is not read as the negative one');
    await tab('参数').click();
    await loc('.anomalous-wfd-flow-box.is-stage').click();
    await loc('.anomalous-wfd-pick').waitFor();
    await check('.anomalous-recipe-detail-view');

    await openButton.filter({ hasText: '横图' }).click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    assert.deepEqual(await onCanvas(page), [1344, 768, 12], 'Open puts the preset on the canvas');
    await open();
    await openButton.click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    assert.deepEqual(await onCanvas(page), [832, 1216, 30], 'without a preset, the values it was saved with');
}

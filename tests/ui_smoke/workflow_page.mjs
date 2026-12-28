// A saved workflow's page as a person uses it (ui_recipe_detail.js): 阅读 with its presets, a press on a preset shows
// the page by it and Open puts it on the canvas with its values; a value changed there brings the bar that saves it
// back (ui_canvas_save_back.js); 参数 says what it changes and lists the values; 版本 says what each save changed, opens an old one as it was and puts it back.
import assert from 'node:assert/strict';

export { exerciseComboCards } from './combo_cards.mjs'; // the page's other tab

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

/** Saves the card again with fewer steps, another word and one node more, as an update from the canvas does. */
const change = (page, filename) => page.evaluate(async (file) => {
    const { captureRecipeDraft } = await import('/extensions/Anomalous_Model_Browser/modules/recipe_parser.js');
    const { app } = await import('/scripts/app.js');
    const { data } = await fetch(`/anomalous/recipe_full?filename=${encodeURIComponent(file)}`).then(response => response.json());
    const workflow = structuredClone(data.workflow);
    const of = type => workflow.nodes.find(node => node.type === type);
    of('KSampler').widgets_values[2] = 18;
    of('CLIPTextEncode').widgets_values[0] = 'a fennec girl by a river';
    workflow.nodes.push({ id: 8, type: 'ImageScaleBy', pos: [2100, 0], size: [220, 90], flags: {}, order: 8, mode: 0, properties: {}, widgets_values: ['lanczos', 2],
        inputs: [{ name: 'image', type: 'IMAGE', link: null }], outputs: [{ name: 'IMAGE', type: 'IMAGE', links: [], slot_index: 0 }] });
    workflow.last_node_id = 8;
    await app.loadGraphData(workflow, true, false);
    const draft = captureRecipeDraft(app.graph);
    const saved = await fetch('/anomalous/update_recipe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: file, ...data, params: draft.metadata, workflow: draft.workflow }),
    });
    if (!saved.ok) throw new Error(`card not updated: ${saved.status}`);
}, filename);

/** The size and steps on the canvas now. */
const onCanvas = page => page.evaluate(() => {
    const value = (type, name) => window.app.graph._nodes.find(node => node.type === type)?.widgets.find(widget => widget.name === name)?.value;
    return [value('EmptyLatentImage', 'width'), value('EmptyLatentImage', 'height'), value('KSampler', 'steps')];
});

/** Steps changed on the canvas as a hand does it: the box, then the mouse button let go. */
const setSteps = (page, steps) => page.evaluate((value) => {
    window.app.graph._nodes.find(node => node.type === 'KSampler').widgets.find(widget => widget.name === 'steps').value = value;
    const tracker = window.app.extensionManager.workflow.activeWorkflow.changeTracker;
    if (tracker.captureCanvasState) tracker.captureCanvasState();
    else tracker.checkState();
}, steps);

/** The canvas opened with the preset 横图: a change brings the bar, taken back it goes; saved back into the preset; saved as one more; dropped. */
async function saveBack(page, { filename, check }) {
    const bar = page.locator('.anomalous-saveback');
    const press = words => bar.locator('.anomalous-saveback-btn').filter({ hasText: words }).click();
    const presets = () => page.evaluate(async file => (await fetch(`/anomalous/parameters?recipe_filename=${file}`).then(response => response.json())).notebooks
        .map(set => [set.name, set.data.workflow.nodes.find(node => node.type === 'KSampler').widgets_values[2]]).sort(), filename);
    assert.equal(await bar.count(), 0, 'nothing changed, no bar');
    await setSteps(page, 15);
    await bar.filter({ hasText: /横图[\s\S]*改了 1 处：步数/ }).waitFor();
    await bar.locator('.anomalous-saveback-what').click();
    assert.match(await bar.locator('.anomalous-saveback-list').innerText(), /步数\s*12\s*15/);
    await check('.anomalous-saveback');
    await press('退回这一处');
    await bar.waitFor({ state: 'detached' });
    assert.deepEqual(await onCanvas(page), [1344, 768, 12]);
    await setSteps(page, 15);
    await press('存回去');
    await bar.waitFor({ state: 'detached' });
    assert.deepEqual(await presets(), [[NAME, 30], ['横图', 15]], 'saved into the preset, the workflow\'s own values left');
    await setSteps(page, 16);
    await press('多存一套预设');
    await bar.waitFor({ state: 'detached' });
    assert.deepEqual(await presets(), [[`${NAME} 2`, 16], [NAME, 30], ['横图', 15]]);
    await setSteps(page, 17);
    await press('不要了');
    await page.locator('.anomalous-dialog-overlay .anomalous-btn-danger').click();
    await bar.waitFor({ state: 'detached' });
    assert.deepEqual(await onCanvas(page), [1344, 768, 16], 'back at the preset it was last saved as');
    // the rest of the walk goes on with the one preset at its first values
    await setSteps(page, 12);
    await page.evaluate(async ({ file, name }) => {
        const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const { notebooks } = await fetch(`/anomalous/parameters?recipe_filename=${file}`).then(response => response.json());
        const of = wanted => notebooks.find(set => set.name === wanted);
        const { workflow, params } = of('横图').data;
        workflow.nodes.find(node => node.type === 'KSampler').widgets_values[2] = 12;
        await post('/anomalous/update_parameter', { filename: of('横图').filename, workflow, params });
        await post('/anomalous/delete_parameter', { filename: of(`${name} 2`).filename });
    }, { file: filename, name: NAME });
}

/** On 参数 with 横图 shown: a value changed where it stands brings the bar, Esc changes nothing, unsaved changes outlive the page, a run that cannot be says why, one is dropped and asked back, and saved into the preset. */
async function changeOnPage(page, { filename, reopen, check }) {
    const bar = page.locator('.anomalous-saveback.is-page');
    const steps = page.locator('.anomalous-wfd-value').filter({ hasText: '步数' }).first();
    const press = words => bar.locator('.anomalous-saveback-btn').filter({ hasText: words }).click();
    const type = async (value, key = 'Enter') => {
        await steps.locator('.is-editable').click();
        await page.keyboard.type(value);
        await page.keyboard.press(key);
    };
    const kept = () => page.evaluate(async file => (await fetch(`/anomalous/parameters?recipe_filename=${file}`).then(response => response.json())).notebooks
        .find(set => set.name === '横图').data.workflow.nodes.find(node => node.type === 'KSampler').widgets_values[2], filename);
    await type('99', 'Escape');
    assert.equal(await bar.isVisible(), false, 'Esc: nothing changed, no bar');
    await type('14');
    await bar.filter({ hasText: /横图[\s\S]*改了 1 处：步数/ }).waitFor();
    assert.match(await steps.innerText(), /14[\s\S]*30/);
    assert.equal(await kept(), 12, 'nothing is written before a button is pressed');
    await reopen();
    await bar.filter({ hasText: '改了 1 处' }).waitFor();
    await press('跑一张看看');
    await bar.locator('.anomalous-saveback-problem').waitFor(); // the walk's ComfyUI has no models
    await check('.anomalous-recipe-detail-view');
    await press('不要了');
    await bar.waitFor({ state: 'hidden' });
    await page.locator('.anomalous-mixer-toast-action').click();
    await bar.waitFor();
    await press('存回去');
    await bar.waitFor({ state: 'hidden' });
    assert.equal(await kept(), 14);
    await type('12');
    await press('存回去');
    await bar.waitFor({ state: 'hidden' });
}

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

    await changeOnPage(page, { filename, check, reopen: async () => {
        await loc('.anomalous-recipe-detail-view .anomalous-wfd-back').click();
        await open();
        await preset.click();
        await tab('参数').click();
    } });

    await openButton.filter({ hasText: '横图' }).click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    assert.deepEqual(await onCanvas(page), [1344, 768, 12], 'Open puts the preset on the canvas');
    await saveBack(page, { filename, check });
    await open();
    await openButton.click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    assert.deepEqual(await onCanvas(page), [832, 1216, 30], 'without a preset, the values it was saved with');

    await change(page, filename);
    await open();
    await tab('版本').click();
    const card = loc('.anomalous-ver-card');
    await card.nth(0).filter({ hasText: '步数' }).waitFor();
    assert.match(await card.nth(0).innerText(), /现在[\s\S]*步数\s*30\s*18[\s\S]*lake[\s\S]*river[\s\S]*加了\s*\S/, 'what was changed then, in words');
    assert.match(await card.nth(1).innerText(), /^旧版 · [\s\S]*改之前的样子/);
    assert.equal(await loc('.anomalous-ver-button').count(), 0, 'nothing to put back while the present one is shown');
    await card.nth(1).locator('.anomalous-ver-pick').click();
    assert.match(await card.nth(1).innerText(), /换回这一版，会变这些：[\s\S]*步数\s*18\s*30[\s\S]*去掉了/);
    assert.deepEqual([await loc('.anomalous-wfd-side').count(), await loc('.anomalous-ver-cover').count()], [0, 0], 'no empty frames where nothing made a picture');
    await loc('.anomalous-wfd-status-text').filter({ hasText: '你点开的旧版：' }).waitFor();
    await check('.anomalous-recipe-detail-view');
    await openButton.filter({ hasText: '打开这个旧版' }).click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    assert.deepEqual(await onCanvas(page), [832, 1216, 30], 'an old version opens as it was');

    await open();
    await tab('版本').click();
    await card.nth(1).locator('.anomalous-ver-pick:not(:disabled)').click();
    assert.match(await card.nth(0).innerText(), /步数/, 'opening one changed nothing in the card');
    await loc('.anomalous-ver-button.is-main').click();
    await loc('.anomalous-dialog-overlay .anomalous-btn-primary').click();
    await card.nth(0).filter({ hasText: /换回了以前的一版[\s\S]*步数/ }).waitFor();
    await card.nth(2).filter({ hasText: '改之前的样子' }).waitFor();
    assert.match(await card.nth(0).innerText(), /步数\s*18\s*30/, 'put back, and the one before it kept');
}

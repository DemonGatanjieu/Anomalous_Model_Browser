/** The Characters page as a person uses it (ui_cast.js): a character made out of a gallery picture with nothing but a name, an
 * outfit added by its name, a trait and a reference picture, a combo of before brought over as a style, all of it drawn as one
 * picture with a few words more, and what was drawn kept; the words and models behind ⋯ as the picture had them. No model runs:
 * the queue answers here. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const example = JSON.parse(readFileSync(new URL('../../api/examples/text_to_picture.json', import.meta.url), 'utf8')).workflow;
example.nodes.find(node => node.type === 'CheckpointLoaderSimple').widgets_values[0] = 'alpha.safetensors';
const picture = structuredClone(example); // what the gallery's picture says it was made by
const sampler = picture.nodes.find(node => node.type === 'KSampler'), [, encoder] = picture.links.find(([id]) => id === sampler.inputs.find(input => input.name === 'positive').link);
picture.nodes.find(node => node.id === encoder).widgets_values[0] = 'test tag, rainy street, red hair, white dress';
const OLD = '走查 旧搭配', HER = '走查 红伞女孩';

export async function exerciseCast(page, { check }) {
    const loc = selector => page.locator(selector);
    const card = name => loc('.amb-cast-card').filter({ hasText: name });
    const row = name => loc('.amb-cast-row').filter({ has: page.locator('.amb-cast-row-name', { hasText: name }) });
    const post = (route, body) => page.evaluate(([to, json]) => fetch(to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }).then(answer => answer.ok), [route, body]);
    const saved = name => page.evaluate(async of => (await (await fetch('/anomalous/notebooks')).json()).notebooks.find(note => note.name === of)?.data, name);
    const until = async (test, why) => {
        for (let tries = 0; tries < 40; tries += 1) {
            if (test(await saved(HER) || {})) return;
            await page.waitForTimeout(100);
        }
        assert.fail(why);
    };
    const menu = label => loc('.anomalous-popup-menu').getByText(label, { exact: true });
    const lora = { type: 'loras', path_idx: 0, subfolder: '', filename: 'style.safetensors', strength: 0.65, clip: 0.4 };
    await post('/anomalous/save_notebook', { filename: `${OLD}.json`, name: OLD, data: { name: OLD, mainModel: null, baseModel: '', promptEn: 'ink wash', loras: [lora] } });
    let queued = null, history = {};
    const mocks = {
        '**/anomalous/draw_here*': route => route.fulfill({ json: new URL(route.request().url()).searchParams.has('model')
            ? { name: 'text_to_picture', workflow: example } : { models: [{ value: 'alpha.safetensors', base: 'Illustrious', family: 'SDXL' }] } }),
        '**/api/prompt': (route) => {
            if (route.request().method() !== 'POST') return route.continue();
            queued = route.request().postDataJSON();
            return route.fulfill({ json: { prompt_id: 'smoke-cards', number: 1, node_errors: {} } });
        },
        '**/anomalous/inspect_image_material': route => route.fulfill({ json: { workflow: picture, resolved_prompt_texts: {} } }),
        '**/history/smoke-cards': route => route.fulfill({ json: history }),
    };
    for (const [route, answer] of Object.entries(mocks)) await page.route(route, answer);


    // Nobody here yet: the page says how one comes about. A picture, a name, and the card is open.
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'cast' }));
    await loc('.amb-cast-none').waitFor();
    await check('.anomalous-combo-page:not([hidden])');
    await loc('.amb-cast-none .anomalous-draw-go').click();
    await loc('.is-cover-pick .anomalous-ai-pics-tile[data-id="amb-smoke.png"]').click();
    const make = loc('.is-cast-make');
    await make.locator('.amb-cast-make-said').filter({ hasText: '1 个特征' }).waitFor();
    assert.ok(await make.locator('.anomalous-draw-go').isDisabled(), 'a name is all it asks for');
    await make.locator('.amb-cast-make-name').fill(HER);
    await check('.is-cast-make');
    await make.locator('.anomalous-draw-go').click();
    await loc('.amb-cast-title .amb-combo-title-name').filter({ hasText: HER }).waitFor();
    const made = await saved(HER);
    assert.deepEqual([made.about, made.promptEn, made.outfits.map(item => item.words), made.cover_image.filename], ['character', 'red hair', ['white dress'], 'amb-smoke.png']);
    assert.match(made.cover_pic, /^[0-9a-f]{24}\.webp$/, 'a copy of its own, so the gallery can be cleared');
    assert.equal(await loc('.amb-cast-sheet').getByText(/LoRA|放到画布/).count(), 0, 'no more of models on her page than how many');

    // An outfit is a name; a trait is typed, or taken from what the picture said; a reference picture is only to look at.
    await row('服装').locator('.is-plus button').click();
    await make.locator('.amb-cast-make-name').fill('sailor uniform');
    await make.locator('.amb-cast-models > .amb-cast-add').click(); // a LoRA of its own
    await loc('.is-picker .anomalous-structure-model').first().click();
    await loc('.is-picker .anomalous-structure-model.is-current').waitFor();
    await page.keyboard.press('Escape');
    await make.locator('.amb-cast-model input').fill('0.7');
    await check('.is-cast-make');
    await make.locator('.anomalous-draw-go').click();
    await row('服装').locator('.is-picked').filter({ hasText: 'sailor uniform' }).waitFor();
    await loc('.amb-cast-trait-line .amb-cast-add').click();
    await loc('.amb-cast-trait-field').fill('freckles，red hair');
    await page.keyboard.press('Enter');
    await loc('.amb-cast-offer').filter({ hasText: 'test tag' }).click();
    assert.deepEqual(await loc('.amb-cast-trait > span').allInnerTexts(), ['red hair', 'freckles', 'test tag'], 'each once');
    await page.keyboard.press('Escape');
    await loc('.amb-cast-left .is-plus button').click();
    await loc('.is-cover-pick .anomalous-ai-pics-tile[data-id="amb-smoke.png"]').click();
    await loc('.is-cover-pick').getByText('收下了 1 张').waitFor();
    await page.keyboard.press('Escape');
    await until(data => data.outfits?.[1]?.loras?.[0]?.strength === 0.7, 'the outfit keeps its LoRA');
    await until(data => data.refs?.length === 1 && data.promptEn === 'red hair, freckles, test tag' && data.outfits.length === 2, 'every change saves itself');
    await check('.amb-cast-opened');

    // A combo of before goes to the Characters page as a style, nothing in it changed; there it can be chosen for her.
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'combos' }));
    const old = loc('.anomalous-combo-card').filter({ hasText: OLD });
    await old.waitFor();
    assert.equal(await loc('.anomalous-combo-card').filter({ hasText: HER }).count(), 0, 'she is not among the combos');
    await old.getByRole('button', { name: '更多' }).click();
    await menu('画风').click();
    await old.waitFor({ state: 'detached' });
    assert.deepEqual(await saved(OLD).then(data => [data.about, data.promptEn, data.loras[0].strength, data.loras[0].clip]), ['style', 'ink wash', 0.65, 0.4]);
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'cast' }));
    await loc('.anomalous-combo-kind-chip[data-kind="character"]').click();
    await check('.anomalous-combo-page:not([hidden])');
    await card(HER).locator('.amb-cast-card-open').click();
    await row('画风').locator('.amb-cast-tile').filter({ hasText: OLD }).locator('.amb-cast-tile-picture').click();
    await loc('.amb-cast-draw-what').filter({ hasText: `sailor uniform · ${OLD}` }).waitFor();

    // Drawn: she, in it, a few words more, in that style with its LoRA as strong as it was kept.
    await loc('.amb-cast-draw-words').fill('running');
    await page.waitForFunction(() => !document.querySelector('.amb-cast-draw .anomalous-draw-go').disabled);
    await loc('.amb-cast-draw .anomalous-draw-go').click();
    await page.waitForFunction(() => document.querySelector('.amb-cast-draw .is-stop') && !/正在准备/.test(document.querySelector('.amb-cast-draw .anomalous-draw-say').textContent));
    assert.ok(queued, await loc('.amb-cast-draw').innerText());
    const of = type => Object.values(queued.prompt).filter(node => node.class_type === type).map(node => node.inputs);
    assert.ok(of('CLIPTextEncode').some(({ text }) => text === 'red hair, freckles, test tag, sailor uniform, running, ink wash'), JSON.stringify(of('CLIPTextEncode')));
    const worn = (await saved(HER)).outfits[1].loras[0].filename;
    assert.deepEqual(of('LoraLoader').map(node => [node.lora_name, node.strength_model, node.strength_clip]), [['style.safetensors', 0.65, 0.4], ...(worn === 'style.safetensors' ? [] : [[worn, 0.7, 0.7]])]);
    history = { 'smoke-cards': { status: { status_str: 'success' }, outputs: { 9: { images: [{ filename: 'amb-smoke.png', subfolder: '', type: 'output' }] } } } };
    await page.evaluate(() => window.app.api.dispatchCustomEvent('execution_success', { prompt_id: 'smoke-cards' }));
    await loc('.amb-cast-fresh').getByRole('button', { name: '存下来…' }).click();
    await menu('存成一个动作').click();
    await make.locator('.amb-cast-make-name').fill('running');
    await make.locator('.anomalous-draw-go').click();
    await row('动作').locator('.is-picked').filter({ hasText: 'running' }).waitFor();
    await until(data => data.poses?.length === 1 && data.made?.length === 1, 'what was drawn is kept with her');
    await check('.amb-cast-opened');

    // Behind ⋯ her words and models, and back to her; the outfit goes by its pencil.
    await loc('.amb-cast-head').getByRole('button', { name: '更多' }).click();
    await menu('里面装了什么…').click();
    await loc('.anomalous-nb-editor:not([hidden])').waitFor();
    await loc('.anomalous-nb-back:visible').click();
    const outfit = row('服装').locator('.amb-cast-tile').filter({ hasText: 'sailor uniform' });
    await outfit.hover();
    await outfit.locator('.amb-cast-tile-edit').click();
    await make.getByRole('button', { name: '删掉' }).click();
    await outfit.waitFor({ state: 'detached' });
    await until(data => data.outfits.length === 1, 'gone from her card');

    await loc('.amb-cast-head .anomalous-wfd-back').click();
    await card(HER).waitFor();
    for (const name of [HER, OLD]) await post('/anomalous/delete_notebook', { filename: `${name}.json` });
    for (const [route, answer] of Object.entries(mocks)) await page.unroute(route, answer);
    await loc('#anomalous-close').click();
}

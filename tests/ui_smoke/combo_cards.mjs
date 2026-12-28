/** The Combos page as a person uses it (ui_combos.js, ui_combo_tray.js, ui_card_from_picture.js): a combo filed as a character,
 * a card made out of a gallery picture with the words ticked, the two picked and drawn as one picture with a few words more,
 * their LoRAs and strengths going along, then a note written on the opened card. No model runs: the queue answers here. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const example = JSON.parse(readFileSync(new URL('../../api/examples/text_to_picture.json', import.meta.url), 'utf8')).workflow;
example.nodes.find(node => node.type === 'CheckpointLoaderSimple').widgets_values[0] = 'alpha.safetensors';
const picture = structuredClone(example); // what the gallery's picture says it was made by
const sampler = picture.nodes.find(node => node.type === 'KSampler'), [, encoder] = picture.links.find(([id]) => id === sampler.inputs.find(input => input.name === 'positive').link);
picture.nodes.find(node => node.id === encoder).widgets_values[0] = 'test tag, rainy street, red hair';
const FILES = ['走查 红伞女孩', '走查 旧搭配'];

export async function exerciseComboCards(page, { check }) {
    const loc = selector => page.locator(selector);
    const card = name => loc('.anomalous-combo-card').filter({ hasText: name });
    const chip = kind => loc(`.anomalous-combo-kind-chip[data-kind="${kind}"]`);
    const tray = loc('.amb-combo-tray');
    const post = (route, body) => page.evaluate(([to, json]) => fetch(to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }).then(answer => answer.ok), [route, body]);
    const saved = () => page.evaluate(async () => (await (await fetch('/anomalous/notebooks')).json()).notebooks);
    const lora = { type: 'loras', path_idx: 0, subfolder: '', filename: 'style.safetensors', strength: 0.65, clip: 0.4 };
    for (const [name, data] of [[FILES[0], { promptEn: '1girl, red hair', loras: [lora], cover_image: { type: 'output', filename: 'amb-smoke.png', subfolder: '' } }], [FILES[1], { promptEn: 'a lake', loras: [] }]]) {
        await post('/anomalous/save_notebook', { filename: `${name}.json`, name, data: { name, mainModel: null, baseModel: '', ...data } });
    }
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

    // One never sorted stands under 其他, its button puts it on the canvas; sorted, it can be picked.
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'combos' }));
    await card(FILES[0]).waitFor();
    assert.equal(await card(FILES[0]).locator('.anomalous-combo-kind').innerText(), '归类');
    assert.equal(await card(FILES[0]).locator('.anomalous-asset-use').innerText(), '放到画布');
    await card(FILES[0]).locator('.anomalous-combo-kind').click();
    await loc('.anomalous-popup-menu').getByText('角色', { exact: true }).click();
    await card(FILES[0]).locator('.anomalous-asset-use').filter({ hasText: '选它' }).waitFor();
    assert.equal(await chip('character').locator('.anomalous-combo-kind-count').innerText(), '1');
    assert.ok(await tray.isHidden());

    // No scene card yet: the page says how one comes about, and a picture of the gallery makes it.
    await chip('scene').click();
    await loc('.anomalous-combo-empty').filter({ hasText: '还没有场景卡' }).waitFor();
    await check('.anomalous-combo-page');
    await loc('.anomalous-combo-empty').getByRole('button', { name: '从图里存卡' }).click();
    await loc('.is-cover-pick .anomalous-ai-pics-tile[data-id="amb-smoke.png"]').click();
    const make = loc('.is-card-make');
    await make.waitFor();
    assert.equal(await make.locator('[data-about="scene"]').getAttribute('aria-checked'), 'true', 'of the kind the page shows');
    const words = make.locator('.amb-card-word'), save = make.getByRole('button', { name: '存成卡片' });
    assert.deepEqual(await words.evaluateAll(chips => chips.map(chip => [chip.firstChild.textContent, chip.getAttribute('aria-pressed')])),
        [['test tag', 'false'], ['rainy street', 'true'], ['red hair', 'false']], 'what is surely of a scene is picked, the rest is the user\'s to say');
    await make.getByRole('button', { name: '全不选' }).click();
    for (const box of await make.locator('.amb-card-model input:checked').all()) await box.uncheck();
    assert.ok(await save.isDisabled(), 'nothing picked, nothing to save');
    await words.nth(1).click();
    await make.locator('.amb-card-name').fill('走查 场景');
    await check('.is-card-make');
    await save.click();
    await make.waitFor({ state: 'detached' });
    await card('走查 场景').waitFor();
    const scene = (await saved()).find(note => note.name === '走查 场景');
    assert.deepEqual([scene.data.about, scene.data.promptEn, scene.data.cover_image.filename], ['scene', 'rainy street', 'amb-smoke.png']);

    // Both into one picture, with a few words more between them.
    await card('走查 场景').locator('.anomalous-asset-use').click();
    await chip('all').click();
    await card(FILES[0]).locator('.anomalous-asset-use').click();
    await tray.locator('.amb-combo-tray-card').nth(1).waitFor();
    assert.deepEqual(await tray.locator('.amb-combo-tray-kind').allInnerTexts(), ['角色', '场景']);
    assert.equal(await loc('.anomalous-combo-card.is-picked').count(), 2);
    await tray.locator('.amb-combo-tray-words').fill('running');
    const go = tray.locator('.anomalous-draw-go');
    await page.waitForFunction(() => !document.querySelector('.amb-combo-tray .anomalous-draw-go').disabled);
    await go.click();
    await page.waitForFunction(() => document.querySelector('.amb-combo-tray .is-stop') && !/正在准备/.test(document.querySelector('.amb-combo-tray .anomalous-draw-say').textContent));
    assert.ok(queued, await tray.innerText());
    const of = type => Object.values(queued.prompt).filter(node => node.class_type === type).map(node => node.inputs);
    assert.ok(of('CLIPTextEncode').some(({ text }) => text === '1girl, red hair, running, rainy street'), JSON.stringify(of('CLIPTextEncode')));
    assert.deepEqual(of('LoraLoader').map(node => [node.lora_name, node.strength_model, node.strength_clip]), [['style.safetensors', 0.65, 0.4]], 'as strong as the card has it');
    history = { 'smoke-cards': { status: { status_str: 'success' }, outputs: { 9: { images: [{ filename: 'amb-smoke.png', subfolder: '', type: 'output' }] } } } };
    await page.evaluate(() => window.app.api.dispatchCustomEvent('execution_success', { prompt_id: 'smoke-cards' }));
    await tray.locator('.amb-combo-tray-picture > img').waitFor();
    await check('.anomalous-combo-page');

    // The opened card: its kind, its note, its LoRA's strength; the note stands on the card in the list.
    await card(FILES[0]).locator('.anomalous-combo-name').click();
    await loc('.amb-combo-about-kind[aria-checked="true"]').filter({ hasText: '角色' }).waitFor();
    assert.equal(await loc('.amb-combo-strength input').first().inputValue(), '0.65');
    await loc('.amb-combo-note').fill('红色短发，撑红伞');
    await check('.anomalous-nb-editor');
    await loc('.anomalous-nb-back').click();
    await card(FILES[0]).locator('.anomalous-combo-line').filter({ hasText: '红色短发，撑红伞' }).waitFor();
    const girl = (await saved()).find(note => note.name === FILES[0]).data;
    assert.deepEqual([girl.promptEn, girl.loras[0].strength, girl.loras[0].clip, girl.about], ['1girl, red hair', 0.65, 0.4, 'character'], 'the rest as it was');

    for (const left of [1, 0]) {
        await tray.locator('.amb-combo-tray-out').first().click();
        await page.waitForFunction(count => document.querySelectorAll('.anomalous-combo-card.is-picked').length === count, left);
    }
    await tray.waitFor({ state: 'hidden' });
    for (const note of (await saved()).filter(({ name }) => name.startsWith('走查 '))) await post('/anomalous/delete_notebook', { filename: note.filename });
    for (const [route, answer] of Object.entries(mocks)) await page.unroute(route, answer);
    await loc('#anomalous-close').click();
}

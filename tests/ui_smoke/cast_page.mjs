/** The Characters page as a person uses it (ui_cast.js): a character made out of a gallery picture with nothing but a name, who she
 * is written down, traits by word and as text, an outfit with a LoRA and a note, a pose bound to a skeleton of the library, a
 * reference; a combo of before brought over as a style; what an AI gets and what it answers; all of it drawn as one picture and
 * what was drawn kept; and a card for MOSS with no main model, drawn by a MOSS model. No model runs: the queue answers here. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const example = JSON.parse(readFileSync(new URL('../../api/examples/text_to_picture.json', import.meta.url), 'utf8')).workflow;
example.nodes.find(node => node.type === 'CheckpointLoaderSimple').widgets_values[0] = 'alpha.safetensors';
const moss = JSON.parse(readFileSync(new URL('../../api/examples/text_to_picture_moss.json', import.meta.url), 'utf8')).workflow;
const picture = structuredClone(example); // what the gallery's picture says it was made by
const sampler = picture.nodes.find(node => node.type === 'KSampler'), [, encoder] = picture.links.find(([id]) => id === sampler.inputs.find(input => input.name === 'positive').link);
picture.nodes.find(node => node.id === encoder).widgets_values[0] = 'test tag, rainy street, red hair, white dress';
const OLD = '走查 旧搭配', HER = '走查 红伞女孩', MOSSY = '走查 MOSS 女孩';

export async function exerciseCast(page, { check }) {
    const loc = selector => page.locator(selector);
    const card = name => loc('.amb-cast-card').filter({ hasText: name });
    const stage = name => loc('.amb-cast-tabs.is-stage .amb-cast-tab').filter({ hasText: name });
    const tile = name => loc('.amb-cast-tile').filter({ hasText: name });
    const side = name => loc('.amb-cast-side').filter({ has: page.locator('h3', { hasText: name }) });
    const window_ = loc('.anomalous-ai-connect-dialog');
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
            ? { name: 'text_to_picture', workflow: /moss/.test(route.request().url()) ? moss : example } : { models: [{ value: 'alpha.safetensors', base: 'Illustrious', family: 'SDXL' }, { value: 'moss.safetensors', base: 'MOSS Image', family: 'moss image' }] } }),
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
    // Everything about her is in sight, nothing folded away and no empty boxes.
    assert.deepEqual(await loc('.amb-cast-who .amb-cast-part-title').evaluateAll(nodes => nodes.map(node => node.firstChild.textContent)), ['1. 人物核心提示词', '2. 角色专属模型 & LoRA', '3. 剧场装配台']);
    assert.equal(await loc('.amb-cast-sheet details, .amb-cast-mini').count(), 0);

    // Who she is, then what never changes about her: typed, taken from what the picture said, or written as text.
    await loc('.amb-cast-bio-words').fill('住在河边的姑娘');
    await loc('.amb-cast-trait-field').fill('freckles，red hair');
    await page.keyboard.press('Enter');
    await loc('.amb-cast-offer').filter({ hasText: 'test tag' }).click();
    assert.deepEqual(await loc('.amb-cast-trait > span').allInnerTexts(), ['red hair', 'freckles', 'test tag'], 'each once');
    await loc('.amb-cast-switch [data-as="text"]').click();
    await loc('.amb-cast-core textarea').fill('red hair, freckles, test tag, hat');
    await loc('.amb-cast-switch [data-as="pieces"]').click();
    await loc('.amb-cast-trait').filter({ hasText: 'hat' }).locator('.amb-cast-out').click();

    // An outfit is a name, with a LoRA of its own and what to watch for; it is chosen at once, and its words change where it stands.
    await loc('.amb-cast-tile.is-plus button').click();
    await make.locator('.amb-cast-make-name').fill('sailor uniform');
    await make.locator('.amb-cast-make-side > .amb-cast-tool').click();
    await loc('.is-picker .anomalous-structure-model').first().click();
    await loc('.is-picker .anomalous-structure-model.is-current').waitFor();
    await page.keyboard.press('Escape');
    await make.locator('.amb-cast-model input').fill('0.7');
    await check('.is-cast-make');
    await make.locator('.anomalous-draw-go').click();
    await loc('.amb-cast-tile.is-picked').filter({ hasText: 'sailor uniform' }).waitFor();
    await loc('.amb-cast-chosen .amb-cast-note-words').fill('超 0.8 会糊');
    await until(data => data.outfits?.[1]?.loras?.[0]?.strength === 0.7 && data.outfits[1].loras[0].note === '超 0.8 会糊', 'the outfit keeps its LoRA and the note on it');

    // A pose is a skeleton of the library: it is only remembered which one.
    await stage('动作与姿势').click();
    await loc('.amb-cast-tile.is-plus button').click();
    await menu('从素材库挑骨架、深度图或草稿').click();
    await loc('.anomalous-draft-pick.is-control .anomalous-draft-pick-card').first().waitFor();
    await check('.anomalous-ai-connect-dialog');
    await loc('.anomalous-draft-pick.is-control .anomalous-draft-pick-card').first().click();
    await loc('.amb-cast-chosen .amb-cast-tag.is-accent').filter({ hasText: '已绑定骨架' }).waitFor();
    await until(data => data.poses?.[0]?.control_ref?.kind === 'pose', 'the pose is bound');

    // A reference is a copy of her own, only to look at.
    await side('灵感参考图').getByRole('button', { name: /添加参考图/ }).click();
    await loc('.is-cover-pick .anomalous-ai-pics-tile[data-id="amb-smoke.png"]').click();
    await loc('.is-cover-pick').getByText('收下了 1 张').waitFor();
    await page.keyboard.press('Escape');
    await until(data => data.refs?.length === 1 && data.bio === '住在河边的姑娘' && data.promptEn === 'red hair, freckles, test tag' && data.outfits.length === 2, 'every change saves itself');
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
    await stage('画风盘').click();
    await tile(OLD).locator('.amb-cast-tile-picture').click();
    await side('当前装配摘要').locator('.is-there').filter({ hasText: OLD }).waitFor();
    assert.equal(await loc('.amb-cast-draw-what .amb-cast-tag').count(), 4, 'she, the outfit, the pose and the style');

    // What an AI gets can be read before it goes; what it answers goes in at a press and out again.
    await loc('.amb-cast-draw .is-ai').click();
    for (const part of ['住在河边的姑娘', 'red hair, freckles, test tag', '超 0.8 会糊', '照着骨架画', OLD]) assert.ok((await window_.innerText()).includes(part), part);
    await check('.anomalous-ai-connect-dialog');
    await page.keyboard.press('Escape');
    await loc('.amb-cast-part-tools .is-ai').click();
    await window_.locator('textarea').fill('特征：long eyelashes\n服装：舞台装 | idol costume\n小传：别的说法');
    await window_.getByRole('button', { name: '填进卡里' }).click();
    await until(data => data.promptEn.endsWith('long eyelashes') && data.outfits.length === 3 && data.bio === '住在河边的姑娘', 'filled in, what was there stays');
    await loc('.amb-toast, .anomalous-prompt-toast, [role="status"]').getByRole('button', { name: '撤销' }).click();
    await until(data => data.promptEn === 'red hair, freckles, test tag' && data.outfits.length === 2, 'and taken back');

    // Drawn: she, in it, after the skeleton, a few words more, in that style with its LoRA as strong as it was kept.
    await loc('.amb-cast-draw-words').fill('running');
    await page.waitForFunction(() => !document.querySelector('.amb-cast-draw .anomalous-draw-go').disabled);
    await loc('.amb-cast-draw .anomalous-draw-go').click();
    await page.waitForFunction(() => /^(?!正在准备)./.test(document.querySelector('.amb-cast-draw .anomalous-draw-say').textContent));
    assert.ok(queued, (await loc('.amb-cast-draw').innerText()).replace(/\s+/g, ' '));
    const of = type => Object.values(queued.prompt).filter(node => node.class_type === type).map(node => node.inputs);
    assert.ok(of('CLIPTextEncode').some(({ text }) => /^red hair, freckles, test tag, sailor uniform, .+, running, ink wash$/.test(text)), JSON.stringify(of('CLIPTextEncode')));
    const worn = (await saved(HER)).outfits[1].loras[0].filename;
    assert.deepEqual(of('LoraLoader').map(node => [node.lora_name, node.strength_model, node.strength_clip]), [['style.safetensors', 0.65, 0.4], ...(worn === 'style.safetensors' ? [] : [[worn, 0.7, 0.7]])]);
    assert.equal(Object.values(queued.prompt).filter(node => /ControlNetApply/.test(node.class_type)).length, 1, 'it follows the skeleton');
    history = { 'smoke-cards': { status: { status_str: 'success' }, outputs: { 9: { images: [{ filename: 'amb-smoke.png', subfolder: '', type: 'output' }] } } } };
    await page.evaluate(() => window.app.api.dispatchCustomEvent('execution_success', { prompt_id: 'smoke-cards' }));
    await loc('.amb-cast-fresh').getByRole('button', { name: '进参考板' }).waitFor();

    // It is on the board too, from where it becomes a pose; a press away from her again.
    await loc('.amb-cast-head [data-tab="board"]').click();
    const drawn = loc('.amb-cast-part').filter({ hasText: '画出来的图' }).locator('.amb-cast-board-tile').first();
    await drawn.hover();
    await drawn.getByRole('button', { name: '存为动作' }).click();
    await make.locator('.amb-cast-make-name').fill('running');
    await make.locator('.anomalous-draw-go').click();
    await until(data => data.poses?.length === 2 && data.made?.length === 1, 'what was drawn is kept with her');
    await check('.amb-cast-opened');
    await loc('.amb-cast-head [data-tab="who"]').click();
    await side('当前装配摘要').locator('.is-there').filter({ hasText: 'running' }).waitFor();

    // Behind ⋯ the combo's editor, and back to her; the outfit is deleted where it is changed.
    await loc('.amb-cast-head').getByRole('button', { name: '更多' }).click();
    await menu('打开底层搭配编辑器…').click();
    await loc('.anomalous-nb-editor:not([hidden])').waitFor();
    await loc('.anomalous-nb-back:visible').click();
    await stage('服装').click();
    await loc('.amb-cast-chosen').filter({ hasText: 'sailor uniform' }).getByRole('button', { name: '改一改' }).click();
    await make.getByRole('button', { name: '删掉' }).click();
    await tile('sailor uniform').waitFor({ state: 'detached' });
    await until(data => data.outfits.length === 1, 'gone from her card');

    // One for MOSS that brings LoRAs and no main model: a MOSS model draws it, not whatever drew last.
    await post('/anomalous/save_notebook', { filename: `${MOSSY}.json`, name: MOSSY, data: { name: MOSSY, about: 'character', ecosystem: 'MOSS', mainModel: null, baseModel: '', promptEn: 'silver hair', loras: [lora] } });
    queued = null;
    await loc('.amb-cast-head .anomalous-wfd-back').click();
    await card(HER).waitFor();
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'home' }));
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'cast' }));
    await card(MOSSY).click();
    await loc('.amb-cast-draw .anomalous-draw-way').filter({ hasText: 'moss' }).waitFor();
    await loc('.amb-cast-draw .anomalous-draw-go').click();
    await page.waitForFunction(() => /^(?!正在准备)./.test(document.querySelector('.amb-cast-draw .anomalous-draw-say').textContent));
    assert.ok(queued, (await loc('.amb-cast-draw').innerText()).replace(/\s+/g, ' '));
    assert.deepEqual(of('EmptyFlux2LatentImage').map(node => [node.width, node.height]), [[832, 1216]]);
    assert.equal(of('CLIPLoader')[0].type, 'moss_image');
    assert.deepEqual(of('LoraLoader').map(node => [node.lora_name, node.strength_model]), [['style.safetensors', 0.65]]);
    assert.deepEqual(of('CLIPTextEncode').map(node => node.text).sort(), ['', 'silver hair']);
    await page.evaluate(() => window.app.api.dispatchCustomEvent('execution_success', { prompt_id: 'smoke-cards' }));
    await loc('.amb-cast-fresh').getByRole('button', { name: '进参考板' }).waitFor();

    await loc('.amb-cast-head .anomalous-wfd-back').click();
    await card(HER).waitFor();
    for (const name of [HER, OLD, MOSSY]) await post('/anomalous/delete_notebook', { filename: `${name}.json` });
    for (const [route, answer] of Object.entries(mocks)) await page.unroute(route, answer);
    await loc('#anomalous-close').click();
}

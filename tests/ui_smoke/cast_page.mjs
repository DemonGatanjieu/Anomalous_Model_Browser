/** The Characters page as a person uses it (ui_cast.js): a character made out of a gallery picture with nothing but a name, who she
 * is written down, traits by word and as text, an outfit with a LoRA and a note, a pose bound to a skeleton of the library, a
 * reference; a combo of before brought over as a style; what an AI gets and what it answers; all of it put on the canvas as one
 * group; a card that is a group of nodes, with notes on its models, another LoRA in one of them, a picture of hers kept as a
 * pose and one made into the first outfit; and a card opened from the details of a model it uses. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const picture = JSON.parse(readFileSync(new URL('../../api/examples/text_to_picture.json', import.meta.url), 'utf8')).workflow; // what the gallery's picture says it was made by
picture.nodes.find(node => node.type === 'CheckpointLoaderSimple').widgets_values[0] = 'alpha.safetensors';
const sampler = picture.nodes.find(node => node.type === 'KSampler'), [, encoder] = picture.links.find(([id]) => id === sampler.inputs.find(input => input.name === 'positive').link);
picture.nodes.find(node => node.id === encoder).widgets_values[0] = 'test tag, rainy street, red hair, white dress';
const OLD = '走查 旧搭配', HER = '走查 红伞女孩', NODES = '走查 节点组女孩';

export async function exerciseCast(page, { check }) {
    const loc = selector => page.locator(selector);
    const card = name => loc('.amb-cast-card').filter({ hasText: name });
    const stage = name => loc('.amb-cast-tabs.is-stage .amb-cast-tab').filter({ hasText: name });
    const tile = name => loc('.amb-cast-tile').filter({ hasText: name });
    const side = name => loc('.amb-cast-side').filter({ has: page.locator('h3', { hasText: name }) });
    const window_ = loc('.anomalous-ai-connect-dialog');
    const post = (route, body) => page.evaluate(([to, json]) => fetch(to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) }).then(answer => answer.ok), [route, body]);
    const saved = name => page.evaluate(async of => (await (await fetch('/anomalous/notebooks')).json()).notebooks.find(note => note.name === of)?.data, name);
    const until = async (test, why, name = HER) => {
        for (let tries = 0; tries < 40; tries += 1) {
            if (test(await saved(name) || {})) return;
            await page.waitForTimeout(100);
        }
        assert.fail(why);
    };
    const menu = label => loc('.anomalous-popup-menu').getByText(label, { exact: true });
    const lora = { type: 'loras', path_idx: 0, subfolder: '', filename: 'style.safetensors', strength: 0.65, clip: 0.4 };
    await post('/anomalous/save_notebook', { filename: `${OLD}.json`, name: OLD, data: { name: OLD, mainModel: null, baseModel: '', promptEn: 'ink wash', loras: [lora] } });
    const inspect = '**/anomalous/inspect_image_material';
    await page.route(inspect, route => route.fulfill({ json: { workflow: picture, resolved_prompt_texts: {} } }));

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
    assert.deepEqual(await loc('.amb-cast-who .amb-cast-part-title').evaluateAll(nodes => nodes.map(node => node.firstChild.textContent)), ['核心提示词', '模型和 LoRA', '装配台']);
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
    // What the picture was made without stands under it, and stays there while it is rewritten.
    const beside = loc('.amb-cast-beside').filter({ hasText: '负面提示词' }).locator('textarea');
    assert.equal(await beside.inputValue(), 'low quality, blurry, watermark, text');
    await beside.fill('');
    await beside.fill('blurry');
    await until(data => data.promptNegative === 'blurry', 'the negative prompt is saved');

    // Another main model goes in where the first one was, and comes back with Undo.
    const models = loc('.amb-cast-who .amb-cast-model'), undo = loc('.amb-toast, .anomalous-prompt-toast, [role="status"]').getByRole('button', { name: '撤销' });
    const swap = async (at, name) => {
        const change = models.nth(at).getByRole('button', { name: '更换', exact: true }), seen = () => change.evaluate(node => getComputedStyle(node).opacity);
        await page.evaluate(() => document.activeElement.blur()); // a note being written keeps the card's buttons in sight
        await loc('.amb-cast-title').hover();
        await page.waitForTimeout(300);
        assert.equal(await seen(), '0', 'the card is quiet while it is not pointed at');
        await models.nth(at).hover();
        await page.waitForTimeout(300);
        assert.equal(await seen(), '1');
        await change.click();
        const choice = loc('.is-picker .anomalous-structure-model').filter({ hasText: name }), every = loc('.is-picker .anomalous-structure-bases button').first();
        await loc('.is-picker .anomalous-structure-model').first().waitFor();
        if (!await choice.count()) await every.click();
        await choice.first().click();
        await loc('.is-picker').waitFor({ state: 'detached' });
    };
    await swap(0, 'beta');
    await until(data => data.mainModel.filename === 'beta.safetensors', 'another main model');
    await undo.click();
    await until(data => data.mainModel.filename === 'alpha.safetensors', 'and the first again');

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
    const put = side('当前装配摘要');
    await put.locator('dd').filter({ hasText: OLD }).waitFor();
    assert.deepEqual(await put.locator('dt').allInnerTexts(), ['衣', '动', '风'], 'what is chosen and nothing else');
    // Two ways out of the card, at the top and nowhere else; only one of them is solid.
    assert.deepEqual([await loc('.amb-cast-opened .is-main').allInnerTexts(), await loc('.amb-cast-opened').getByText('交给 AI', { exact: false }).count()], [['✦ 交给 AI'], 1]);

    // What an AI gets can be read before it goes; what it answers goes in at a press and out again.
    await loc('.amb-cast-head .is-main').click();
    await window_.locator('.amb-cast-ai-wish').fill('换个夜景');
    for (const part of ['这次还想要：换个夜景', '住在河边的姑娘', 'red hair, freckles, test tag', '负面提示词：blurry', '超 0.8 会糊', '照着骨架画', OLD]) assert.ok((await window_.innerText()).includes(part), part);
    await check('.anomalous-ai-connect-dialog');
    await page.keyboard.press('Escape');
    await loc('.amb-cast-part-tools .is-ai').click();
    await window_.locator('textarea').fill('特征：long eyelashes\n服装：舞台装 | idol costume\n小传：别的说法');
    await window_.getByRole('button', { name: '填进卡里' }).click();
    await until(data => data.promptEn.endsWith('long eyelashes') && data.outfits.length === 3 && data.bio === '住在河边的姑娘', 'filled in, what was there stays');
    await undo.click();
    await until(data => data.promptEn === 'red hair, freckles, test tag' && data.outfits.length === 2, 'and taken back');

    // On the canvas: she, in it, in that style, one wired group with each LoRA as strong as it was kept. Esc takes the
    // group off again.
    const onCanvas = () => page.evaluate(() => window.app.graph.serialize().nodes.map(({ type, widgets_values: values }) => ({ type, values })));
    const before = await onCanvas(), toast = loc('.anomalous-mixer-toast');
    const placed = async () => (await onCanvas()).slice(before.length);
    await loc('.amb-cast-head').getByRole('button', { name: '放到画布', exact: true }).click();
    await toast.filter({ hasText: '这组节点不带骨架' }).waitFor();
    const group = await placed(), of = type => group.filter(node => node.type === type).map(node => node.values);
    assert.deepEqual([of('CheckpointLoaderSimple'), of('CLIPTextEncode')[0][0]], [[['alpha.safetensors']], 'red hair, freckles, test tag, sailor uniform, relaxed stance, ink wash']);
    const worn = (await saved(HER)).outfits[1].loras[0].filename;
    assert.deepEqual(of('LoraLoader'), [['style.safetensors', 0.65, 0.4], ...(worn === 'style.safetensors' ? [] : [[worn, 0.7, 0.7]])]);
    await page.keyboard.press('Escape');
    assert.deepEqual(await onCanvas(), before);
    const open = async (name) => {
        await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'cast' }));
        await card(name).locator('.amb-cast-card-open').click();
        await loc('.amb-cast-title .amb-combo-title-name').filter({ hasText: name }).waitFor();
    };

    // One that is a group of nodes: the notes on its models stand beside the nodes, which stay as they are.
    const structure = { links: [], open: [], nodes: [{ key: 'a', type: 'LoraLoader', pos: [0, 0], widgets: [['lora_name', 'style.safetensors'], ['strength_model', 0.65], ['strength_clip', 0.4]] }, { key: 'b', type: 'KSampler', pos: [400, 0], widgets: [['steps', 28]] }],
        slots: [{ id: 'l', node: 'a', widget: 'lora_name', kind: 'model', folder: 'loras', label: 'LoRA' }] };
    const nodes = { name: NODES, about: 'character', kind: 'nodes', structure, values: { l: 'style.safetensors' }, traits: '', made: [{ filename: 'amb-smoke.png', subfolder: '', type: 'output' }] };
    await post('/anomalous/save_notebook', { filename: `${NODES}.json`, name: NODES, data: nodes });
    await open(NODES);
    await side('灵感参考图').waitFor();
    assert.equal(await side('当前装配摘要').count(), 0, 'nothing chosen: nothing said of it');
    assert.equal(await loc('.amb-cast-model .amb-cast-note.is-empty').count(), 1, 'a note not written yet is quiet');
    await loc('.amb-cast-model .amb-cast-note-words').fill('超 0.7 会糊');
    assert.equal(await loc('.amb-cast-model .amb-cast-note.is-empty').count(), 0);
    await until(data => data.model_notes?.['style.safetensors'] === '超 0.7 会糊', 'the note is saved', NODES);
    const kept = await saved(NODES);
    assert.deepEqual([kept.structure, kept.values], [structure, nodes.values], 'no node and no number is touched');
    // Another LoRA goes into the same node, as strong as that one was; its note is its own.
    assert.equal(await loc('.amb-cast-beside').count(), 0, 'no negative prompt, no line for one');
    await swap(0, 'Older');
    await until(data => data.values.l !== 'style.safetensors', 'the other one is in its place', NODES);
    assert.deepEqual((await saved(NODES)).structure, structure, 'the node keeps its numbers');
    assert.equal(await models.locator('.amb-cast-note-words').inputValue(), '');
    await page.waitForTimeout(300); // what AMB knows of it is filled in once read
    assert.ok((await models.innerText()).includes('0.65') && !(await models.innerText()).includes('本机没有'));
    await undo.click();
    await until(data => data.values.l === 'style.safetensors', 'and the first again', NODES);
    assert.equal(await models.locator('.amb-cast-note-words').inputValue(), '超 0.7 会糊');
    await check('.amb-cast-opened');
    await loc('.amb-cast-head').getByRole('button', { name: '放到画布', exact: true }).click();
    await page.waitForFunction(count => window.app.graph.nodes.length === count, before.length + 2);
    assert.deepEqual((await placed()).map(({ type }) => type), ['LoraLoader', 'KSampler'], 'alone it goes down whole');
    await page.keyboard.press('Escape');

    // A picture of hers becomes a pose from the board, chosen at once. Put together with it, the other nodes stay out, and that is said;
    // the LoRA needs a main model to go behind, asked for this once.
    await open(NODES);
    await loc('.amb-cast-model .amb-cast-note-words').waitFor();
    assert.equal(await loc('.amb-cast-model .amb-cast-note-words').inputValue(), '超 0.7 会糊');
    await loc('.amb-cast-head [data-tab="board"]').click();
    const drawn = loc('.amb-cast-part').filter({ hasText: '画出来的图' }).locator('.amb-cast-board-tile').first();
    await drawn.hover();
    await drawn.getByRole('button', { name: '存为动作' }).click();
    await make.locator('.amb-cast-make-name').fill('running');
    await make.locator('.anomalous-draw-go').click();
    await check('.amb-cast-opened');
    await loc('.amb-cast-head [data-tab="who"]').click();
    await put.locator('dd').filter({ hasText: 'running' }).waitFor();
    await loc('.amb-cast-head').getByRole('button', { name: '放到画布', exact: true }).click();
    await loc('.is-picker').filter({ hasText: '这次用哪个主模型' }).locator('.anomalous-structure-model').filter({ hasText: 'alpha' }).click();
    await toast.filter({ hasText: `「${NODES}」里的其他节点没放` }).waitFor();
    assert.deepEqual((await placed()).map(({ type }) => type), ['CheckpointLoaderSimple', 'LoraLoader', 'CLIPTextEncode', 'CLIPTextEncode']);
    await page.keyboard.press('Escape');
    assert.equal((await saved(NODES)).mainModel, undefined, 'the card stays without one');

    // She has no outfit yet: the row begins with the pictures she has, and one of them is made into the first.
    await open(NODES);
    await stage('服装').click();
    await loc('.amb-cast-tiles-lead').filter({ hasText: '还没有服装' }).waitFor();
    await check('.amb-cast-opened');
    await loc('.amb-cast-tile.is-begin button').first().click();
    await make.locator('.amb-cast-make-said').filter({ hasText: '从图里认出来的' }).waitFor();
    await make.locator('.amb-cast-make-name').fill('dress');
    await make.locator('.anomalous-draw-go').click();
    await loc('.amb-cast-tile.is-picked').filter({ hasText: 'dress' }).waitFor();
    assert.equal(await loc('.amb-cast-tile.is-begin, .amb-cast-tiles-lead:visible').count(), 0, 'and the pictures make room for it');
    await until(data => data.outfits?.[0]?.words === 'white dress' && data.outfits[0].pic, 'with its words and its picture', NODES);
    await open(HER);

    // The outfit is deleted where it is changed.
    await stage('服装').click();
    await loc('.amb-cast-chosen').filter({ hasText: 'sailor uniform' }).getByRole('button', { name: '改一改' }).click();
    await make.getByRole('button', { name: '删掉' }).click();
    await tile('sailor uniform').waitFor({ state: 'detached' });
    await until(data => data.outfits.length === 1, 'gone from her card');

    await loc('.amb-cast-head .anomalous-wfd-back').click();
    await card(HER).waitFor();

    // From the details of a model she uses she opens as she does here, and back goes to that model.
    await page.evaluate(async () => {
        const { model } = await (await fetch('/anomalous/find_model?search=alpha.safetensors&folder_types=checkpoints')).json();
        window.anomalousBrowserInstance.openModelDetail(model);
    });
    await loc('.amb-model-combos > summary').click();
    await loc('.amb-model-combo-list button').filter({ hasText: HER }).click();
    await loc('.amb-cast-title .amb-combo-title-name').filter({ hasText: HER }).waitFor();
    await loc('.amb-cast-head .anomalous-wfd-back').filter({ hasText: '的关联搭配' }).click();
    await loc('.amb-model-combo-list button').filter({ hasText: HER }).waitFor();
    await page.evaluate(() => window.anomalousBrowserInstance.show({ page: 'cast' }));
    await card(HER).waitFor();
    for (const name of [HER, OLD, NODES]) await post('/anomalous/delete_notebook', { filename: `${name}.json` });
    await page.unroute(inspect);
    await loc('#anomalous-close').click();
}

// ComfyUI's own workflows on the Workflows page (ui_comfy_cards.js): a copy of a card goes to ComfyUI's list, once, and
// never over another; they stand among AMB's cards, the same one once, also after AMB changed its card; one opens as that
// very file, its details are read from the file, and only something saved there makes a card (comfy_card.js), one, with
// ComfyUI's file as it was. A cover is changed from the ⋯ (ui_cover_pick.js).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chunk } from './gallery.mjs';
import { exerciseMissingModel } from './missing_model.mjs';
import { exerciseCardChanges } from './workflow_edit.mjs';

const NAME = '冒烟 · 两套参数'; // the card of workflow_page.mjs

/** An output picture that carries `workflow`, as ComfyUI saves one. */
async function pictureWith(page, workflow) {
    const png = Buffer.from(await page.evaluate(() => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 416, height: 608 });
        canvas.getContext('2d').fillRect(0, 0, 416, 608);
        return canvas.toDataURL('image/png').split(',')[1];
    }), 'base64');
    const words = workflow.replace(/[^\x00-\x7f]/g, sign => `\\u${sign.charCodeAt(0).toString(16).padStart(4, '0')}`);
    return Buffer.concat([png.subarray(0, 33), chunk('workflow', words), png.subarray(33)]);
}

/** The walk's report keeps the first line of what went wrong: it says what was there. */
const same = (found, wanted, why = 'found') => assert.deepEqual(found, wanted, `${why}: ${JSON.stringify(found)}`);

export async function exerciseComfyWorkflows(page, { rail, check }, plugin) {
    const loc = selector => page.locator(selector);
    const flows = loc('.anomalous-wf-card.is-comfy').filter({ hasText: NAME }); // other steps keep workflows there too
    const cards = loc('.anomalous-wf-card:not(.is-comfy)').filter({ hasText: NAME });
    const names = async list => (await list.locator('.anomalous-wf-title').allInnerTexts()).sort();
    const place = name => loc(`.anomalous-wf-place[data-place="${name}"]`).click();
    const toast = words => loc('.anomalous-mixer-toast').filter({ hasText: words }).waitFor();
    const menu = async (card, words) => {
        await card.locator('.anomalous-asset-more').click();
        await loc('.anomalous-popup-menu').getByText(words, { exact: true }).click();
    };
    const search = words => loc('.anomalous-wf-search input').filter({ visible: true }).fill(words);
    const openPage = async () => {
        await rail('#anomalous-notebook-btn');
        await loc('.anomalous-wf-list').filter({ visible: true }).waitFor();
    };
    const detail = loc('.anomalous-recipe-detail-view');
    const back = async () => { await detail.locator('.anomalous-wfd-back').click(); await detail.waitFor({ state: 'detached' }); };
    const text = file => page.evaluate(async name => (await (await import('/scripts/api.js')).api.getUserData(`workflows/${name}.json`)).text(), file);
    const kept = () => page.evaluate(async () => (await fetch('/anomalous/recipes', { cache: 'no-store' }).then(response => response.json())).recipes.length);

    await openPage();
    await cards.click(); // first from its own page
    await detail.locator('.anomalous-wf-icon-btn').filter({ hasText: '⋯' }).click();
    await loc('.anomalous-popup-menu').getByText('ComfyUI 里也存一份').click();
    await toast(`ComfyUI 的工作流列表里有了：${NAME}`);
    await back();
    await place('comfy');
    await flows.first().waitFor();
    same([await names(flows), await cards.count()], [[NAME], 0]);
    assert.match(await flows.innerText(), /ComfyUI[\s\S]*30 步[\s\S]*7 个节点[\s\S]*smoke/);
    assert.equal(await flows.locator('rect').count(), 7, 'a sketch of its nodes');
    await check('.anomalous-nb-modal');
    await place('all');
    same([await flows.count(), await names(cards)], [0, [NAME]], 'the very same one is there once');
    await menu(cards, 'ComfyUI 里也存一份');
    await toast(`ComfyUI 里已经有一模一样的：${NAME}`);

    // changed in ComfyUI since: that one stays, the next copy gets a number, and is the card's own again
    const saveInComfy = async (steps) => {
        await page.evaluate(async ([file, value]) => {
            const { api } = await import('/scripts/api.js');
            const flow = await (await api.getUserData(`workflows/${file}.json`)).json();
            flow.nodes.find(node => node.type === 'KSampler').widgets_values[2] = value;
            await api.storeUserData(`workflows/${file}.json`, flow);
        }, [NAME, steps]);
        return text(NAME);
    };
    const changed = await saveInComfy(31);
    await menu(cards, 'ComfyUI 里也存一份');
    await toast(`${NAME} (2)`);
    await flows.waitFor();
    assert.equal(await text(NAME), changed, 'never written over');
    same([await names(flows), await names(cards)], [[NAME], [NAME]]);
    await place('comfy');
    await flows.nth(1).waitFor();
    same(await names(flows), [NAME, `${NAME} (2)`]);
    await place('all');

    await search('(2)');
    await flows.filter({ hasText: '(2)' }).waitFor();
    same(await names(flows), [`${NAME} (2)`], 'the search goes through them too');
    await flows.getByRole('button', { name: '新画布打开' }).click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    const open = await page.evaluate(() => {
        const { activeWorkflow } = window.app.extensionManager.workflow;
        return [activeWorkflow.path, activeWorkflow.isPersisted, activeWorkflow.isModified, window.app.graph._nodes.length];
    });
    same(open, [`workflows/${NAME} (2).json`, true, false, 7], 'the very file, for ComfyUI\'s own save');

    // its details, straight from the file, with a picture made with it
    const output = path.join(plugin, '../../output');
    await fs.mkdir(output, { recursive: true });
    await fs.writeFile(path.join(output, 'comfy_page.png'), await pictureWith(page, changed));
    await openPage();
    await search(NAME);
    const had = await kept();
    const mine = flows;
    const pill = detail.locator('.anomalous-wfd-kind');
    await mine.click();
    await pill.filter({ hasText: 'ComfyUI 的文件' }).waitFor();
    assert.equal(await detail.locator('.anomalous-rv-mode').filter({ hasText: '版本' }).count(), 0, 'versions are a card\'s');
    await detail.locator('.anomalous-rv-mode').filter({ hasText: '参数' }).click();
    const steps = detail.locator('.anomalous-wfd-value').filter({ hasText: '步数' }).first();
    await steps.locator('.is-editable').click();
    await page.keyboard.type('22');
    await page.keyboard.press('Enter');
    const bar = loc('.anomalous-saveback.is-page');
    await bar.filter({ hasText: '改了 1 处：步数' }).waitFor();
    await check('.anomalous-recipe-detail-view');
    await back();
    assert.equal(await kept(), had, 'looking and trying values makes no card');
    await mine.click();
    await bar.getByRole('button', { name: '存进 AMB' }).click(); // the change was still there
    await toast('AMB 另存了一份，ComfyUI 里的没动');
    await pill.filter({ hasText: '已存进 AMB' }).waitFor();
    await bar.waitFor({ state: 'hidden' }); // the changes are in the card
    assert.equal(await kept(), had + 1);
    const card = await page.evaluate(async () => {
        const { recipeDetailFilename: file } = window.anomalousBrowserInstance;
        const { data } = await fetch(`/anomalous/recipe_full?filename=${encodeURIComponent(file)}`).then(response => response.json());
        return [data.name, data.workflow.nodes.find(node => node.type === 'KSampler').widgets_values[2]];
    });
    same(card, [NAME, 22]);
    assert.equal(await text(NAME), changed, 'ComfyUI\'s file is as it was');
    await back();
    await mine.waitFor({ state: 'detached' });
    same(await names(cards), [NAME, NAME], 'the same workflow is there once, with what AMB changed');
    await place('comfy');
    assert.match(await flows.filter({ hasNotText: '(2)' }).getAttribute('title'), /AMB 里那份后来改过/);
    await place('all');

    // saved in ComfyUI again it stands for itself; a cover from its page, and two things saved at once make one card
    const again = async (steps) => {
        await saveInComfy(steps);
        await openPage();
        await search(NAME);
        await mine.waitFor();
    };
    await again(33);
    await mine.click();
    await detail.locator('.anomalous-wfd-image').first().hover();
    await Promise.all([
        page.evaluate(() => Promise.all([1, 2].map(() => window.anomalousBrowserInstance.recipeDetailCard())).then(files => { if (files[0] !== files[1]) throw Error('two cards'); })),
        detail.locator('.anomalous-wfd-image-btn.is-cover').first().click(),
    ]);
    await toast('已设为封面');
    assert.equal(await kept(), had + 2);
    await back();
    await mine.waitFor({ state: 'detached' }); // it has its card now
    await again(34);
    await menu(mine, '存进 AMB');
    await toast('AMB 另存了一份，ComfyUI 里的没动');
    await mine.waitFor({ state: 'detached' });
    assert.equal(await kept(), had + 3);

    // 换封面 in the corner of a card's cover: its own pictures first; and one from the computer, which makes ComfyUI's a card
    const window = loc('.anomalous-cover-pick');
    const newest = () => page.evaluate(async () => (await fetch('/anomalous/recipes', { cache: 'no-store' }).then(response => response.json())).recipes[0].data);
    const corner = async (card) => {
        await card.locator('.anomalous-wf-cover').hover();
        await card.getByRole('button', { name: '换封面' }).click();
    };
    await corner(cards.first());
    await window.getByText('它出过的图').waitFor();
    await check('.anomalous-ai-connect-dialog');
    await window.locator('.anomalous-cover-pick-own .anomalous-ai-pics-tile').first().click();
    await window.waitFor({ state: 'detached' });
    await toast('已设为封面');
    const { source_image: from, presentation } = await newest();
    same([from.filename, /^cover-/.test(presentation.cover_asset_id)], ['comfy_page.png', true]);
    await again(35);
    await corner(mine);
    await window.locator('input[type=file]').setInputFiles(path.join(output, 'comfy_page.png'));
    await window.waitFor({ state: 'detached' });
    await toast('已设为封面 · AMB 另存了一份，ComfyUI 里的没动');
    await mine.waitFor({ state: 'detached' });
    const made = await newest();
    same([made.name, made.source_image, /^cover-/.test(made.presentation.cover_asset_id), await kept()], [NAME, null, true, had + 4]);
    await exerciseCardChanges(page, { mine, cards, detail, menu, back, again, search, toast, check, openPage, same }, output);
    await search('');
    await exerciseMissingModel(page, { openPage, check, toast, back }, plugin);
}

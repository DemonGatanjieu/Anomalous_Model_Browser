// A workflow's card changed on its page: its name and cover in one window (ui_recipe_edit.js), what its prompts mean
// (ui_prompt_meaning.js, the provider a stand-in: nothing goes online) and what ComfyUI changed in it (ui_comfy_twin.js).
import assert from 'node:assert/strict';
import path from 'node:path';

const TWIN = '两边都有';

export async function exerciseCardChanges(page, { mine, cards, detail, menu, back, again, search, toast, check, openPage, same }, output) {
    const loc = words => page.locator(words);
    const dialog = loc('.anomalous-wfs-dialog');
    const [name, tags] = [0, 1].map(at => dialog.locator('input').nth(at));
    const press = words => dialog.getByRole('button', { name: words, exact: true }).click();
    const recipes = () => page.evaluate(async () => (await fetch('/anomalous/recipes', { cache: 'no-store' }).then(response => response.json())).recipes.map(({ data }) => data));

    // ComfyUI's own: looking at the window makes no card, saving in it does
    await again(36);
    const had = (await recipes()).length;
    await menu(mine, '改名称和封面');
    await tags.fill('夜景');
    await dialog.locator('.anomalous-wfs-cancel').click();
    await dialog.waitFor({ state: 'detached' });
    assert.equal((await recipes()).length, had);
    await menu(mine, '改名称和封面');
    await tags.fill('夜景, 夜景');
    await dialog.locator('textarea').fill('第一版太暗');
    await check('.anomalous-wfs-dialog');
    await press('保存');
    await dialog.waitFor({ state: 'detached' });
    await mine.waitFor({ state: 'detached' });
    let all = await recipes();
    same([all.length, all[0].tags, all[0].notes], [had + 1, ['夜景'], '第一版太暗']);

    // from the details: another name, and a cover from the computer, both only with Save; the page stays
    await cards.first().click();
    await detail.waitFor();
    await detail.locator('.anomalous-wf-icon-btn').filter({ hasText: '⋯' }).click();
    await loc('.anomalous-popup-menu').getByText('改名称和封面', { exact: true }).click();
    await dialog.locator('.anomalous-wfs-cover').click();
    await loc('.anomalous-cover-pick input[type=file]').setInputFiles(path.join(output, 'comfy_page.png'));
    await loc('.anomalous-cover-pick').waitFor({ state: 'detached' });
    assert.ok(!(await recipes())[0].presentation?.cover_asset_id, 'only picked so far');
    await name.fill('夜里的城');
    await press('保存');
    await toast('已设为封面');
    await dialog.waitFor({ state: 'detached' });
    assert.match(await detail.innerText(), /夜里的城/);
    all = await recipes();
    same([all.length, all[0].name, all[0].tags, /^cover-/.test(all[0].presentation.cover_asset_id)], [had + 1, '夜里的城', ['夜景'], true]);

    // what its prompts say
    const asked = [];
    await page.route('**/anomalous/translate_description', (route) => {
        const body = route.request().postDataJSON();
        asked.push(body);
        return route.fulfill({ json: { paragraphs: body.kept_only ? [] : body.paragraphs.map(line => line && '翻好的意思'), engine: 'google', kept: false } });
    });
    await detail.locator('.anomalous-rv-mode').filter({ hasText: '阅读' }).click();
    const meaning = detail.locator('.anomalous-pm-meaning');
    await detail.locator('.anomalous-pm-press').first().click();
    await meaning.first().getByText('翻好的意思').first().waitFor();
    assert.equal(asked.filter(body => !body.kept_only).length, 1);
    await check('.anomalous-recipe-detail-view');
    await detail.locator('.anomalous-rv-mode').filter({ hasText: '参数' }).click();
    await meaning.first().waitFor(); // the same words, there at once
    await detail.locator('.anomalous-pm-press[aria-pressed="true"]').first().click();
    await meaning.first().waitFor({ state: 'detached' });
    await page.unroute('**/anomalous/translate_description');
    await back();

    // one workflow in both lists, by its own id; changed in ComfyUI it is still there once, says so, and can be taken over
    const store = steps => page.evaluate(async ([file, value]) => {
        const { api } = await import('/scripts/api.js');
        const { recipes: [{ filename }] } = await fetch('/anomalous/recipes', { cache: 'no-store' }).then(response => response.json());
        const { data } = await fetch(`/anomalous/recipe_full?filename=${encodeURIComponent(filename)}`).then(response => response.json());
        const flow = { ...data.workflow, id: 'smoke-twin' };
        flow.nodes.find(node => node.type === 'KSampler').widgets_values[2] = value;
        await api.storeUserData(`workflows/${file}.json`, flow);
    }, [TWIN, steps]);
    await store(12);
    await openPage();
    await search(TWIN);
    const twin = loc('.anomalous-wf-card.is-comfy').filter({ hasText: TWIN });
    await menu(twin, '存进 AMB');
    await twin.waitFor({ state: 'detached' });
    await store(13);
    await openPage();
    const card = loc('.anomalous-wf-card:not(.is-comfy)').filter({ hasText: TWIN });
    await card.locator('.anomalous-wf-kind').filter({ hasText: 'ComfyUI 里改过' }).waitFor();
    assert.equal(await twin.count(), 0);
    await card.click();
    await detail.locator('.anomalous-rv-mode').filter({ hasText: '版本' }).click();
    const bar = detail.locator('.anomalous-ver-twin');
    await bar.filter({ hasText: /后来改过[\s\S]*步数[\s\S]*13/ }).waitFor();
    await check('.anomalous-recipe-detail-view');
    await bar.getByRole('button', { name: '换成那份' }).click();
    await loc('.anomalous-btn-primary').filter({ hasText: '换成那份' }).last().click();
    await toast('已换成 ComfyUI 里的那份');
    await bar.filter({ hasText: '和现在的一样' }).waitFor();
    assert.equal(await detail.locator('.anomalous-ver-card').count(), 2, 'how it was stays a version');
    await back();
}

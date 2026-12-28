// ComfyUI's own workflows on the Workflows page (ui_comfy_workflows.js): a copy of a card goes to ComfyUI's list, once,
// and never over another; it shows under AMB's cards, opens as that very file and can be kept in AMB as well.
import assert from 'node:assert/strict';

const NAME = '冒烟 · 两套参数'; // the card of workflow_page.mjs

export async function exerciseComfyWorkflows(page, { rail, check }) {
    const loc = selector => page.locator(selector);
    const rows = loc('.anomalous-comfy-flow').filter({ hasText: NAME }); // other steps keep workflows there too
    const names = () => rows.locator('strong').allInnerTexts();
    const toast = words => loc('.anomalous-mixer-toast').filter({ hasText: words }).waitFor();
    const copy = async () => {
        await loc('.anomalous-wf-card').filter({ hasText: NAME }).locator('.anomalous-asset-more').click();
        await loc('.anomalous-popup-menu').getByText('存一份到 ComfyUI').click();
    };
    const openPage = async () => {
        await rail('#anomalous-notebook-btn');
        await loc('.anomalous-wf-list').filter({ visible: true }).waitFor();
    };
    await openPage();
    await loc('.anomalous-wf-card').filter({ hasText: NAME }).click(); // first from its own page
    await loc('.anomalous-recipe-detail-view .anomalous-wf-icon-btn').filter({ hasText: '⋯' }).click();
    await loc('.anomalous-popup-menu').getByText('存一份到 ComfyUI').click();
    await toast(`ComfyUI 的工作流列表里有了：${NAME}`);
    await loc('.anomalous-recipe-detail-view .anomalous-wfd-back').click();
    await rows.first().waitFor();
    assert.deepEqual(await names(), [NAME]);
    assert.match(await rows.innerText(), /30 步[\s\S]*7 个节点[\s\S]*smoke/);
    assert.equal(await rows.locator('rect').count(), 7, 'a sketch of its nodes');
    await check('.anomalous-nb-modal');
    await copy();
    await toast(`ComfyUI 里已经有一模一样的：${NAME}`);
    assert.deepEqual(await names(), [NAME], 'the same one is not put there twice');

    // changed in ComfyUI since: that one stays, the next copy gets a number
    const text = path => page.evaluate(async file => (await (await import('/scripts/api.js')).api.getUserData(`workflows/${file}.json`)).text(), path);
    await page.evaluate(async (file) => {
        const { api } = await import('/scripts/api.js');
        const flow = await (await api.getUserData(`workflows/${file}.json`)).json();
        flow.nodes.pop();
        await api.storeUserData(`workflows/${file}.json`, flow);
    }, NAME);
    const changed = await text(NAME);
    await copy();
    await toast(`${NAME} (2)`);
    await rows.nth(1).waitFor();
    assert.equal(await text(NAME), changed, 'never written over');
    assert.deepEqual((await names()).sort(), [NAME, `${NAME} (2)`]);

    await loc('.anomalous-wf-search input').filter({ visible: true }).fill('(2)');
    await rows.nth(1).waitFor({ state: 'detached' });
    assert.deepEqual(await names(), [`${NAME} (2)`], 'the search goes through them too');
    await rows.locator('.anomalous-comfy-open').click();
    await loc('#anomalous-modal').waitFor({ state: 'hidden' });
    const open = () => page.evaluate(() => {
        const { activeWorkflow } = window.app.extensionManager.workflow;
        return [activeWorkflow.path, activeWorkflow.isPersisted, activeWorkflow.isModified, window.app.graph._nodes.length];
    });
    assert.deepEqual(await open(), [`workflows/${NAME} (2).json`, true, false, 7], 'the very file, for ComfyUI\'s own save');

    await openPage();
    await loc('.anomalous-wf-search input').filter({ visible: true }).fill('');
    const cards = loc('.anomalous-wf-card').filter({ hasText: NAME });
    const had = await cards.count();
    const row = rows.filter({ hasText: '(2)' });
    await row.getByRole('button', { name: '存进 AMB', exact: true }).click();
    await row.getByRole('button', { name: '已存进 AMB', exact: true }).waitFor();
    assert.equal(await cards.count(), had + 1);
    assert.equal(await row.getByRole('button', { name: '已存进 AMB', exact: true }).isDisabled(), true);
}

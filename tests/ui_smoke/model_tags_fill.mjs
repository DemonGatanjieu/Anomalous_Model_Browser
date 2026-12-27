// 「补标签」 on the models page: a model Civitai no longer has, Civitai's own trouble and no connection
// are three different things to say. The server's answer is a stand-in: no network.
import assert from 'node:assert/strict';

export async function exerciseTagsFill(page, check) {
    await page.locator('.anomalous-model-types .anomalous-model-type-chip', { hasText: /^LoRA/ }).first().click();
    const open = () => page.locator('.anomalous-model-filter-btn').click(); // the tags are in the filter panel
    const button = page.locator('.amb-mfilter-pop .amb-mtag-fill'), toast = page.locator('.anomalous-mixer-toast.is-show');
    const url = '**/anomalous/model_tags/fill';
    const press = async (answers, said) => {
        const asked = [];
        await page.route(url, route => {
            asked.push(route.request().postDataJSON().skip);
            return route.fulfill({ json: { filled: 0, gone: 0, failed: [], why: '', left: 0, ...answers[asked.length - 1] } });
        });
        await button.click();
        await toast.filter({ hasText: said }).waitFor();
        await page.unroute(url);
        return asked;
    };
    await open();
    assert.equal(await button.innerText(), '补标签 · 1', 'models scanned before tags were kept');
    await press([{ failed: ['7'], why: 'timeout', left: 3 }], '连不上 C 站，稍后再试');
    await press([{ failed: ['7'], why: 'http:503', left: 3 }], '连上了 C 站，但它那边出了错，稍后再试');
    // Gone is an answer: the round goes on to the rest, and the list is drawn again without it.
    const read = page.waitForResponse(response => response.url().includes('/anomalous/type_models'));
    const asked = await press([{ gone: 3, failed: ['9'], why: 'timeout', left: 2 }, { filled: 2 }],
        '补好了 2 个模型的标签 · 3 个模型在 C 站上已经没有了，补不了标签 · 1 个这次没取到，稍后再点一次');
    assert.deepEqual(asked, [[], ['9']]);
    await check('.anomalous-mixer-toast');
    await read;
    await toast.getByRole('button', { name: '知道了' }).click();
    await toast.waitFor({ state: 'detached' });
    if (await button.count()) await page.keyboard.press('Escape');
}

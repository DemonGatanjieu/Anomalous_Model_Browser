/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: a reference pack opened to read (ui_pack_reader.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

const SAID = 'the top of her head sits a little below the top edge of the lockers';
const RECORDS = `# 规则实录
### G7 她站多远（7 号三张实测，2026-11-07）
同一条走廊，只改距离。别忘了 G8。

| 张 | 写的 | 量到的 |
|---|---|---|
| 7a | 30% | **43.6%** |

- 有效的一句：\`${SAID}\`
- 见 \`references/symptoms.md\`

${'再写一段，让这条长到要滚动。\n\n'.repeat(30)}
### G8 手要逐只点名（8 号实测）
<img src=x onerror="window.packLeak=1">
### 没有编号的一条（实测）
也算一条。
`;

/** The pack as a download leaves it, made up: the first of the list, so its records and its symptoms are known. */
async function putPack(plugin) {
    const { packs: [entry] } = JSON.parse(await fs.readFile(path.join(plugin, 'api/data/recommended_packs.json'), 'utf8'));
    const folder = path.join(plugin, '../../user/anomalous/skill_packs', entry.id);
    await fs.mkdir(path.join(folder, 'references'), { recursive: true });
    for (const [name, text] of Object.entries({ 'SKILL.md': '# 目录\n先看这里。', 'references/casebook.md': RECORDS,
        'references/symptoms.md': '# 症状\n| 症状 | 规则 |\n|---|---|\n| 人太大 | G7 |' })) await fs.writeFile(path.join(folder, name), text);
    return entry.id;
}

/** Opened from its side; the records first; search, the way along, a copied sentence, a chapter and back by a number, a
 *  record handed to the AI, where one was; low, narrow, English and light. Last of all the steps: it leaves a task. */
export async function exercisePackReader(page, { rail, check }, plugin, origin) {
    const loc = selector => page.locator(selector);
    const id = await putPack(plugin);
    await rail('#anomalous-ai-btn', 'ai');
    await page.getByRole('button', { name: 'AI 能力与经验', exact: true }).first().click();
    await page.getByRole('tab', { name: '写词与经验', exact: true }).click();
    await loc(`.anomalous-ai-split-name[data-key="pack:${id}"]`).click();
    const read = page.getByRole('button', { name: '翻开看', exact: true });
    await read.click();
    const reader = loc('.anomalous-pack'), text = reader.locator('.anomalous-pack-page'), rows = reader.locator('.anomalous-pack-row');
    const name = () => text.locator('h3').first().textContent();
    const scrolls = () => page.evaluate(() => [...document.querySelectorAll('.is-pack-reader, .is-pack-reader *')]
        .filter(node => /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight).map(node => node.className));
    await rows.first().waitFor();
    assert.deepEqual(await rows.allTextContents(), ['出图不对？按症状找', 'G7她站多远', 'G8手要逐只点名', '没有编号的一条']);
    assert.equal(await name(), '3 条实验记录');
    assert.deepEqual(await scrolls(), [], 'nothing to scroll before one is opened');
    await check('.is-pack-reader');

    await rows.nth(1).click();
    assert.equal(await name(), '她站多远');
    assert.equal(await text.locator('.anomalous-pack-head small').textContent(), 'G7 · 7 号三张实测，2026-11-07 · 写给 MOSS-Image');
    assert.equal(await text.locator('td strong').textContent(), '43.6%');
    assert.deepEqual(await scrolls(), ['anomalous-pack-page'], 'one place scrolls');
    await check('.is-pack-reader');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await text.locator('.anomalous-pack-copy').click();
    await loc('.anomalous-mixer-toast').filter({ hasText: '已复制' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), SAID);
    await text.locator('.anomalous-pack-link', { hasText: 'symptoms.md' }).click();
    await text.locator('td .anomalous-pack-link').click();
    assert.equal(await name(), '她站多远', 'from what went wrong to its record');
    await reader.getByRole('button', { name: '下一条', exact: true }).click();
    assert.equal(await name(), '手要逐只点名');
    assert.equal(await page.evaluate(() => window.packLeak), undefined);
    assert.equal(await text.locator('img').count(), 0, 'HTML in a text stays letters');

    await reader.getByRole('searchbox').fill('43.6 走廊');
    assert.deepEqual(await rows.allTextContents(), ['G7她站多远'], 'found by its words');
    await reader.getByRole('searchbox').fill('没有这个词');
    await reader.getByText('没有找到，换个词试试').waitFor();
    await reader.getByRole('tab', { name: '全部 3 篇', exact: true }).click();
    assert.equal(await rows.count(), 3);
    await reader.getByRole('tab', { name: '实验记录 3', exact: true }).click();

    const before = page.viewportSize();
    try {
        await page.setViewportSize({ width: 1366, height: 600 });
        await rows.nth(1).click();
        assert.deepEqual(await scrolls(), ['anomalous-pack-page']);
        await check('.is-pack-reader');
        await page.setViewportSize({ width: 560, height: 820 });
        assert.equal(await rows.first().isVisible(), false, 'narrow: the text alone');
        await check('.is-pack-reader');
        await reader.getByRole('button', { name: '‹ 回到列表', exact: true }).click();
        assert.deepEqual([await rows.first().isVisible(), await text.isVisible()], [true, false]);
        await check('.is-pack-reader');
    } finally { await page.setViewportSize(before); }
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await read.click();
    await text.locator('h3').first().waitFor();
    assert.equal(await name(), '她站多远', 'open where it was left');

    const look = (lang, light) => page.evaluate(([lang, light]) => {
        window.anomalous_browser_lang = lang;
        localStorage.setItem('anomalous_theme', light ? 'light' : 'dark'); // kept by interface_settings.js, which paints the class
        document.documentElement.classList.toggle('amb-theme-light', light);
    }, [lang, light]);
    const wasLight = await page.evaluate(() => document.documentElement.classList.contains('amb-theme-light'));
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await look('en', true);
    await read.click();
    await reader.getByRole('button', { name: 'Let the AI try it', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('amb-theme-light')), true);
    await check('.is-pack-reader');
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await look('zh', wasLight);

    await read.click();
    await reader.getByRole('button', { name: '让 AI 试这条', exact: true }).click();
    const dialog = loc('.anomalous-dialog-overlay');
    await dialog.locator('textarea').fill('走廊里的女孩');
    await check('.anomalous-dialog-overlay');
    await dialog.getByRole('button', { name: '确定', exact: true }).click();
    await reader.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.documentPictureInPicture.window?.document.body.innerText.includes('试一条记录：G7 她站多远'));
    const [task] = (await (await page.request.get(origin + '/anomalous/ai_tasks?limit=1')).json()).tasks;
    const told = JSON.stringify(await (await page.request.get(origin + '/anomalous/ai_tasks/' + task.id)).json());
    for (const part of ['我想画：走廊里的女孩', `pack:${id}/casebook`, 'G7 她站多远（7 号三张实测，2026-11-07）', '写给 MOSS-Image']) assert.ok(told.includes(part), part);
}

/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: a reference pack opened to read (ui_pack_reader.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exerciseCardSeen } from './card_seen.mjs';

const SAID = 'the top of her head sits a little below the top edge of the lockers';
const RECORDS = `# 规则实录
### G22 她站多远（7 号三张实测，2026-11-07）
同一条走廊，只改距离。别忘了 G49。

| 张 | 写的 | 量到的 |
|---|---|---|
| 7a | 30% | **43.6%** |

- 有效的一句：\`${SAID}\`
- 见 \`references/symptoms.md\`

${'再写一段，让这条长到要滚动。\n\n'.repeat(30)}
### G49 手要逐只点名（8 号实测）
<img src=x onerror="window.packLeak=1">
### 没有分类的一条
也算一张。
`;

/** The pack as a download leaves it, made up: the first of the list, so what AMB says of its cards is known: G22 and G49 are "person", "A 人物" is "fix", the template is "light" and has a note, "三十秒上手" is about the pack. */
async function putPack(plugin) {
    const { packs: [entry] } = JSON.parse(await fs.readFile(path.join(plugin, 'api/data/recommended_packs.json'), 'utf8'));
    const folder = path.join(plugin, '../../user/anomalous/skill_packs', entry.id);
    await fs.mkdir(path.join(folder, 'references'), { recursive: true });
    for (const [name, text] of Object.entries({ 'SKILL.md': '# 目录\n## 三十秒上手\n先看这里。', 'references/casebook.md': RECORDS,
        'references/moss-rules.md': '# 规则\n### 明度头模板（放在 summary.caption 最前面，60–80 词）\n照这段写开头。',
        'references/symptoms.md': '# 症状\n## A 人物\n| 症状 | 规则 |\n|---|---|\n| 人太大 | G22 |' })) await fs.writeFile(path.join(folder, name), text);
    return entry.id;
}

/** Opened from its side; a group's cards, one of them, the way along and back; search, a copied sentence, a chapter and
 *  back by a number, a card handed to the AI, where one was; low, narrow, English and light; then an AI that reads it (card_seen.mjs). Last of all the steps: it leaves a task. */
export async function exercisePackReader(page, { rail, check }, plugin, origin) {
    const loc = selector => page.locator(selector);
    const id = await putPack(plugin);
    await rail('#anomalous-ai-btn');
    await page.getByRole('button', { name: 'AI 能力与经验', exact: true }).first().click();
    await page.getByRole('tab', { name: '写词与经验', exact: true }).click();
    await loc(`.anomalous-ai-split-name[data-key="pack:${id}"]`).click();
    await page.getByText('5 张卡片', { exact: true }).waitFor(); // those about the pack itself are not the AI's
    const read = page.getByRole('button', { name: '翻开看', exact: true });
    await read.click();
    const reader = loc('.anomalous-pack'), text = reader.locator('.anomalous-pack-page'), rows = reader.locator('.anomalous-pack-row'), tiles = reader.locator('.anomalous-pack-card');
    const name = () => text.locator('h3').first().textContent();
    const named = words => text.locator('h3').filter({ hasText: words }).first().waitFor();
    const scrolls = () => page.evaluate(() => [...document.querySelectorAll('.is-pack-reader, .is-pack-reader *')]
        .filter(node => /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight).map(node => node.className));
    await rows.first().waitFor();
    assert.deepEqual(await rows.allTextContents(), ['画坏了怎么办1', '人物和表情2', '光影和明暗1', '还没分类的1', '关于这套资料1']);
    assert.equal(await name(), '画坏了怎么办');
    assert.deepEqual(await scrolls(), [], 'nothing to scroll before one is opened');
    await check('.is-pack-reader');

    await rows.nth(1).click();
    assert.deepEqual(await tiles.locator('strong').allTextContents(), ['要背影、背对镜头，脸却转了过来', '人和旁边的东西融在一起、整个消失']);
    assert.equal(await tiles.first().locator('span').textContent(), 'G22 她站多远');
    await check('.is-pack-reader');
    await tiles.first().click();
    assert.equal(await name(), '她站多远');
    assert.equal(await text.locator('.anomalous-pack-head small').textContent(), 'G22 · 7 号三张实测，2026-11-07 · 写给 MOSS-Image');
    assert.equal(await text.locator('td strong').textContent(), '43.6%');
    assert.deepEqual(await scrolls(), ['anomalous-pack-page'], 'one place scrolls');
    await check('.is-pack-reader');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await text.locator('.anomalous-pack-copy').click();
    await loc('.anomalous-mixer-toast').filter({ hasText: '已复制' }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), SAID);
    await text.locator('.anomalous-pack-link', { hasText: 'symptoms.md' }).click();
    await named('症状');
    await tiles.first().click();
    await text.locator('td .anomalous-pack-link').click();
    assert.equal(await name(), '她站多远', 'from what went wrong to its card');
    await rows.nth(1).click();
    await tiles.first().click();
    await reader.getByRole('button', { name: '下一张', exact: true }).click();
    assert.equal(await name(), '手要逐只点名');
    await text.getByText('onerror').waitFor();
    assert.equal(await page.evaluate(() => window.packLeak), undefined);
    assert.equal(await text.locator('img').count(), 0, 'HTML in a text stays letters');
    await reader.getByRole('button', { name: '‹ 回到「人物和表情」', exact: true }).click();
    assert.equal(await page.evaluate(() => document.activeElement.querySelector('span').textContent), 'G49 手要逐只点名', 'back where it was opened');

    await rows.nth(2).click();
    await tiles.first().click();
    await text.getByText('照这段写开头。').waitFor();
    assert.match(await text.locator('.anomalous-pack-note').textContent(), /^AMB 的提醒（不是原作者写的）：.*黑白/);
    await check('.is-pack-reader');
    await rows.nth(1).click();
    await tiles.first().click();
    await text.locator('td strong').waitFor();
    assert.equal(await text.locator('.anomalous-pack-note').count(), 0, 'only where AMB has something to add');

    await reader.getByRole('searchbox').fill('背影 43');
    await named('找到 1 张');
    assert.deepEqual(await tiles.locator('span').allTextContents(), ['G22 她站多远'], 'found as an AI finds it');
    await tiles.first().click();
    await reader.getByRole('button', { name: '‹ 回到「搜索结果」', exact: true }).click();
    await named('找到 1 张');
    await reader.getByRole('searchbox').fill('zzzz');
    await reader.getByText('没有找到，换个词试试').waitFor();
    await reader.getByRole('searchbox').fill('');
    await named('人物和表情');

    const before = page.viewportSize();
    try {
        await page.setViewportSize({ width: 1366, height: 600 });
        await tiles.first().click();
        await text.locator('td strong').waitFor();
        assert.deepEqual(await scrolls(), ['anomalous-pack-page']);
        await check('.is-pack-reader');
        await page.setViewportSize({ width: 560, height: 820 });
        assert.equal(await rows.first().isVisible(), false, 'narrow: the text alone');
        await check('.is-pack-reader');
        await reader.getByRole('button', { name: '‹ 回到「人物和表情」', exact: true }).click();
        assert.deepEqual([await rows.first().isVisible(), await reader.getByRole('searchbox').isVisible(), await tiles.count()], [false, true, 2]);
        await check('.is-pack-reader');
        await reader.getByRole('button', { name: '‹ 全部分类', exact: true }).click();
        assert.deepEqual([await rows.first().isVisible(), await text.isVisible()], [true, false]);
        await check('.is-pack-reader');
        await rows.nth(1).click();
        await tiles.first().click();
    } finally { await page.setViewportSize(before); }
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'detached' });
    await read.click();
    await named('她站多远'); // open where it was left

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
    await reader.getByRole('button', { name: '让 AI 试这张', exact: true }).click();
    const dialog = loc('.anomalous-dialog-overlay');
    await dialog.locator('textarea').fill('走廊里的女孩');
    await check('.anomalous-dialog-overlay');
    await dialog.getByRole('button', { name: '确定', exact: true }).click();
    await reader.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.documentPictureInPicture.window?.document.body.innerText.includes('试一张卡片：G22 她站多远'));
    const [task] = (await (await page.request.get(origin + '/anomalous/ai_tasks?limit=1')).json()).tasks;
    const told = JSON.stringify(await (await page.request.get(origin + '/anomalous/ai_tasks/' + task.id)).json());
    for (const part of ['我想画：走廊里的女孩', `pack:${id}/casebook@1`, '写给 MOSS-Image']) assert.ok(told.includes(part), part);
    await exerciseCardSeen(page, { rail, check }, plugin, origin);
}

/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: the cards an AI read, named in the conversation (ui_card_seen.js). */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

/** An AI takes the task that waits, reads a card of the user's and one of a pack: both are named, a name rested on shows how
 *  the card begins, pressed it is the whole text with its switch, and one written again since says so and can be written again there. */
export async function exerciseCardSeen(page, { rail, check }, plugin, origin) {
    const loc = selector => page.locator(selector);
    const folder = path.join(plugin, '../../user/anomalous/skill_packs'), file = path.join(folder, 'lamp.md');
    await fs.mkdir(path.join(folder, 'smoke-tips/references'), { recursive: true });
    await fs.writeFile(path.join(folder, 'smoke-tips/SKILL.md'), '# 小抄\n');
    await fs.writeFile(path.join(folder, 'smoke-tips/references/hall.md'), '# 走廊\n## 她站多远\n写清她离墙多远。\n');
    await fs.writeFile(file, '---\ntitle: 灯光\nabout: 一盏灯怎么写\nmodels: sdxl\n---\n# 灯光\n\n## 先这样做\n只写一盏主灯。\n');
    const call = async (name, args) => {
        const answer = await (await page.request.post(origin + '/anomalous/mcp', { data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } })).json();
        assert.ok(answer.result && !answer.result.isError, JSON.stringify(answer.error || answer.result?.content));
    };
    await call('begin_task', { title: '走廊' });
    await call('get_toolbox', { skill: 'card:lamp' });
    await call('get_toolbox', { skill: 'pack:smoke-tips/hall' });
    await rail('#anomalous-ai-btn');
    const names = loc('#anomalous-ai-panel .anomalous-card-seen-link');
    await names.first().waitFor();
    assert.equal(await names.first().textContent(), '灯光');
    assert.match(await names.nth(1).textContent(), /走廊/);
    assert.match(await loc('#anomalous-ai-panel .anomalous-card-seen-line').first().textContent(), /^AI 看过的卡：/);

    const preview = loc('#anomalous-card-seen');
    await names.first().hover();
    await preview.getByText('只写一盏主灯。').waitFor();
    for (const words of ['一盏灯怎么写', '你添加的卡片 · 写给 SDXL', '点一下看全文，觉得不对也能关掉它']) assert.ok(await preview.getByText(words).isVisible(), words);
    assert.equal(await preview.locator('h3').count(), 0, 'its name stands once');
    await check('#anomalous-card-seen');
    await page.mouse.move(2, 2);
    await preview.waitFor({ state: 'hidden' });

    const window_ = loc('.anomalous-ai-connect-dialog:has(.anomalous-card-seen-page)');
    await names.first().click();
    await window_.getByText('只写一盏主灯。').waitFor();
    assert.equal(await preview.isVisible(), false);
    assert.ok(await window_.getByText('不等于照着做了', { exact: false }).isVisible());
    await check('.anomalous-ai-connect-dialog');
    const saved = page.waitForResponse(answer => answer.url().endsWith('/anomalous/ai_blocks') && answer.request().method() === 'POST');
    await window_.getByRole('switch').click();
    await saved;
    await window_.getByText('已经关掉，AI 以后不再看它', { exact: false }).waitFor();
    await page.keyboard.press('Escape');
    await window_.waitFor({ state: 'detached' });

    await fs.writeFile(file, '# 灯光\n改过的写法。\n');
    const later = new Date(Date.now() + 60000);
    await fs.utimes(file, later, later);
    await names.first().click();
    await window_.getByText('改过的写法。').waitFor();
    assert.ok(await window_.getByText('这张卡改过', { exact: false }).isVisible(), 'not what the AI read then');
    assert.equal(await window_.getByRole('switch').isChecked(), false);
    await window_.getByRole('button', { name: '改一改', exact: true }).click();
    const editor = loc('.anomalous-ai-connect-dialog:has(.anomalous-card-edit)');
    await page.waitForFunction(() => document.querySelector('.anomalous-card-edit textarea')?.disabled === false);
    await editor.locator('textarea').fill('# 灯光\n在这里又改了一次。');
    await editor.getByRole('button', { name: '保存', exact: true }).click();
    await editor.waitFor({ state: 'detached' });
    await window_.getByText('在这里又改了一次。').waitFor();
    assert.ok(await window_.getByText('存好了', { exact: false }).isVisible());
    assert.equal(await window_.getByRole('button', { name: '恢复原样', exact: true }).count(), 0, 'none of AMB\'s to go back to');
    await check('.anomalous-ai-connect-dialog');
    await page.keyboard.press('Escape');
    await window_.waitFor({ state: 'detached' });

    await names.nth(1).click();
    await window_.getByText('开关管整个资料包', { exact: false }).waitFor();
    assert.ok(await window_.getByText('写清她离墙多远。').isVisible());
    await page.keyboard.press('Escape');
    await window_.waitFor({ state: 'detached' });
}

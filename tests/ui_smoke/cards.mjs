/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: what the AI may use, on the AI page (ui_ai_blocks.js, ui_ai_cards.js). */
import assert from 'node:assert/strict';

/** One thing shown at a time, the groups and their folds, the control library from its group, switches, a tried card met
 *  first, put in, written again and off, how to write one, a pack downloaded only after a yes, narrow.
 *  Nothing is removed (that is the real Recycle Bin). */
export async function exerciseCards(page, { rail, check }) {
    const loc = selector => page.locator(selector);
    const row = key => loc(`.anomalous-ai-split-name[data-key="${key}"]`);
    const side = loc('.anomalous-ai-split-detail');
    const title = () => side.locator('h3').textContent();
    const tab = name => page.getByRole('tab', { name, exact: true }).click();
    const saved = () => page.waitForResponse(answer => answer.url().endsWith('/anomalous/ai_blocks') && answer.request().method() === 'POST');
    await rail('#anomalous-ai-btn');
    await page.getByRole('button', { name: 'AI 能力与经验', exact: true }).first().click();
    await row('picture').waitFor();
    assert.equal(await title(), '出图', 'the first way shows by itself');
    await check('.anomalous-ai-blocks');
    assert.deepEqual(await side.locator('.anomalous-way-step figcaption').allTextContents(), ['你说一句话', '一张新图'], 'what it does, drawn');
    assert.ok(await side.getByText('帮我画一张：', { exact: false }).isVisible(), 'and what to say to the AI');
    assert.equal(await side.getByRole('button', { name: '复制', exact: true }).count(), 1);
    await row('control_pose').click();
    await check('.anomalous-ai-blocks');
    assert.equal(await side.locator('.anomalous-way-step').count(), 3, 'from the picture over its skeleton to the new one');
    await row('picture').click();
    const helpers = loc('[data-fold="process"]'), open = fold => fold.evaluate(node => node.open);
    assert.deepEqual(await loc('.anomalous-ai-split-list h3').allTextContents(), ['出图与重绘', '控姿势与构图', '精修与放大']);
    if (await helpers.count()) assert.equal(await open(helpers), false, 'the helpers start folded');
    await page.getByRole('button', { name: '打开控制素材库', exact: true }).click();
    const library = loc('.anomalous-pose-picker');
    await library.waitFor();
    assert.equal(await page.getByRole('tab', { name: '姿势', exact: true }).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Escape');
    await library.waitFor({ state: 'detached' });
    assert.equal(await title(), '出图', 'the page is as it was under the library');
    await loc('[data-fold="missing"] > summary').click();
    await loc('.anomalous-ai-split-row.is-faint .anomalous-ai-split-name').first().click();
    assert.ok(await side.locator('.anomalous-ai-block-lacks').isVisible(), 'what is missing is said');

    await tab('写词与经验');
    assert.deepEqual(await loc('.anomalous-ai-split-list h3').allTextContents(), ['推荐添加', 'AMB 默认护栏', '进阶'], 'nothing of the user\'s own yet');
    assert.equal(await title(), 'Anima 补光润色与 3D 联动', 'a tried card first, not a file to write');
    assert.equal(await row('card:anima-light-3d').locator('small').textContent(), 'Anima · 精华卡');
    await side.getByText('看原文（AI 读到的就是这些）', { exact: true }).click();
    assert.match(await side.locator('.anomalous-ai-card-text').textContent(), /## 怎么写/, 'the card can be read before it is put in');
    await check('.anomalous-ai-blocks');
    await check('.anomalous-ai-blocks');
    await row('new').click();
    assert.equal(await title(), '自己写一张（进阶）');
    assert.equal(await side.locator('.anomalous-ai-card-steps li').count(), 3);
    assert.ok(await side.getByRole('button', { name: '打开卡片文件夹', exact: true }).isVisible());
    await row('card:anima-light-3d').click();
    await side.getByRole('button', { name: '放进来', exact: true }).click();
    await side.getByText('加好了，下个任务起 AI 就能用。').waitFor();
    const toggle = side.getByRole('switch');
    assert.equal(await toggle.isChecked(), true, 'the same card stays on show, now with its switch');
    assert.equal(await title(), 'Anima 补光润色与 3D 联动');
    assert.equal(await loc('.anomalous-ai-split-list h3').first().textContent(), '已启用');
    await writeAgain(page, { side, row, check });
    const answer = saved();
    await toggle.click();
    await answer;
    await page.waitForFunction(() => document.querySelector('.anomalous-ai-split-detail [role="switch"]')?.checked === false);
    const listed = await page.evaluate(async () => (await (await fetch('/anomalous/ai_blocks')).json()).skills.find(item => item.kind === 'card'));
    assert.deepEqual([listed.name, listed.on, listed.models], ['card:anima-light-3d', false, ['Anima']]);
    await page.getByRole('button', { name: '批量开关', exact: true }).click();
    assert.ok(await loc('.anomalous-ai-split-list [role="switch"]').count() >= 3, 'every switch in the list');
    await check('.anomalous-ai-blocks');
    await page.getByRole('button', { name: '完成', exact: true }).click();

    let asked = 0;
    page.on('request', request => { if (request.url().endsWith('/anomalous/skill_packs')) asked++; });
    await loc('.anomalous-ai-split-name[data-key^="pack:"]').first().click();
    await side.getByRole('button', { name: /^补齐完整版/ }).click();
    await check('.anomalous-dialog-overlay');
    await loc('.anomalous-dialog-overlay').getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(asked, 0, 'nothing is asked for before the yes');

    const before = page.viewportSize();
    try {
        await page.setViewportSize({ width: 560, height: 820 });
        await loc('.anomalous-ai-split.is-narrow').waitFor();
        await check('.anomalous-ai-blocks');
        await tab('出图方法');
        await row('picture').click();
        assert.ok(await row('picture').evaluate(node => node.parentElement.nextElementSibling?.classList.contains('anomalous-ai-split-detail')), 'it opens under its name');
        await check('.anomalous-ai-blocks');
        await row('picture').click();
        assert.equal(await side.isVisible(), false);
    } finally { await page.setViewportSize(before); }
    await loc('.anomalous-ai-archive.is-ways .anomalous-copilot-back').click(); // the page as the next step expects it
    await loc('#anomalous-ai-panel .anomalous-copilot-rail').waitFor();
}

/** A card of AMB's written again: unsaved words are asked about, a saved one says it is the user's own and can be taken
 *  back (only asked for here: a yes fills the real Recycle Bin), and written as it was it is AMB's again. */
async function writeAgain(page, { side, row, check }) {
    const dialog = page.locator('.anomalous-ai-connect-dialog:has(.anomalous-card-edit)'), box = dialog.locator('textarea');
    const ask = page.locator('.anomalous-dialog-overlay'), restore = side.getByRole('button', { name: '恢复原样', exact: true });
    const press = (place, name) => place.getByRole('button', { name, exact: true }).click();
    const opened = async () => {
        await press(side, '改一改');
        await page.waitForFunction(() => document.querySelector('.anomalous-card-edit textarea')?.disabled === false);
    };
    assert.equal(await restore.count(), 0, 'nothing to take back yet');
    await opened();
    const shipped = await box.inputValue();
    assert.match(shipped, /## 怎么写/);
    assert.doesNotMatch(shipped, /^---/, 'only what the AI reads');
    await check('.anomalous-ai-connect-dialog');
    assert.ok(await dialog.evaluate(node => node.scrollHeight <= node.clientHeight + 1), 'only the box scrolls, so the buttons never hide the line being written');
    await box.fill(`${shipped}\n我自己加的一句。`);
    await page.keyboard.press('Escape');
    await ask.getByText('还没保存', { exact: false }).waitFor();
    await check('.anomalous-dialog-overlay');
    await press(ask, '接着改');
    assert.match(await box.inputValue(), /我自己加的一句/);
    await press(dialog, '保存');
    await dialog.waitFor({ state: 'detached' });
    await side.getByText('存好了', { exact: false }).waitFor();
    assert.ok(await side.getByText('你改过这张卡', { exact: false }).isVisible());
    assert.equal(await row('card:anima-light-3d').locator('small').textContent(), '你改过');
    await check('.anomalous-ai-blocks');
    await restore.click();
    await ask.getByText('放进回收站', { exact: false }).waitFor();
    await press(ask, '取消');
    await opened();
    assert.match(await box.inputValue(), /我自己加的一句/);
    await box.fill(shipped);
    await page.keyboard.press('Control+s');
    await dialog.waitFor({ state: 'detached' });
    await restore.waitFor({ state: 'detached' });
}

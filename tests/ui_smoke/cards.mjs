/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: what the AI may use, on the AI page (ui_ai_blocks.js, ui_ai_cards.js). */
import assert from 'node:assert/strict';

/** One thing shown at a time, switches, a tried card put in and off and on, a pack downloaded only after a yes, narrow.
 *  Nothing is removed (that is the real Recycle Bin). */
export async function exerciseCards(page, { rail, check }) {
    const loc = selector => page.locator(selector);
    const row = key => loc(`.anomalous-ai-split-name[data-key="${key}"]`);
    const side = loc('.anomalous-ai-split-detail');
    const title = () => side.locator('h3').textContent();
    const tab = name => page.getByRole('tab', { name, exact: true }).click();
    const saved = () => page.waitForResponse(answer => answer.url().endsWith('/anomalous/ai_blocks') && answer.request().method() === 'POST');
    await rail('#anomalous-ai-btn', 'ai');
    await page.getByRole('button', { name: 'AI 能用的出图方法', exact: true }).first().click();
    await row('picture').waitFor();
    assert.equal(await title(), '出图', 'the first way shows by itself');
    await check('.anomalous-ai-blocks');
    await loc('summary.anomalous-ai-split-title').click();
    await loc('.anomalous-ai-split-row.is-faint .anomalous-ai-split-name').first().click();
    assert.ok(await side.locator('.anomalous-ai-block-lacks').isVisible(), 'what is missing is said');

    await tab('建议和卡片');
    assert.equal(await title(), '写一张新的');
    await row('card:anima-light-3d').click();
    await check('.anomalous-ai-blocks');
    await side.getByRole('button', { name: '放进来', exact: true }).click();
    await side.getByText('加好了，下个任务起 AI 就能用。').waitFor();
    const toggle = side.getByRole('switch');
    assert.equal(await toggle.isChecked(), true, 'the same card stays on show, now with its switch');
    const answer = saved();
    await toggle.click();
    await answer;
    await page.waitForFunction(() => document.querySelector('.anomalous-ai-split-detail [role="switch"]')?.checked === false);
    const listed = await page.evaluate(async () => (await (await fetch('/anomalous/ai_blocks')).json()).skills.find(item => item.kind === 'card'));
    assert.deepEqual([listed.name, listed.on, listed.models], ['card:anima-light-3d', false, ['Anima']]);
    await page.getByRole('button', { name: '管理', exact: true }).click();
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
        await tab('出图方法');
        await row('picture').click();
        assert.ok(await row('picture').evaluate(node => node.parentElement.nextElementSibling?.classList.contains('anomalous-ai-split-detail')), 'it opens under its name');
        await check('.anomalous-ai-blocks');
        await row('picture').click();
        assert.equal(await side.isVisible(), false);
    } finally { await page.setViewportSize(before); }
    await loc('.anomalous-ai-archive.is-ways .anomalous-copilot-back').click(); // the page as the next step expects it
    await loc('.anomalous-ai-archive-new').waitFor();
}

/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI: the user's own cards on the AI page (ui_ai_cards.js). */
import assert from 'node:assert/strict';

/** A tried card put in, switched off and on, a downloaded pack only after a yes. Nothing is removed (that is the real Recycle Bin). */
export async function exerciseCards(page, { rail, check }) {
    const loc = selector => page.locator(selector);
    const block = name => loc('.anomalous-ai-block.is-card').filter({ hasText: name });
    await rail('#anomalous-ai-btn', 'ai');
    await page.getByRole('button', { name: 'AI 能用的出图方法', exact: true }).first().click();
    await loc('.anomalous-ai-blocks-skills > summary').click();
    await loc('.anomalous-ai-blocks-job.is-offers').scrollIntoViewIfNeeded();
    await check('.anomalous-ai-blocks');

    const name = 'Anima 补光润色与 3D 联动';
    await block(name).getByRole('button', { name: '放进来', exact: true }).click();
    await page.getByText(`「${name}」加好了，下个任务起 AI 就能用。`, { exact: true }).waitFor();
    const toggle = block(name).locator('.anomalous-ai-block-switch-wrap input');
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), true);
    const saved = page.waitForResponse(answer => answer.url().endsWith('/anomalous/ai_blocks') && answer.request().method() === 'POST');
    await toggle.click();
    await saved;
    await page.waitForFunction(() => document.querySelector('.anomalous-ai-block.is-card .anomalous-ai-block-switch-wrap input')?.checked === false);
    const listed = await page.evaluate(async () => (await (await fetch('/anomalous/ai_blocks')).json()).skills.find(item => item.kind === 'card'));
    assert.deepEqual([listed.name, listed.on, listed.models], ['card:anima-light-3d', false, ['Anima']]);
    await block(name).locator('.anomalous-ai-block-open').first().click();
    await check('.anomalous-ai-blocks');

    let asked = 0;
    page.on('request', request => { if (request.url().endsWith('/anomalous/skill_packs')) asked++; });
    await loc('.anomalous-ai-block.is-card').getByRole('button', { name: /^补齐完整版/ }).first().click();
    await check('.anomalous-dialog-overlay');
    await loc('.anomalous-dialog-overlay').getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(asked, 0, 'nothing is asked for before the yes');
    await loc('.anomalous-ai-archive.is-ways .anomalous-copilot-back').click(); // the page as the next step expects it
    await loc('.anomalous-ai-archive-new').waitFor();
}

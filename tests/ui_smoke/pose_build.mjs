/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI with a private graph and input directory. */
import assert from 'node:assert/strict';

/** The pose editor's Build row: a press, a slider, one of two people, undone and saved with the pose; and AMB's own poses in it from then
 *  on, on the cards, in the editor and on the canvas, until that is taken back. */
export async function exercisePoseBuild(page, { shell, check }) {
    const loc = s => page.locator(s), panel = loc('#anomalous-pose-panel');
    const stage = panel.locator('.anomalous-pose-editor .anomalous-pose-stage'), row = panel.locator('.is-build');
    const button = name => panel.getByRole('button', { name, exact: true });
    const card = id => loc(`.anomalous-pose-pick[data-id="${id}"]`), go = panel.locator('.anomalous-pose-use-go');
    const state = panel.locator('.anomalous-pose-editor-heading .anomalous-pose-badge');
    const joints = where => where.locator('svg [data-joint]').evaluateAll(dots => dots.map(dot => [+dot.getAttribute('cx'), +dot.getAttribute('cy')].map(n => Math.round(n * 10) / 10)));
    const at = () => joints(stage), legs = p => (p[13][1] - p[11][1]) / (p[11][1] - p[1][1]);
    const open = async () => { await shell(); await page.evaluate(() => window.anomalousBrowserInstance.goTo('poses')); await loc('.anomalous-pose-chip').first().click(); await loc('.anomalous-pose-pick').first().waitFor(); };
    const edit = async id => { await card(id).click(); await button('改姿势').click(); await stage.waitFor(); };
    const pressed = () => row.locator('.anomalous-pose-people [aria-pressed="true"]').allTextContents();
    await page.setViewportSize({ width: 1536, height: 760 });
    await page.evaluate(() => { window.app.graph.clear(); localStorage.removeItem('anomalous_pose_build'); });
    await open();

    await edit('relaxed');
    const drawn = await at();
    await button('体型').click();
    assert.deepEqual(await pressed(), ['原样']);
    assert.equal(await button('以后都用这个体型').isVisible(), false, 'nothing to keep yet');
    await button('二次元女孩').click();
    const girl = await at();
    assert.ok(legs(girl) > legs(drawn) * 1.2, 'longer legs');
    assert.ok(Math.abs(Math.max(girl[10][1], girl[13][1]) - Math.max(drawn[10][1], drawn[13][1])) < 1, 'on the same ground');
    assert.equal(await state.textContent(), '未保存');
    // Even out leaves a build alone.
    await button('理顺比例').click();
    assert.deepEqual(await at(), girl);
    await check('#anomalous-pose-panel');
    await page.setViewportSize({ width: 1280, height: 720 });
    await check('#anomalous-pose-panel');
    await page.setViewportSize({ width: 1536, height: 760 });
    // Somebody small stands on the same ground with a larger head; somebody big is as tall and wider.
    const width = (p, a, b) => Math.abs(p[a][0] - p[b][0]), floor = p => Math.max(p[10][1], p[13][1]);
    await button('小个子').click();
    const small = await at();
    assert.deepEqual(await pressed(), ['小个子']);
    assert.ok(Math.abs(floor(small) - floor(drawn)) < 1 && small[0][1] > drawn[0][1] + 20 && width(small, 16, 17) > width(drawn, 16, 17) * 1.3, 'small');
    assert.equal(await row.getByLabel('个头').inputValue(), '0.8');
    await check('#anomalous-pose-panel');
    await button('大块头').click();
    const big = await at();
    assert.ok(Math.abs(floor(big) - floor(drawn)) < 1 && width(big, 2, 5) > width(drawn, 2, 5) * 1.35, 'big');
    await button('二次元女孩').click();
    assert.deepEqual(await at(), girl);
    // A slider goes on from there; back at "as drawn" nothing is left to save.
    const leg = row.getByLabel('腿长');
    await leg.fill('1.4');
    assert.ok(legs(await at()) > legs(girl));
    assert.deepEqual(await pressed(), []);
    await page.keyboard.press('Control+z');
    assert.deepEqual([await at(), await leg.inputValue()], [girl, '1.25']);
    await button('原样').click();
    assert.deepEqual(await at(), drawn);
    assert.equal(await panel.locator('.anomalous-pose-editor-heading .is-draft:visible').count(), 0);

    // Kept for all: this pose has nothing to save any more, the cards and the canvas have it too, a pose of one's own does not change.
    await button('二次元女孩').click();
    await button('以后都用这个体型').click();
    assert.equal(await button('以后都用这个体型').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await at(), girl);
    assert.equal(await panel.locator('.anomalous-pose-editor-heading .is-draft:visible').count(), 0);
    await check('#anomalous-pose-panel');
    await button('返回').click();
    assert.equal(await card('relaxed').locator('.anomalous-pose-badge.is-draft').isVisible(), false);
    const [listed, pockets] = [await joints(card('relaxed')), await joints(card('pockets'))];
    assert.ok(legs(listed) > legs(drawn) * 1.2 && legs(pockets) > 1.5, 'on the cards');
    await check('#anomalous-pose-panel');
    await card('pockets').click();
    await go.click();
    await page.waitForFunction(() => window.app.graph._nodes.length === 1);
    await panel.waitFor({ state: 'hidden' }); // the window goes once it is placed
    const placed = await page.evaluate(async () => (await fetch('/anomalous/poses/placed?image=' + window.app.graph._nodes[0].widgets.find(w => w.name === 'image').value)).json());
    assert.deepEqual([placed.id, placed.build], ['pockets', [{ leg: 1.25, shoulders: .82, hips: 1.35, head: 1, size: 1 }]]);

    // One of two people, saved with the pose; then AMB's own as drawn again, the saved one as it was saved.
    await open();
    await edit('high_five');
    await button('体型').click();
    const both = await at();
    await row.getByLabel('换谁的体型').selectOption({ label: '人物 2' });
    await button('原样').click();
    const mixed = await at();
    assert.deepEqual([mixed.slice(8, 14), mixed.slice(26, 32).join() === both.slice(26, 32).join()], [both.slice(8, 14), false]);
    assert.ok(Math.hypot(mixed[7][0] - mixed[22][0], mixed[7][1] - mixed[22][1]) < Math.hypot(both[7][0] - both[22][0], both[7][1] - both[22][1]) + 25, 'their hands still meet');
    await check('#anomalous-pose-panel');
    await button('存到我的').click();
    await loc('.anomalous-pose-editor-heading .is-kept').waitFor();
    await row.getByLabel('换谁的体型').selectOption({ label: '人物 1' });
    await button('以后都用这个体型').click();
    assert.equal(await page.evaluate(() => localStorage.getItem('anomalous_pose_build')), null);
    assert.deepEqual(await at(), mixed);
    await button('返回').click();
    assert.ok(legs(await joints(card('relaxed'))) < 1.4, 'as drawn again');
    const own = loc('.anomalous-pose-pick[data-id^="user:"]').first();
    const id = await own.getAttribute('data-id');
    await own.click();
    await button('改姿势').click();
    await stage.waitFor();
    await button('体型').click();
    await row.getByLabel('换谁的体型').selectOption({ label: '人物 1' });
    assert.deepEqual([await at(), await pressed()], [mixed, ['二次元女孩']]);
    // Half a figure has no legs to make longer.
    await button('返回').click();
    await edit('portrait_front');
    await button('体型').click();
    assert.deepEqual(await Promise.all(['腿长', '个头', '肩宽', '换谁的体型'].map(name => row.getByLabel(name).isVisible())), [false, false, true, false]);
    await button('返回').click();
    await page.request.delete(new URL('/anomalous/poses/' + encodeURIComponent(id), page.url()).href);
    await page.evaluate(() => window.app.graph.clear());
}

/** Runs only inside tools/ui_smoke.mjs's disposable ComfyUI with a private graph and input directory. */
import assert from 'node:assert/strict';

/** The pose editor's parts and groups, a new skeleton from nothing to saved and renamed, the switch for the body, and a skeleton on
 *  the canvas taken back, changed and put into the same node, also once its entry in the library is gone. */
export async function exercisePoseParts(page, { shell, check }) {
    const loc = s => page.locator(s), panel = loc('#anomalous-pose-panel');
    const stage = panel.locator('.anomalous-pose-editor .anomalous-pose-stage'), box = stage.locator('.anomalous-pose-group-box');
    const button = name => panel.getByRole('button', { name, exact: true });
    const card = id => loc(`.anomalous-pose-pick[data-id="${id}"]`), go = panel.locator('.anomalous-pose-use-go');
    const name = panel.locator('.anomalous-pose-editor-name'), state = panel.locator('.anomalous-pose-editor-heading .anomalous-pose-badge');
    const open = async () => { await shell(); await page.evaluate(() => window.anomalousBrowserInstance.goTo('poses')); await loc('.anomalous-pose-pick').first().waitFor(); };
    const at = () => stage.locator('svg [data-person="0"][data-joint]').evaluateAll(dots => Object.fromEntries(dots.map(dot => [dot.dataset.joint, [+dot.getAttribute('cx'), +dot.getAttribute('cy')]])));
    const moved = (a, b) => Object.keys(a).filter(i => Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]) > 1).map(Number);
    const chosen = () => stage.locator('svg circle.is-target').evaluateAll(dots => dots.map(dot => Number(dot.dataset.joint)).sort((a, b) => a - b));
    const drag = async (target, dx, dy) => {
        const b = await target.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 5 });
        await page.mouse.up();
    };
    const pictures = () => page.evaluate(() => window.app.graph._nodes.filter(n => n.type === 'LoadImage').map(n => n.widgets.find(w => w.name === 'image').value));
    const editFromMenu = () => page.evaluate(() => {
        const node = window.app.graph._nodes.find(n => n.type === 'LoadImage');
        for (const extension of window.app.extensions) for (const item of extension.getNodeMenuItems?.(node) || [])
            for (const entry of [item, ...(item?.submenu?.options || [])]) if (entry?.content === '改这个姿势') return entry.callback();
        throw new Error('no entry in the menu');
    });
    await page.setViewportSize({ width: 1536, height: 760 });
    await page.evaluate(() => window.app.graph.clear());
    await open();

    // A new skeleton left untouched is gone; a changed one waits in 我的, not saved.
    await button('新建骨架').click();
    await stage.waitFor();
    await button('返回').click();
    assert.equal(await card('blank').count(), 0);
    await button('新建骨架').click();
    await stage.waitFor();
    // An arm as one: only its joints move, the shoulder stays; Ctrl+Z takes it back in one step.
    const start = await at();
    await button('左边手臂').click();
    assert.equal(await button('左边手臂').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await chosen(), [2, 3, 4]);
    await check('#anomalous-pose-panel');
    await drag(box.locator('.is-knob'), -60, 50);
    assert.deepEqual(moved(start, await at()), [3, 4]);
    await stage.locator('[data-joint="7"]').click({ modifiers: ['Shift'] });
    assert.deepEqual(await chosen(), [2, 3, 4, 7]);
    await page.keyboard.press('Escape');
    assert.deepEqual(await chosen(), []);
    assert.equal(await stage.isVisible(), true, 'Esc lets go of the joints first');
    // Shift and a drag over nothing takes what is in the band.
    const [hip, foot] = [await stage.locator('[data-joint="8"]').boundingBox(), await stage.locator('[data-joint="13"]').boundingBox()];
    await page.keyboard.down('Shift');
    await page.mouse.move(hip.x - 50, hip.y - 12);
    await page.mouse.down();
    await page.mouse.move(foot.x + 60, foot.y + 30, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    assert.deepEqual(await chosen(), [8, 9, 10, 11, 12, 13]);
    await button('全身').click();
    const before = await at();
    await drag(box.locator('.is-corner').nth(2), -40, -60);
    const smaller = await at();
    assert.ok(smaller[10][1] - smaller[0][1] < before[10][1] - before[0][1] - 20, 'a corner makes the whole figure smaller');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await at(), before);
    // Smaller, its foot still reaches past the frame it lies in, which nobody sees; a knee pulled up on the chest comes down again.
    const size = panel.locator('.anomalous-pose-slider input[type=range]').first(), dot = i => stage.locator(`[data-joint="${i}"]`);
    await page.keyboard.press('Escape');
    await size.fill('0.6');
    const little = await at(), unit = (await stage.boundingBox()).width / 832;
    await drag(dot(13), 262 * unit, -270 * unit);
    const wide = await at();
    assert.ok(wide[13][0] > 832 * .8 + 30, 'the foot is at ' + wide[13]);
    assert.deepEqual(moved(little, wide).filter(i => i < 12), []);
    assert.equal(await size.inputValue(), '1', 'as it is now is its size');
    await drag(dot(12), -130 * unit, -150 * unit);
    const up = await at();
    assert.ok(up[12][1] < up[11][1] - 60, 'the knee is up');
    await check('#anomalous-pose-panel');
    await drag(dot(12), 90 * unit, 250 * unit);
    const down = await at();
    assert.ok(down[12][1] > down[11][1] + 60, 'and down');
    assert.ok(Math.hypot(down[13][0] - up[13][0], down[13][1] - up[13][1]) < Math.hypot(down[12][0] - up[12][0], down[12][1] - up[12][1]) * .7, 'the foot stays about where it was');
    await check('#anomalous-pose-panel');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Control+z');
    assert.deepEqual(await at(), before);
    await page.keyboard.press('Control+Shift+z');
    await button('返回').click();
    await card('blank').locator('.anomalous-pose-badge.is-draft').waitFor();
    // Named in place and saved with Ctrl+S; renamed after, it is the same pose.
    await button('改姿势').click();
    await name.fill('走查姿势');
    await page.keyboard.press('Control+s');
    await loc('.anomalous-pose-editor-heading .is-kept').waitFor();
    await card('blank').waitFor({ state: 'detached' });
    const mine = () => loc('.anomalous-pose-pick[data-id^="user:"]').evaluateAll(picks => picks.map(pick => pick.querySelector('.anomalous-pose-card-title').textContent));
    await page.waitForFunction(() => [...document.querySelectorAll('.anomalous-pose-card-title')].some(title => title.textContent === '走查姿势'));
    const count = (await mine()).length;
    await name.fill('走查改名');
    assert.equal(await state.textContent(), '未保存');
    await button('保存').click();
    await loc('.anomalous-pose-editor-heading .is-kept').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.anomalous-pose-pick:not(.is-draft) .anomalous-pose-card-title')].some(title => title.textContent === '走查改名'));
    assert.equal((await mine()).length, count);
    assert.equal(await button('保存').isDisabled(), true);
    // The body is switched off on the stage and on every card, and stays so.
    assert.ok(await panel.locator('.anomalous-pose-body').count());
    await panel.locator('.anomalous-pose-zoom-body').click();
    assert.equal(await panel.locator('.anomalous-pose-body').count(), 0);
    await button('返回').click();
    assert.equal(await panel.locator('.anomalous-pose-body').count(), 0);
    await check('#anomalous-pose-panel');
    await panel.locator('.anomalous-control-body').click();
    assert.ok(await panel.locator('.anomalous-pose-body').count() > 1, 'the cards and the large one');

    // On the canvas, then taken back from the node's own menu: the change goes into that very node.
    await go.click();
    await page.waitForFunction(() => window.app.graph._nodes.length === 1);
    const [first] = await pictures();
    await editFromMenu();
    await stage.waitFor();
    assert.equal(await name.inputValue(), '走查改名');
    assert.equal(await state.textContent(), '已保存', 'as it lies on the canvas is as it was saved');
    await button('右边手臂').click();
    await drag(box.locator('.is-knob'), -60, 50);
    const pose = await at();
    await go.filter({ hasText: '换成这个' }).click();
    await page.waitForFunction(file => window.app.graph._nodes[0].widgets[0].value !== file, first);
    assert.equal((await pictures()).length, 1);
    // Its entry gone from the library, the picture still says how it stood.
    await open();
    const id = await panel.locator('.anomalous-pose-pick[aria-pressed="true"]').getAttribute('data-id').catch(() => null)
        || await loc('.anomalous-pose-pick', { hasText: '走查改名' }).first().getAttribute('data-id');
    assert.equal((await page.request.delete(new URL('/anomalous/poses/' + encodeURIComponent(id), page.url()).href)).ok(), true);
    await editFromMenu();
    await stage.waitFor();
    await page.waitForFunction(() => document.querySelector('.anomalous-pose-editor-name')?.value === '画布上的姿势');
    assert.equal(await state.textContent(), '未保存');
    assert.deepEqual(moved(pose, await at()), []);
    await check('#anomalous-pose-panel');
    await button('返回').click();
    await card('blank').click({ button: 'right' });
    await loc('.anomalous-action-menu').getByText('删除').click();
    await card('blank').waitFor({ state: 'detached' });
    await page.evaluate(() => window.app.graph.clear());
}

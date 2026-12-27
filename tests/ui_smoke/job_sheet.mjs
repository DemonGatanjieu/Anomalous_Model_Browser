/** The job sheet with the Prompts page beside it, in ComfyUI's real page just loaded: a frame written on the left shows on
 * the right, the sheet starts, what it made, a picked picture, pictures gone since, back and forth between the last
 * sheet and the next. No model runs: the sheet's routes answer here. Only inside tools/ui_smoke.mjs. */
import assert from 'node:assert/strict';

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="340" height="512"><rect width="340" height="512" fill="#4a5568"/></svg>';

export async function exerciseJobSheet(page, { check }) {
    const panel = page.locator('#anomalous-job-sheet-panel');
    const press = name => panel.getByRole('button', { name, exact: true }).click();
    const names = () => panel.locator('.anomalous-js-result-words').allTextContents();
    const cards = panel.locator('.anomalous-js-picture');
    const lines = () => panel.locator('.anomalous-js-frame-own').allTextContents();
    let sheet = null;
    let there = true;
    const made = frame => sheet.runs.filter(([row]) => row === frame).map(([, round]) => ({ round, run: round, outcome: 'ok',
        ...(there ? { pictures: [{ type: 'image', filename: `sheet_${frame}_${round}.png`, subfolder: '', folder: 'output' }] } : { pictures: [], gone: 1 }) }));
    const answers = {
        '': () => ({ sheet }),
        '/start': ({ rows, title }) => {
            const runs = rows.flatMap((row, at) => Array.from({ length: row.count }, (_, turn) => [at, turn]));
            sheet = { id: 'smokesheet01', by: 'user', title, state: 'running', page: 'another-page', stale: false, want: null, note: '', rows, runs, pause: 0,
                same_seeds: false, at: 0, now: 0, done: 0, total: runs.length, pictures: 0, failed: 0, last: [], pending: [], finals: {}, made_rev: 0 };
            return { sheet };
        },
        '/results': () => ({ id: sheet.id, finals: sheet.finals, frames: sheet.rows.map((row, at) => ({ row: at, label: row.label || '', rounds: sheet.done ? made(at) : [] })) }),
        '/final': ({ row, picture }) => {
            const { [row]: _, ...rest } = sheet.finals;
            sheet = { ...sheet, finals: picture ? { ...rest, [row]: picture } : rest };
            return { sheet };
        },
    };
    const ours = url => url.pathname.startsWith('/anomalous/job_sheet') || ['/anomalous/snapshot_check', '/anomalous/output_thumbnail'].includes(url.pathname);
    await page.route(ours, (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname.endsWith('snapshot_check')) return route.fulfill({ json: { problems: [] } });
        if (pathname.endsWith('output_thumbnail')) return route.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
        return route.fulfill({ json: answers[pathname.slice('/anomalous/job_sheet'.length)](route.request().postDataJSON() || {}) });
    });
    const word = () => page.evaluate(async detail => (await import('/scripts/api.js')).api.dispatchEvent(new CustomEvent('anomalous.job_sheet', { detail })), { sheet });
    const open = () => page.evaluate(async () => (await import('/extensions/Anomalous_Model_Browser/modules/ui_job_sheet.js')).openJobSheet());
    const beside = frame => page.locator('#anomalous-container').getByText(`任务单 · 第 ${frame} 格`, { exact: true }).waitFor();

    // The first thing done in the page: the sheet opens the Prompts page by itself, on its frame.
    await open();
    await beside(1);
    assert.equal(await panel.getByRole('button', { name: '看上次的结果', exact: true }).count(), 0, 'no last sheet, no way to it');
    for (const thing of ['red umbrella', 'blue hat']) {
        await panel.locator('.anomalous-js-frame-add').click();
        await page.locator('#anomalous-container').getByPlaceholder('接着写，回车加上').first().fill(thing);
        await page.keyboard.press('Enter');
        await panel.locator('.anomalous-js-frame-text mark').getByText(thing).waitFor();
    }
    await beside(3);
    assert.deepEqual(await lines(), ['照画布原样', 'red umbrella', 'blue hat, red umbrella'], 'a line a frame: what it changes');
    assert.equal(await panel.locator('.anomalous-js-field-box.is-negative').innerText().then(said => said.includes('和第 1 格一样')), true);
    assert.equal(await panel.getByRole('button', { name: '宽屏看图', exact: true }).count(), 0, 'nothing to look at yet');
    await check('#anomalous-job-sheet-panel');

    // A line pressed takes the left along, ⋯ moves the frame and gives it runs, the foot's settings let a box go and take it back.
    await panel.locator('.anomalous-js-frame-line').nth(1).click();
    await beside(2);
    const more = async (name) => {
        await panel.locator('.anomalous-js-frame-head .anomalous-js-icon').click();
        await page.locator('.anomalous-popup-menu').getByText(name, { exact: true }).click();
    };
    await more('往后挪一格');
    await beside(3);
    await more('往前挪一格');
    await beside(2);
    for (const [typed, total] of [['4', 6], ['1', 3]]) {
        await more('只改这一格跑几次');
        await page.keyboard.type(typed);
        await page.keyboard.press('Enter');
        await panel.getByText(`共 ${total} 张`, { exact: true }).waitFor();
    }
    await panel.locator('.anomalous-js-settings-line').click();
    const negative = panel.locator('.anomalous-js-box-pick').filter({ hasText: '反向' });
    await negative.click();
    assert.equal(await panel.locator('.anomalous-js-field-box').count(), 1);
    await check('#anomalous-job-sheet-panel');
    await negative.click();
    assert.equal(await panel.locator('.anomalous-js-field-box').count(), 2);
    await panel.locator('.anomalous-js-settings-line').click();
    await press('开始');
    await panel.getByRole('button', { name: '暂停', exact: true }).waitFor();
    assert.equal(sheet.rows.length, 3);

    // It ends: how it went in the head, a picture a frame, each frame called what it alone has.
    sheet = { ...sheet, state: 'done', now: null, at: 3, done: 3, pictures: 3, made_rev: 3 };
    await word();
    await cards.nth(2).waitFor();
    assert.equal(await panel.locator('.anomalous-job-sheet-who').innerText(), '跑完了 · 出图 3 张');
    assert.deepEqual((await names()).slice(1), ['red umbrella', 'blue hat, red umbrella'], 'the third was copied from the second, its own word first');
    assert.equal(await panel.locator('.anomalous-job-sheet-progress').count(), 0);
    assert.equal(await panel.getByText('只看选中的', { exact: true }).count(), 0, 'nothing picked, no switch');
    await check('#anomalous-job-sheet-panel');

    // Wide view, all in one grid: AMB's window does not stay over it.
    await press('宽屏看图');
    await page.locator('#anomalous-container').waitFor({ state: 'hidden' });
    await panel.getByRole('radio', { name: '全部平铺', exact: true }).click();
    await check('#anomalous-job-sheet-panel');
    await panel.getByRole('radio', { name: '按格看', exact: true }).click();
    await press('收回侧栏');
    await panel.getByRole('button', { name: '宽屏看图', exact: true }).waitFor();

    // Picked: its words can be kept, the picked ones seen alone; unpicked, all of it again.
    await cards.nth(1).locator('.anomalous-js-star').click();
    await panel.getByRole('button', { name: '存这格的词', exact: true }).waitFor();
    await panel.getByRole('radio', { name: '只看选中的', exact: true }).click();
    assert.equal(await cards.count(), 1);
    await check('#anomalous-job-sheet-panel');
    await cards.first().locator('.anomalous-js-star.is-on').click();
    await cards.nth(2).waitFor();

    // Closed and opened: the next sheet, the last one's pictures a press away; gone from the folder, that is said.
    await panel.locator('.anomalous-job-sheet-icon').click();
    await panel.waitFor({ state: 'detached' });
    there = false;
    await open();
    await beside(2);
    await press('看上次的结果');
    await panel.getByText('跑完了 · 图已不在', { exact: true }).waitFor();
    assert.equal(await panel.getByText('1 张图已不在', { exact: true }).count(), 3);
    assert.equal(await cards.count(), 0, 'no empty boxes');
    await check('#anomalous-job-sheet-panel');

    // Changed and run again: its own frames come back unasked; frames written since are asked about, and kept on no.
    await press('改一改再跑');
    await beside(1);
    await panel.locator('.anomalous-js-frame-add').click();
    await press('看上次的结果');
    await press('改一改再跑');
    const ask = page.locator('.anomalous-ask-box').filter({ hasText: '有上一单没跑过的词' });
    await ask.getByRole('button', { name: '取消', exact: true }).click();
    await ask.waitFor({ state: 'detached' });
    await press('新开一单');
    await beside(4);
    await panel.locator('.anomalous-job-sheet-icon').click();
    await page.locator('.anomalous-ask-box').getByRole('button', { name: '不要了', exact: true }).click();
    await panel.waitFor({ state: 'detached' });
    await page.unroute(ours);
}

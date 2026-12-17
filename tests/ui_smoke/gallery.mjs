/** Synthetic PNG in the disposable host. Test actual local API writes, masking and navigation. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { crc32 } from 'node:zlib';

function chunk(name, data) {
    const text = Buffer.from('tEXt' + name + '\0' + data);
    const length = Buffer.alloc(4), crc = Buffer.alloc(4);
    length.writeUInt32BE(text.length - 4);
    crc.writeUInt32BE(crc32(text));
    return Buffer.concat([length, text, crc]);
}

export async function galleryFixture(base) {
    const dir = path.join(base, 'output');
    await fs.mkdir(dir, { recursive: true });
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    // The image workbench reads a reusable workflow from this PNG's metadata.
    const workflow = {
        last_node_id: 1, last_link_id: 0, links: [], groups: [], config: {}, version: 0.4,
        extra: { anomalous_hashes: { '2_old-name.sft': { hash: 'a'.repeat(64) } } },
        nodes: [{ id: 1, type: 'CLIPTextEncode', pos: [0, 0], size: [320, 100], flags: {},
            order: 0, mode: 0, inputs: [], outputs: [], properties: {}, widgets_values: ['test tag'] }],
    };
    const png = Buffer.concat([image.subarray(0, 33), chunk('workflow', JSON.stringify(workflow)),
        chunk('parameters', 'test, nsfw <lora:smoke:1>\nNegative prompt: noise\nSteps: 12, Model: alpha'), image.subarray(33)]);
    await fs.writeFile(path.join(dir, 'amb-smoke.png'), png);

    // Catalogue stub in the disposable host only. No inference or model loader.
    const models = path.join(base, 'models', 'loras');
    await fs.mkdir(models, { recursive: true });
    await fs.writeFile(path.join(models, 'smoke.sft'), Buffer.alloc(0));
    await fs.writeFile(path.join(models, 'smoke.preview.png'), image);
    await fs.writeFile(path.join(models, 'smoke.info'), JSON.stringify({
        nsfwLevel: 2, id: 3, modelId: 7, model: { tags: ['Ink wash', 'Painting'] }, files: [{ hashes: { SHA256: 'A'.repeat(64) } }],
    }));
}

async function setVisibility(page, label) {
    await page.locator('.amb-vis-shield').click();
    await page.locator('.amb-vis-menu').getByText(label, { exact: true }).click();
}

export async function exerciseModelCover(page, check) {
    const loraChip = page.locator('.anomalous-model-types .anomalous-model-type-chip', { hasText: /^LoRA/ }).first();
    if (await loraChip.count()) await loraChip.click();
    const card = page.locator('#anomalous-grid .anomalous-card', { hasText: 'smoke' }).first();
    const img = card.locator('img').first();
    await img.waitFor();
    const open = page.locator('.amb-model-tag-open');
    const picker = page.locator('.amb-model-tag-picker');
    await open.click();
    await check('.amb-model-tag-picker');
    for (const name of ['Ink wash', 'Painting']) await picker.getByRole('button', { name, exact: true }).click();
    await picker.locator('.amb-gf-primary').click();
    await page.locator('.amb-model-tag-open[aria-pressed=true]').waitFor();
    await open.click();
    assert.equal(await picker.locator('[aria-pressed=true]').count(), 2, 'model tags persist in this category');
    await picker.getByText('重置', { exact: true }).click();
    await page.locator('.amb-model-tag-open[aria-pressed=false]').waitFor();
    await img.waitFor();
    await setVisibility(page, '隐藏 R18+');
    // PG-13 may be revealed here. It must not be treated as an adult rating.
    const eye = card.locator('button.amb-mask-control');
    await eye.waitFor();
    assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    await eye.click();
    assert.equal(await img.getAttribute('data-amb-mask'), 'show');
    await setVisibility(page, '仅 SFW · 演示');
    await card.locator('span.amb-mask-control').waitFor();
    assert.equal(await eye.count(), 0);
    assert.equal(await img.isVisible(), false);
    await setVisibility(page, '全部显示');
    await img.waitFor();
    assert.equal(await img.getAttribute('data-amb-mask'), null);
    await card.click();
    await page.locator('.amb-model-tags').getByText('#Ink wash', { exact: true }).click();
    const search = page.locator('.anomalous-model-search input');
    assert.equal(await search.inputValue(), '#Ink wash');
    await page.waitForFunction(() => window.anomalousBrowserInstance.modelQuery === '#Ink wash');
    await img.waitFor();
    await search.fill('#Ink');
    await page.getByRole('option', { name: '#Ink wash', exact: true }).waitFor();
    await search.press('ArrowDown');
    await search.press('Enter');
    assert.equal(await search.inputValue(), '#Ink wash');
    await search.fill('');
    await search.press('Enter');
}

async function exerciseGalleryModels(page, check) {
    const filters = page.locator('.amb-gf-filters');
    const picker = page.locator('.amb-gf-picker');
    const pick = async kind => {
        await filters.locator('[data-pick="' + kind + '"]').click();
        await picker.waitFor({ state: 'visible' });
    };
    const card = file => picker.locator('[data-model-id="' + file + '"]');
    const done = () => picker.locator('.anomalous-ai-start-go').click();
    const dates = filters.locator('input[type=date]');
    const summary = filters.locator('summary');
    assert.equal(await filters.locator('input:visible').count(), 1, 'one tag search on first view');
    await summary.click();
    await filters.getByText('近 7 天', { exact: true }).click();
    assert.ok(await dates.first().inputValue());
    await summary.click();
    assert.equal(await dates.first().isVisible(), false, 'dates collapse');
    await pick('modelFiles');
    await check('.amb-gf-picker');
    await card('alpha.safetensors').click();
    await card('beta.safetensors').click();
    assert.equal(await picker.locator('.anomalous-ai-pick-chip').count(), 2, 'both bases selected');
    await done();
    await pick('loraFiles');
    await card('smoke.sft').click();
    await done();
    await pick('modelFiles');
    assert.equal(await picker.locator('.anomalous-ai-pick-chip').count(), 2, 'base selections restored');
    await card('alpha.safetensors').click();
    await page.keyboard.press('Escape');
    await picker.waitFor({ state: 'detached' });
    assert.equal(await filters.locator('.amb-gf-picked button').count(), 3, 'Escape keeps previous choices');
    assert.equal(await filters.locator('[data-pick=modelFiles] span:last-child').innerText(), '2', 'visible base count');
    assert.ok(await dates.first().inputValue());
    await filters.locator('.amb-gf-primary').click();
    await page.waitForFunction(() => !window.anomalousBrowserInstance.galleryLoading);
    await page.locator('.anomalous-gallery-card img').first().waitFor();
    await page.locator('.amb-gf-chips').getByText('清除筛选', { exact: true }).click();
    await page.waitForFunction(() => !window.anomalousBrowserInstance.galleryLoading);
    await page.locator('.amb-gf-toggle').click();
    assert.equal(await filters.locator('.amb-gf-picked button').count(), 0, 'clear removes models');
    assert.equal(await dates.first().inputValue(), '', 'clear resets dates');
}

export async function exerciseGallery(page, check, theme) {
    const loc = s => page.locator(s);
    const grid = '.anomalous-gallery-grid ';
    const img = loc(grid + '.anomalous-gallery-card img').first();
    const eye = loc(grid + 'button.amb-mask-control').first();
    const mode = label => setVisibility(page, label);
    const ready = () => page.waitForFunction(() => !window.anomalousBrowserInstance.galleryLoading);
    await ready();
    await img.waitFor();
    await loc('.amb-vis-shield').click();
    await loc('.amb-vis-menu').getByText('管理分级规则…', { exact: true }).click();
    await loc('.amb-rules .amb-vis-select').selectOption('blur');
    assert.equal(await loc('.amb-vis-shield').getAttribute('data-mode'), 'blur');
    await loc('.amb-rules .amb-vis-select').selectOption('all');
    await loc('.amb-rules .amb-gf-primary').click();
    await loc('.amb-rules').waitFor({ state: 'detached' });
    await ready();
    await img.waitFor();
    assert.equal(await loc('.amb-vis-shield').getAttribute('data-mode'), 'all');
    if (theme === 'dark') {
        await mode('模糊敏感内容');
        await ready();
        await eye.waitFor();
        // Library covers opened above Gallery still obey the shield. The eye never picks a file.
        await loc('.amb-gf-toggle').click();
        await loc('[data-pick=loraFiles]').click();
        const cover = loc('.amb-gf-picker [data-model-id="smoke.sft"]');
        const reveal = cover.locator('button.amb-mask-control');
        await reveal.waitFor();
        assert.equal(await cover.locator('img').first().getAttribute('data-amb-mask'), 'blur', 'picker respects shield');
        await reveal.click();
        assert.equal(await loc('.amb-gf-picker .anomalous-ai-pick-chip').count(), 0, 'reveal is not a pick');
        await page.keyboard.press('Escape');
        await loc('.amb-gf-picker').waitFor({ state: 'detached' });
        await page.keyboard.press('Escape');
        await loc('.amb-gf-filters').waitFor({ state: 'detached' });
        assert.match(await eye.getAttribute('title'), /R18/);
        await loc('.amb-rule-badge').click();
        await loc('.amb-rule-badge').waitFor({ state: 'detached' });
        await ready();
        await img.waitFor();
        assert.equal(await loc('.amb-rule-badge').count(), 0, 'manual correction supersedes rules');
        await loc('.anomalous-gallery-card img').first().click({ button: 'right' });
        await page.getByText('分级和标签', { exact: true }).filter({ visible: true }).first().click();
        await loc('.amb-gf-dialog select').selectOption('unknown');
        await loc('.amb-gf-dialog .amb-gf-primary').click();
        await loc('.amb-gf-dialog').waitFor({ state: 'detached' });
        await ready();
        await eye.waitFor();
        await mode('全部显示');
        await ready();
        await loc('.amb-gf-toggle').click();
        await loc('.amb-gf-dialog').getByRole('button', { name: 'R18+', exact: true }).click();
        await loc('.amb-gf-dialog .amb-gf-primary').click();
        await ready();
        await img.waitFor();
        await loc('.amb-gf-chips').getByText('清除筛选', {exact:true}).click();
        await ready();
        await loc('.amb-gf-select').click();
        await img.click();
        await loc('.amb-gf-chips .amb-gf-primary').click();
        await loc('.amb-gf-dialog select').selectOption('adult');
        await loc('.amb-gf-dialog input').first().fill('test-tag');
        await loc('.amb-gf-dialog .amb-gf-primary').click();
        await loc('.amb-gf-dialog').waitFor({state:'hidden'});
        await ready();
    }
    await mode('模糊敏感内容');
    await ready();
    await eye.waitFor();
    await eye.hover();
    assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    assert.match(await img.evaluate(node => getComputedStyle(node).filter), /blur/);
    await eye.click();
    assert.equal(await img.getAttribute('data-amb-mask'), 'show');
    await eye.click();
    assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    if (theme === 'dark') {
        // A mouse drag ending over the control must not perform the click.
        const box = await eye.boundingBox();
        await page.mouse.move(box.x + 5, box.y + 14);
        await page.mouse.down();
        await page.mouse.move(box.x + 24, box.y + 14);
        await page.mouse.up();
        assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
        await eye.click();
        await img.click();
        const stage = loc('.anomalous-workbench-stage-img');
        await loc('.anomalous-workbench-stage .amb-mask-control').waitFor();
        assert.equal(await stage.getAttribute('data-amb-mask'), 'show');
        await loc('.anomalous-workbench-close-btn').click();
        assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    }
    await mode('仅 SFW · 演示');
    await ready();
    await img.waitFor({ state: 'detached' });
    assert.equal(await eye.count(), 0);
    await mode('全部显示');
    await ready();
    await img.waitFor();
    const before = page.viewportSize();
    try {
        if (theme === 'light') await page.setViewportSize({width:390,height:700});
        await loc('.amb-gf-toggle').click();
        await check('.amb-gf-dialog');
        await exerciseGalleryModels(page, check);
        const filters = loc('.amb-gf-filters');
        const term = filters.locator('[data-group=promptTags] .amb-tag-item').filter({ hasText: 'test' }).first();
        await term.locator('.amb-word-action').click();
        await filters.locator('.amb-tag-actions').getByText('敏感', { exact: true }).click();
        await filters.locator('.amb-tag-item[data-level=sensitive]').first().waitFor();
        await filters.getByText('管理规则', { exact: true }).click();
        await loc('.amb-rules [data-level=sensitive] .amb-tag-choice').first().waitFor();
        await loc('.amb-rules .amb-gf-primary').click();
        await loc('.amb-rules').waitFor({ state: 'detached' });
        await term.locator('.amb-word-action').click();
        await filters.locator('.amb-tag-actions').getByText('移除规则', { exact: true }).click();
        await filters.locator('.amb-tag-actions button').first().waitFor({ state: 'detached' });
        await term.locator('.amb-tag-choice').click();
        await filters.locator('.amb-tag-search').fill('test-tag');
        await filters.getByRole('button', { name: 'test-tag', exact: true }).click();
        await filters.locator('.amb-tag-search').fill('');
        await filters.getByRole('button', { name: 'nsfw', exact: true }).waitFor();
        await check('.amb-gf-filters');
        await loc('.amb-gf-dialog').getByText('方图', { exact: true }).click();
        await loc('.amb-gf-dialog .amb-gf-primary').click();
        await ready();
        await img.waitFor();
        const compact = await loc('.anomalous-gallery-grid').evaluate(grid => grid.parentElement.clientWidth < 620);
        assert.equal(await loc('.amb-gf-chip').count(), compact ? 2 : 3, 'visible condition chips');
        if (compact) await loc('.amb-gf-chips').getByText('+1', { exact: true }).waitFor();
        await loc('.amb-gf-chips').getByText('清除筛选', { exact: true }).click();
        await ready();
        assert.equal(await loc('.amb-gf-chip').count(), 0);
    } finally {
        await page.setViewportSize(before);
    }
}

export async function exerciseContentRules(page, check, theme) {
    const dialog = page.locator('.amb-rules');
    const original = page.viewportSize();
    const exact = (root, name) => root.getByText(name, { exact: true });
    try {
        await exact(page.locator('#anomalous-settings-panel'), '管理分级规则…').click();
        if (theme === 'light') await page.setViewportSize({ width: 390, height: 700 });
        await dialog.locator('input[name=enabled]:enabled').waitFor();
        await check('.amb-rules');
        const enabled = dialog.locator('input[name=enabled]');
        await enabled.uncheck();
        await dialog.getByText(/自动分级已暂停/).waitFor();
        await enabled.check();
        await dialog.getByText(/只匹配正向提示词/).waitFor();
        await dialog.locator('summary').click();
        await check('.amb-rules');
        await exact(dialog, 'nsfw').click();
        await dialog.locator('.amb-rule-base button[aria-pressed=false]').first().waitFor();
        await exact(dialog, 'nsfw').click();
        await dialog.locator('.amb-rule-base button[aria-pressed=false]').first().waitFor({ state: 'detached' });
        await dialog.locator('summary').click();
        await dialog.locator('textarea').fill('dusk, forest\nriver');
        await exact(dialog, '加入敏感').click();
        await dialog.locator('[data-level=sensitive] .amb-tag-choice').nth(2).waitFor();
        await dialog.locator('[data-level=sensitive] .amb-tag-choice').first().click();
        await dialog.locator('[data-level=adult] .amb-tag-choice').first().waitFor();
        await exact(dialog, '从图库常用提示词选择').click();
        const choices = page.locator('.amb-rule-chooser');
        await choices.getByRole('button', { name: 'test', exact: true }).click();
        await check('.amb-rule-chooser');
        await exact(choices, '加入R18+').click();
        await choices.waitFor({ state: 'detached' });
        await dialog.locator('[data-level=adult] .amb-tag-choice').nth(1).waitFor();
        await exact(dialog, '清空自定义').click();
        await page.locator('dialog.anomalous-dialog-overlay .anomalous-btn-ghost').click();
        assert.equal(await dialog.locator('.amb-tag-choice').count(), 4, 'cancel leaves custom terms intact');
        await exact(dialog, '恢复默认').click();
        await page.locator('dialog.anomalous-dialog-overlay .anomalous-btn-danger').click();
        await dialog.locator('.amb-tag-choice').first().waitFor({ state: 'detached' });
        await dialog.locator('.amb-gf-primary').click();
        await dialog.waitFor({ state: 'detached' });
    } finally { await page.setViewportSize(original); }
}

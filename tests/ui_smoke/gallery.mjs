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
        chunk('parameters', 'test, nsfw\nNegative prompt: noise\nSteps: 12'), image.subarray(33)]);
    await fs.writeFile(path.join(dir, 'amb-smoke.png'), png);

    // Catalogue stub in the disposable host only. No inference or model loader.
    const models = path.join(base, 'models', 'loras');
    await fs.mkdir(models, { recursive: true });
    await fs.writeFile(path.join(models, 'smoke.sft'), Buffer.alloc(0));
    await fs.writeFile(path.join(models, 'smoke.preview.png'), image);
    await fs.writeFile(path.join(models, 'smoke.info'), JSON.stringify({
        nsfwLevel: 2, id: 3, modelId: 7, model: { tags: ['Ink wash'] }, files: [{ hashes: { SHA256: 'A'.repeat(64) } }],
    }));
}

async function setVisibility(page, label) {
    await page.locator('.amb-vis-shield').click();
    await page.locator('.amb-vis-menu').getByText(label, { exact: true }).click();
}

export async function exerciseModelCover(page) {
    const loraChip = page.locator('.anomalous-model-types .anomalous-model-type-chip', { hasText: /^LoRA/ }).first();
    if (await loraChip.count()) await loraChip.click();
    const card = page.locator('#anomalous-grid .anomalous-card', { hasText: 'smoke' }).first();
    const img = card.locator('img').first();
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
    await search.fill('');
    await search.press('Enter');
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
    assert.equal(await loc('.amb-vis-shield').getAttribute('data-mode'), 'all');
    if (theme === 'dark') {
        await mode('模糊敏感内容');
        await ready();
        await eye.waitFor();
        assert.match(await eye.getAttribute('title'), /待复核/);
        await mode('全部显示');
        await ready();
        await loc('.amb-gf-toggle').click();
        await loc('.amb-gf-dialog').getByText('正向词待复核', {exact:true}).click();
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
        const tag = loc('.amb-gf-dialog input[name=modelTags]');
        await tag.focus();
        await loc('#amb-suggest-modelTags option[value="Ink wash"]').waitFor({ state: 'attached' });
        await tag.fill('Ink wash');
        await loc('.amb-gf-dialog input[name=tags]').fill('test-tag');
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

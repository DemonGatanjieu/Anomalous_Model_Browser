/** Synthetic PNG in the disposable host. Test actual local API writes, masking and navigation. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';

export function chunk(name, data) {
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
    for (const name of ['smoke', 'older', 'older-v2']) await fs.writeFile(path.join(models, name + '.sft'), Buffer.alloc(0));
    for (const name of ['smoke.preview.png', 'older.preview.png', 'older-v2.png']) await fs.writeFile(path.join(models, name), image);
    // Scanned before AMB kept Civitai tags: the tag row offers 「补标签」 (never pressed here: no network).
    // Each cover is the scan's own first example (its fingerprint kept), so its own level rates it.
    const scanned = { anomalous_cover_sha256: createHash('sha256').update(image).digest('hex'),
        images: [{ url: 'data:image/png;base64,' + image.toString('base64'), nsfwLevel: 2 }] };
    const versions = { modelId: 8, baseModel: 'SD 1.5', nsfwLevel: 2 };
    await fs.writeFile(path.join(models, 'older.info'), JSON.stringify({ ...versions, ...scanned, id: 4, model: { name: 'Older' }, files: [{ hashes: { SHA256: 'B'.repeat(64) } }] }));
    // A second version of that page, asked for its tags (it had none): 「展开全部版本」. Its cover and level are ComfyUI-Lora-Manager's.
    await fs.writeFile(path.join(models, 'older-v2.metadata.json'), JSON.stringify({ preview_url: 'D:/loras/older-v2.png', preview_nsfw_level: 4 }));
    await fs.writeFile(path.join(models, 'older-v2.info'), JSON.stringify({ ...versions, id: 5, model: { name: 'Older', tags: [] }, files: [{ hashes: { SHA256: 'C'.repeat(64) } }] }));
    await fs.writeFile(path.join(models, 'smoke.info'), JSON.stringify({
        ...scanned, nsfwLevel: 2, id: 3, modelId: 7, model: { tags: ['Ink wash', 'Painting', ...Array.from({ length: 12 }, (_, n) => 'Style ' + String(n + 1).padStart(2, '0'))] }, files: [{ hashes: { SHA256: 'A'.repeat(64) } }],
    }));
}

/** Picks a level (all, blur, hide, sfw, custom) on the shield's card, which stays open until Esc. */
async function setVisibility(page, level) {
    await page.locator('.amb-vis-shield').click();
    await page.locator('.amb-vis-menu .amb-shield-level[data-mode=' + level + ']').click();
    await page.keyboard.press('Escape');
    await page.locator('.amb-vis-menu').waitFor({ state: 'detached' });
}

// 「筛选」 floats the small panel; 「更多条件…」 there opens the full window on the same filters.
async function openFilters(page) {
    await page.locator('.amb-gf-toggle').click();
    await page.locator('.amb-gf-quick').getByText('更多条件…', { exact: true }).click();
    await page.locator('.amb-gf-filters').waitFor();
}

async function peek(card) {
    const control = card.locator('button.amb-mask-control');
    await control.click();
    await card.hover();
    await card.page().waitForTimeout(280);
    const layout = await card.evaluate(node => {
        const button = node.querySelector('.amb-mask-control');
        const eye = button.getBoundingClientRect(), box = node.getBoundingClientRect();
        const hit = document.elementFromPoint(eye.left + eye.width / 2, eye.top + eye.height / 2);
        const clash = [...node.querySelectorAll('.anomalous-card-action-btn, .anomalous-card-badge, .anomalous-card-versions-tab')].filter(other => {
            const rect = other.getBoundingClientRect();
            return rect.width && eye.left < rect.right && rect.left < eye.right && eye.top < rect.bottom && rect.top < eye.bottom;
        }).map(other => other.className);
        const badge = node.querySelector('.anomalous-card-badge');
        return { left: eye.left - box.left < 14, below: !badge || eye.top > badge.getBoundingClientRect().bottom,
            small: eye.width === 34, reachable: button.contains(hit), clash };
    });
    assert.deepEqual(layout, { left: true, below: true, small: true, reachable: true, clash: [] },
        `model eye on ${await card.locator('img,video').evaluate(el => el.parentElement.className)}: ${JSON.stringify(layout)}`);
}

async function versionEyes(page, single) {
    const grid = page.locator('#anomalous-grid');
    const folded = grid.locator('.is-version-folded');
    const open = grid.locator('.is-version-open');
    const verify = async (count, shown = 0) => {
        await page.waitForFunction(n => document.querySelectorAll('#anomalous-grid button.amb-mask-control').length >= n, count);
        const states = await grid.locator('.anomalous-card:has(img,video)').evaluateAll(cards => cards.map(card => {
            const buttons = card.querySelectorAll('.amb-mask-control');
            const mask = card.querySelector('img,video')?.dataset.ambMask;
            const pressed = buttons[0]?.getAttribute('aria-pressed');
            return buttons.length === 1 && card.querySelectorAll('.amb-mask-veil').length === 1
                && pressed === String(mask === 'show') ? mask : 'invalid';
        }));
        assert.deepEqual(states.sort(), [...Array(count - shown).fill('blur'), ...Array(shown).fill('show')],
            `expected ${shown} reveals among ${count} covers, got ${states}`);
    };
    await setVisibility(page, 'blur');
    await folded.locator('.anomalous-card-badge').waitFor();
    await verify(2);
    await peek(folded);
    await verify(2, 1);
    await folded.locator('.anomalous-card-versions-tab').click();
    await open.last().waitFor();
    await verify(3);
    await open.filter({ has: page.locator('img[src*="older-v2.png"]') }).locator('button.amb-mask-control').hover();
    await open.locator('.amb-mask-why').getByText('敏感 · LoRA 管理插件（Lora-Manager）把这张图标为敏感').waitFor();
    await peek(open.last());
    await verify(3, 1);
    await open.locator('.anomalous-card-versions-tab').click();
    await folded.waitFor();
    await verify(2);
    // Energy-saving covers put the video inside a clip. Use the same synthetic still as
    // its poster, with playback disabled. The local lookup ignores the media fragment.
    await folded.evaluate(async node => {
        const { mountCover } = await import('/extensions/Anomalous_Model_Browser/modules/ui_model_cover.js');
        const img = node.querySelector('img');
        mountCover(node, img.src + '#stub.mp4', { imageUrl: img.src, hoverTarget: null });
        img.remove();
    });
    await folded.locator('video[data-amb-mask=blur]').waitFor();
    await peek(folded);
    await verify(2, 1);
    await single.click({ button: 'right' });
    await page.locator('.anomalous-action-menu').getByText('模糊', { exact: true }).click();
    await grid.locator('.anomalous-card[data-amb-veil="blur"]').waitFor();
    await verify(2);
    // Row 4: switching to Off reveals manual blur in the UI too (strips data-amb-mask).
    await setVisibility(page, 'all');
    await single.locator('img:not([data-amb-mask])').waitFor();
    await folded.locator('img:not([data-amb-mask])').waitFor();
    assert.equal(await grid.locator('.amb-mask-control').count(), 0);
    await setVisibility(page, 'hide');
    await single.locator('img[data-amb-mask=blur]').waitFor();
    const undo = page.locator('.anomalous-mixer-toast').getByText('撤销', { exact: true });
    await undo.click();
    await undo.waitFor({ state: 'detached' });
    await setVisibility(page, 'all');
    await page.waitForFunction(() => !document.querySelector('#anomalous-grid .amb-mask-control'));
}

export async function exerciseModelCover(page, check) {
    const loraChip = page.locator('.anomalous-model-types .anomalous-model-type-chip', { hasText: /^LoRA/ }).first();
    await loraChip.click(); // it comes once the models are read, a moment after the page
    const card = page.locator('#anomalous-grid .anomalous-card', { hasText: 'smoke' }).first();
    const img = card.locator('img').first();
    await img.waitFor();
    // Nothing on the page is wider than the grid, so it never slides sideways under a touchpad.
    const sideways = await page.locator('#anomalous-grid').evaluate(grid => {
        const edge = grid.getBoundingClientRect().right - parseFloat(getComputedStyle(grid).paddingRight);
        const wide = [...grid.querySelectorAll('*')].filter(node => node.getBoundingClientRect().right > edge + 1 && node.getClientRects().length)
            .slice(0, 4).map(node => `${node.tagName.toLowerCase()}.${[...node.classList].join('.')}`);
        return { over: grid.scrollWidth - grid.clientWidth, wide };
    });
    assert.ok(sideways.over <= 0, `the models grid scrolls sideways by ${sideways.over}px: ${sideways.wide.join(', ')}`);
    await card.waitFor();
    // Two bars above the cards, no row of tags; the base says itself on the badge, the file name in the tooltip.
    assert.equal(await page.locator('#anomalous-grid > :not(.anomalous-card)').count(), 2, 'types and base models, then the cards');
    assert.equal(await card.locator('.anomalous-card-filename').count(), 0);
    assert.match(await card.locator('.anomalous-card-title').getAttribute('title'), /smoke\.sft/);
    // Filter & sort popover: opens beside the button, sorts & filters live, shows active chips, and resets cleanly.
    await page.locator('.anomalous-model-filter-btn').click();
    const filterPop = page.locator('.amb-mfilter-pop');
    await filterPop.waitFor();
    await check('.amb-mfilter-pop');
    await filterPop.getByRole('radio', { name: '最近新增' }).click();
    await page.waitForFunction(() => document.querySelector('.anomalous-model-filter-btn')?.dataset.sorted === 'true');
    await filterPop.locator('[data-status="no_cover"]').click();
    await page.locator('.amb-mfilter-active .amb-mfilter-pill').waitFor();
    await filterPop.locator('.amb-mfilter-rate[data-level="sensitive"]').click();
    await filterPop.locator('.amb-mfilter-reset').click();
    await page.locator('.amb-mfilter-active').waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await filterPop.waitFor({ state: 'detached' });
    // Display popover: file names, versions, base bar, the file name line & badges live, then restores defaults.
    await page.locator('.anomalous-model-display-btn').click();
    const displayPop = page.locator('.amb-mdisplay-pop');
    await displayPop.waitFor();
    await check('.amb-mdisplay-pop');
    const pref = name => displayPop.locator(`[data-display-pref="${name}"]`);
    await pref('fileNames').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#anomalous-grid .anomalous-card-title')].some(title => title.textContent === 'smoke.sft'));
    await pref('fileNames').click();
    const cards = () => page.locator('#anomalous-grid .anomalous-card').count();
    const folded = await cards();
    await pref('allVersions').click();
    await page.waitForFunction(count => document.querySelectorAll('#anomalous-grid .anomalous-card').length > count, folded);
    await pref('baseBar').click();
    await page.waitForFunction(() => document.querySelectorAll('.anomalous-model-bases .anomalous-model-base-chip').length === 0);
    await pref('cardFilename').click();
    await card.locator('.anomalous-card-filename').waitFor();
    await displayPop.locator('[data-badge-mode="hover"]').click();
    await page.waitForFunction(() => document.querySelector('#anomalous-grid')?.dataset.ambCardBadges === 'hover');
    await page.waitForFunction(() => document.querySelector('.anomalous-model-display-btn')?.dataset.custom === 'true');
    await displayPop.locator('.amb-mfilter-reset').click();
    await page.waitForFunction(count => !document.querySelector('#anomalous-grid .anomalous-card-filename') && !document.querySelector('#anomalous-grid')?.dataset.ambCardBadges
        && document.querySelectorAll('#anomalous-grid .anomalous-card').length === count, folded);
    await page.keyboard.press('Escape');
    await displayPop.waitFor({ state: 'detached' });
    await card.waitFor();
    // 「其他」 holds the types seldom browsed, and 「管理分类」: Model folders, whose Back comes straight back here.
    await check('.anomalous-model-types');
    await page.locator('.anomalous-model-types-more').click();
    await check('.anomalous-action-menu');
    await page.getByRole('menuitem', { name: '管理分类' }).click();
    await page.getByRole('heading', { name: '文件夹管理' }).waitFor();
    await page.locator('.anomalous-scan-back').first().click();
    await card.waitFor();
    // A chip's right-click offers to fold its type away (not picked here: it would write the config).
    await loraChip.click({ button: 'right' });
    await page.getByRole('menuitem', { name: '收起这个分类' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menuitem', { name: '收起这个分类' }).waitFor({ state: 'detached' });
    // Civitai tags are the filter panel's last part: a pick filters at once and shows as a condition above the cards.
    await page.locator('.anomalous-model-filter-btn').click();
    const tags = filterPop.locator('.amb-mfilter-tags');
    const spot = await filterPop.boundingBox();
    const picked = page.locator('.amb-mfilter-active .amb-mfilter-pill');
    await tags.getByRole('button', { name: 'Ink wash 1', exact: true }).click();
    await picked.filter({ hasText: '#ink wash' }).waitFor();
    await tags.getByRole('button', { name: 'Painting 1', exact: true }).click();
    await picked.filter({ hasText: '#painting' }).waitFor();
    assert.equal(await tags.locator('.amb-mtag[aria-pressed=true]').count(), 2, 'both stay picked');
    await tags.locator('.amb-mtag-more').click();
    assert.equal(await tags.locator('.amb-mtag').count(), 14, 'every tag');
    await check('.amb-mfilter-pop');
    await tags.locator('.amb-tag-search').fill('12');
    await tags.getByRole('button', { name: 'Style 12 1', exact: true }).click();
    await picked.filter({ hasText: '#style 12' }).waitFor();
    const now = await filterPop.boundingBox();
    assert.ok(Math.abs(now.x + now.width - spot.x - spot.width) < 2, 'the panel stays at its button while the page draws that anew');
    await page.keyboard.press('Escape');
    await filterPop.waitFor({ state: 'detached' });
    await page.locator('.amb-mfilter-active .amb-mfilter-clear').click();
    await page.locator('.amb-mfilter-active').waitFor({ state: 'detached' });
    await img.waitFor();
    await versionEyes(page, card);
    await page.locator('#anomalous-dock-btn').click();
    await page.locator('#anomalous-container.anomalous-docked').waitFor();
    await page.locator('.amb-vis-shield').click();
    assert.equal(await page.locator('.amb-vis-menu [data-rating=adult] [data-choice=hide]').innerText(), '藏封面', 'models shield labels third column Hide cover');
    await page.locator('.amb-vis-menu .amb-shield-manage').click();
    await page.locator('.amb-rules [data-scope=models][aria-pressed=true]').waitFor();
    await page.locator('.amb-rules [data-group=modelTags]').waitFor();
    await check('.amb-rules');
    await page.locator('.amb-rules .amb-gf-primary').click();
    await page.locator('.amb-rules').waitFor({ state: 'detached' });
    await page.locator('#anomalous-dock-btn').click();
    await page.locator('#anomalous-container.anomalous-docked').waitFor({ state: 'detached' });
    // Leaving Off draws the grid again; a new cover is fully hidden until its rating is known.
    const before = await card.elementHandle();
    await setVisibility(page, 'hide');
    await before.waitForElementState('hidden');
    // PG-13 may be revealed here. It must not be treated as an adult rating.
    const eye = card.locator('button.amb-mask-control');
    await eye.waitFor();
    assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    // The eye says why it is covered, with 「改分级」 right there.
    await eye.hover();
    await card.locator('.amb-mask-why').getByText(/^敏感 · /).waitFor();
    await card.locator('.amb-mask-why').getByRole('button', { name: '改分级' }).waitFor();
    await check('#anomalous-grid');
    await peek(card);
    assert.equal(await img.getAttribute('data-amb-mask'), 'show');
    await check('#anomalous-grid');
    await setVisibility(page, 'sfw');
    await card.locator('span.amb-mask-control').waitFor();
    await page.locator('#anomalous-grid .is-version-folded span.amb-mask-control').waitFor();
    assert.equal(await page.locator('#anomalous-grid button.amb-mask-control').count(), 0);
    assert.equal(await page.locator('#anomalous-grid .has-why').count(), 0, 'a demo says nothing about why');
    assert.equal(await eye.count(), 0);
    assert.equal(await img.isVisible(), false);
    await setVisibility(page, 'all');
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
    const addDate = filters.locator('.amb-gf-add[data-cond=when]');
    assert.equal(await filters.locator('input:visible').count(), 1, 'one tag search on first view');
    assert.equal(await dates.first().isVisible(), false, 'rare conditions wait for their chip');
    await addDate.click();
    await filters.getByText('近 7 天', { exact: true }).click();
    assert.ok(await dates.first().inputValue());
    assert.equal(await addDate.isVisible(), false, 'an added condition drops its chip');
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
    // Every pick filtered already; 「完成」 only closes.
    assert.ok(await page.evaluate(() => window.anomalousBrowserInstance.galleryTools.active()), 'picks filter at once');
    await filters.locator('.amb-gf-primary').click();
    await filters.waitFor({ state: 'detached' });
    await page.waitForFunction(() => !window.anomalousBrowserInstance.galleryLoading);
    await page.locator('.amb-gf-chips').getByText('清除筛选', { exact: true }).click();
    await page.waitForFunction(() => !window.anomalousBrowserInstance.galleryLoading);
    await page.locator('.anomalous-gallery-card img').first().waitFor();
    await openFilters(page);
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
    // The shield's card: five levels in a row and one line on what the chosen one does. It stays open.
    await loc('.amb-vis-shield').click();
    await check('.amb-vis-menu');
    assert.equal(await loc('.amb-vis-menu [data-rating=adult] [data-choice=hide]').innerText(), '不显示', 'gallery shield labels third column Never show');
    const aligned = await page.evaluate(() => {
        const a = document.querySelector('.amb-vis-shield').getBoundingClientRect();
        const p = document.querySelector('.amb-vis-menu').getBoundingClientRect();
        return Math.abs(p.right - a.right);
    });
    assert.ok(aligned <= 2, `shield popover right-aligns to trigger (diff ${aligned}px)`);
    await loc('.amb-vis-menu').getByText('全部正常显示（含手动遮挡，方便自己使用）。', { exact: true }).waitFor();
    await loc('.amb-vis-menu').getByText('轻度', { exact: true }).click();
    await loc('.amb-vis-menu').getByText(/点一下可临时查看/).waitFor();
    assert.equal(await loc('.amb-vis-shield').getAttribute('data-mode'), 'blur');
    assert.equal(await loc('.amb-vis-menu .amb-shield-level[aria-pressed=true]').innerText(), '轻度');
    // Every level spreads out the same three rows; changing a cell makes it Custom from there.
    const cell = (rating, choice) => loc('.amb-vis-menu [data-rating=' + rating + '] [data-choice=' + choice + ']');
    assert.equal(await cell('adult', 'blur').getAttribute('aria-pressed'), 'true');
    const unrated = choice => cell('unknown', choice);
    await unrated('hide').click();
    assert.equal(await unrated('hide').getAttribute('aria-pressed'), 'true');
    assert.equal(await cell('adult', 'blur').getAttribute('aria-pressed'), 'true');
    assert.equal(await loc('.amb-vis-menu .amb-shield-level[aria-pressed=true]').innerText(), '自定义');
    assert.equal(await loc('.amb-vis-shield').getAttribute('data-mode'), 'custom');
    await check('.amb-vis-menu');
    await unrated('show').click();
    await loc('.amb-vis-menu').getByText('关闭', { exact: true }).click();
    await page.keyboard.press('Escape');
    await loc('.amb-vis-menu').waitFor({ state: 'detached' });
    await ready();
    await img.waitFor();
    assert.equal(await loc('.amb-vis-shield').getAttribute('data-mode'), 'all');
    // The rules window is only about rating now.
    await loc('.amb-vis-shield').click();
    await loc('.amb-vis-menu .amb-shield-manage').click();
    await loc('.amb-rules input[name=enabled]:enabled').waitFor();
    await loc('.amb-rules [data-scope=gallery][aria-pressed=true]').waitFor();
    assert.equal(await loc('.amb-rules [data-vis]').count(), 0, 'no display choice in the rules window');
    await loc('.amb-rules .amb-gf-primary').click();
    await loc('.amb-rules').waitFor({ state: 'detached' });
    if (theme === 'dark') {
        await mode('blur');
        await ready();
        await eye.waitFor();
        // Library covers opened above Gallery still obey the shield. The eye never picks a file.
        await openFilters(page);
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
        assert.match(await eye.getAttribute('aria-label'), /R18/);
        assert.match(await eye.getAttribute('aria-description'), /^R18\+ · 提示词里有「/);
        await loc('.amb-rule-badge').click();
        await check('.amb-rule-badge-menu');
        await loc('.amb-rule-badge-menu').getByText('不对，这张是安全', { exact: true }).click();
        await loc('.amb-rule-badge').waitFor({ state: 'detached' });
        await ready();
        await img.waitFor();
        assert.equal(await loc('.amb-rule-badge').count(), 0, 'manual correction supersedes rules');
        await loc('.anomalous-gallery-card img').first().click({ button: 'right' });
        await page.getByText('分级和标签', { exact: true }).filter({ visible: true }).first().click();
        await loc('.amb-marks-name').getByText('amb-smoke.png', { exact: true }).waitFor();
        await loc('.amb-marks-explain').getByText(/所有安全等级下都会正常显示/).waitFor();
        await check('.amb-marks');
        await loc('.amb-marks-seg [data-level=unknown]').click();
        await loc('.amb-marks-explain').getByText(/恢复按正向提示词规则自动判断/).waitFor();
        await loc('.amb-gf-dialog .amb-gf-primary').click();
        await loc('.amb-gf-dialog').waitFor({ state: 'detached' });
        await ready();
        await eye.waitFor();
        await mode('all');
        await ready();
        // The small panel filters on each click and stays open, counting what matches.
        await loc('.amb-gf-toggle').click();
        const quick = loc('.amb-gf-quick');
        await quick.getByRole('button', { name: 'R18+', exact: true }).click();
        await ready();
        await img.waitFor();
        await quick.locator('.amb-gf-count').getByText(/找到 \d+ 张/).waitFor();
        assert.equal(await loc('.amb-gf-toggle .amb-bar-count').innerText(), '1', 'the button counts the conditions');
        await quick.getByRole('button', { name: 'test', exact: true }).waitFor();
        await check('.amb-gf-quick');
        assert.equal(await quick.isVisible(), true, 'the panel stays while picking');
        await quick.getByText('清除筛选', { exact: true }).click();
        await quick.waitFor({ state: 'detached' });
        await ready();
        assert.equal(await loc('.amb-gf-chip').count(), 0, 'the panel clears every condition');
        await loc('.amb-gf-select').click();
        await img.click();
        await loc('.amb-gf-chips .amb-gf-primary').click();
        await loc('.amb-marks-seg [data-level=adult]').click();
        await loc('.amb-marks-entry').fill('test-tag');
        await loc('.amb-gf-dialog .amb-gf-primary').click();
        await loc('.amb-gf-dialog').waitFor({state:'hidden'});
        await ready();
    }
    await mode('blur');
    await ready();
    await eye.waitFor();
    await eye.hover();
    assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    assert.match(await img.evaluate(node => getComputedStyle(node).filter), /blur/);
    // The fog wears a grain only while it covers the picture.
    const veil = loc(grid + '.amb-mask-veil').first();
    assert.equal(await veil.isVisible(), true, 'the grain covers the fog');
    await eye.click();
    assert.equal(await img.getAttribute('data-amb-mask'), 'show');
    assert.equal(await veil.isVisible(), false, 'no grain over a revealed picture');
    // Looked at: the open eye becomes a smaller closed one, up out of the picture's way.
    assert.equal(await eye.getAttribute('aria-pressed'), 'true');
    await check('#anomalous-gallery-panel');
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
        // Covered again in the large view: the fog stays inside the picture's own box.
        await loc('.anomalous-workbench-stage .amb-mask-control').click();
        assert.equal(await stage.getAttribute('data-amb-mask'), 'blur');
        await check('.anomalous-workbench-stage');
        await loc('.anomalous-workbench-stage .amb-mask-control').click();
        await loc('.anomalous-workbench-close-btn').click();
        assert.equal(await img.getAttribute('data-amb-mask'), 'blur');
    }
    await mode('sfw');
    await ready();
    await img.waitFor({ state: 'detached' });
    assert.equal(await eye.count(), 0);
    await mode('all');
    await ready();
    await img.waitFor();
    const before = page.viewportSize();
    try {
        if (theme === 'light') {
            await page.setViewportSize({ width: 390, height: 700 });
            await loc('.amb-gf-toggle').click();
            await loc('.amb-gf-quick').getByRole('button', { name: 'test', exact: true }).waitFor();
            await check('.amb-gf-quick');
            const fits = await loc('.amb-gf-quick').evaluate(pop => pop.getBoundingClientRect().right <= innerWidth && pop.scrollWidth <= pop.clientWidth + 1);
            assert.ok(fits, 'the small panel fits a narrow window');
            await page.keyboard.press('Escape');
            await loc('.amb-gf-quick').waitFor({ state: 'detached' });
        }
        await openFilters(page);
        await check('.amb-gf-dialog');
        await exerciseGalleryModels(page, check);
        const filters = loc('.amb-gf-filters');
        // 「设分级」 turns a click on a word into the floating rating menu; the sheet does not move.
        const term = filters.locator('[data-group=promptTags]').getByRole('button', { name: 'test', exact: true });
        const menu = loc('.amb-rule-menu');
        const rate = filters.locator('.amb-tag-rate');
        await rate.click();
        const before = await filters.locator('.amb-gf-body').evaluate(node => node.scrollHeight);
        await term.click();
        await check('.amb-rule-menu');
        assert.equal(await filters.locator('.amb-gf-body').evaluate(node => node.scrollHeight), before, 'menu floats, sheet keeps its size');
        await menu.getByText('敏感', { exact: true }).click();
        await filters.locator('.amb-tag-chip[data-level=sensitive]').first().waitFor();
        await filters.getByText('全部规则', { exact: true }).click();
        await loc('.amb-rules [data-scope=gallery][aria-pressed=true]').waitFor();
        await loc('.amb-rules .amb-rule-tab[data-level=sensitive]').click();
        await loc('.amb-rules .amb-rule-page .amb-rule-term:not(.is-builtin)').first().waitFor();
        await loc('.amb-rules .amb-gf-primary').click();
        await loc('.amb-rules').waitFor({ state: 'detached' });
        await term.click();
        await menu.getByText('不分级', { exact: true }).click();
        await filters.locator('.amb-tag-chip[data-level=sensitive]').first().waitFor({ state: 'detached' });
        await rate.click();
        await term.click();
        assert.equal(await term.getAttribute('aria-pressed'), 'true');
        await filters.locator('.amb-tag-search').fill('test-tag');
        await filters.getByRole('button', { name: 'test-tag', exact: true }).click();
        await filters.locator('.amb-tag-search').fill('');
        await filters.getByRole('button', { name: 'nsfw', exact: true }).waitFor();
        await check('.amb-gf-filters');
        await loc('.amb-gf-dialog').getByText('方图', { exact: true }).click();
        await filters.locator('.amb-gf-count').getByText(/找到 \d+ 张|没有符合的图/).waitFor();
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
    const tab = level => dialog.locator('.amb-rule-tab[data-level=' + level + ']');
    const scope = name => dialog.locator('.amb-rule-scopes [data-scope=' + name + ']');
    const sheet = dialog.locator('.amb-rule-page:not(.amb-veil-page)');
    const own = () => sheet.locator('.amb-rule-term:not(.is-builtin)');
    const builtinWord = word => sheet.locator('.amb-rule-term.is-builtin').getByRole('button', { name: word, exact: true });
    const entry = sheet.locator('.amb-rule-entry');
    try {
        // Settings shows the same five levels; the line under them follows the choice.
        const settings = page.locator('#anomalous-settings-panel');
        assert.equal(await settings.locator('[data-rating=adult] [data-choice=hide]').innerText(), '屏蔽', 'settings shield labels third column Block');
        const manual = settings.locator('[data-rating=manual] [data-choice]');
        assert.deepEqual(await manual.allInnerTexts(), ['全显示', '全模糊', '按设定'], 'the manual row has its own words');
        assert.ok((await manual.evaluateAll(cells => cells.map(cell => cell.title || cell.getAttribute('aria-description') || ''))).every(Boolean), 'each says what it does');
        await settings.locator('.amb-shield-level[data-mode=blur]').click();
        await settings.getByText(/点一下可临时查看/).waitFor();
        await check('#anomalous-settings-panel');
        assert.equal(await page.locator('.amb-vis-shield').getAttribute('data-mode'), 'blur');
        await settings.locator('.amb-shield-level[data-mode=all]').click();
        await settings.getByText('全部正常显示（含手动遮挡，方便自己使用）。', { exact: true }).waitFor();
        await exact(settings, '分级设置…').click();
        if (theme === 'light') await page.setViewportSize({ width: 390, height: 700 });
        await dialog.locator('input[name=enabled]:enabled').waitFor();
        assert.equal(await scope('gallery').getAttribute('aria-pressed'), 'true', 'Settings opens Gallery rules');
        await check('.amb-rules');
        const enabled = dialog.locator('input[name=enabled]');
        await enabled.uncheck();
        await dialog.getByText(/自动分级关着/).waitFor();
        await enabled.check();
        await dialog.getByText(/正向提示词里有这些词/).waitFor();
        // One page per level; a built-in word turns off and back on with a click.
        await tab('adult').click();
        assert.equal(await tab('adult').getAttribute('aria-selected'), 'true');
        await sheet.getByText('正向提示词里有下面任何一个词，图就算「R18+」。', { exact: true }).waitFor();
        await builtinWord('nsfw').click();
        await sheet.locator('.amb-rule-term.is-off').first().waitFor();
        await check('.amb-rules');
        await builtinWord('nsfw').click();
        await sheet.locator('.amb-rule-term.is-off').first().waitFor({ state: 'detached' });
        // Words typed on a page go to that page; the same word typed on the other page moves there.
        await tab('sensitive').click();
        await entry.fill('dusk, forest, river');
        await exact(dialog, '加到敏感').click();
        await scope('models').click();
        await exact(dialog, '按 C 站标签自动分级').waitFor();
        await builtinWord('bikini').waitFor();
        assert.equal(await own().count(), 0, 'Gallery edits stay in Gallery');
        const ink = sheet.locator('.amb-tags').getByRole('button', { name: 'ink wash', exact: true });
        await ink.click();
        await own().getByText('ink wash', { exact: true }).waitFor();
        await check('.amb-rules');
        await enabled.uncheck();
        await dialog.getByText(/自动分级关着/).waitFor();
        await check('.amb-rules');
        await scope('gallery').click();
        assert.equal(await enabled.isChecked(), true, 'model toggle does not pause Gallery rules');
        await own().nth(2).waitFor();
        await scope('models').click();
        assert.equal(await enabled.isChecked(), false);
        assert.equal(await ink.getAttribute('aria-pressed'), 'true');
        await exact(dialog, '恢复默认').click();
        await page.locator('dialog.anomalous-dialog-overlay .anomalous-btn-danger').click();
        await own().first().waitFor({ state: 'detached' });
        await scope('gallery').click();
        assert.equal(await own().count(), 3, 'model reset leaves Gallery words intact');
        await tab('adult').click();
        assert.equal(await own().count(), 0, 'the R18+ page has its own list');
        await entry.fill('dusk');
        await entry.press('Enter');
        await own().first().waitFor();
        // A Gallery word joins this page with one click.
        const word = sheet.locator('.amb-tags').getByRole('button', { name: 'test', exact: true });
        await word.click();
        await own().nth(1).waitFor();
        await sheet.locator('.amb-tags [aria-label="test"][aria-pressed="true"]').waitFor();
        await check('.amb-rules');
        await tab('sensitive').click();
        assert.equal(await own().count(), 2, 'dusk moved off the Sensitive page');
        await exact(dialog, '清空我加的词').click();
        await page.locator('dialog.anomalous-dialog-overlay .anomalous-btn-ghost').click();
        assert.equal(await own().count(), 2, 'cancel leaves custom terms intact');
        await exact(dialog, '恢复默认').click();
        await page.locator('dialog.anomalous-dialog-overlay .anomalous-btn-danger').click();
        await own().first().waitFor({ state: 'detached' });
        await dialog.locator('.amb-gf-primary').click();
        await dialog.waitFor({ state: 'detached' });
    } finally { await page.setViewportSize(original); }
}

// 「模糊」「隐藏」「不显示」 by hand (ui_veil_menu.js, ui_veil_page.js) in the smoke host: a model card, a
// Civitai tag, a Gallery picture, the 「不显示 · N」 view (ui_gone_view.js), the 「手动遮挡」 page that
// brings them back, and none of it in a demo.
import assert from 'node:assert/strict';

const menu = page => page.locator('.anomalous-action-menu');

async function pick(page, target, label) {
    await target.click({ button: 'right' });
    await menu(page).getByText(label, { exact: true }).click();
    await menu(page).waitFor({ state: 'detached' });
}

/** Picks a level (all, blur, hide, sfw, custom) on the shield's card, which stays open until Esc. */
async function shield(page, level) {
    await page.locator('.amb-vis-shield').click();
    await page.locator('.amb-vis-menu .amb-shield-level[data-mode=' + level + ']').click();
    await page.keyboard.press('Escape');
    await page.locator('.amb-vis-menu').waitFor({ state: 'detached' });
}

/** The corner entry of the shield's card (ui_gone_view.js): opens the card, presses it, the card goes. */
async function gone(page, label) {
    await page.locator('.amb-vis-shield').click();
    const entry = page.locator('.amb-vis-menu .amb-shield-gone');
    assert.equal(await entry.innerText(), label);
    await entry.click();
    await page.locator('.amb-vis-menu').waitFor({ state: 'detached' });
}

/** On the models page, starting in Standard mode so manual veils apply immediately. */
export async function exerciseModelVeils(page, check) {
    await shield(page, 'hide');
    const card = page.locator('#anomalous-grid .anomalous-card', { hasText: 'smoke' }).first();
    const img = card.locator('img').first();
    await img.waitFor();
    // Blur one model: its cover blurs under Standard; switching to Off reveals it in UI; Light blurs it.
    await pick(page, card, '模糊');
    await page.locator('.anomalous-mixer-toast').getByText('撤销', { exact: true }).waitFor();
    await card.locator('img[data-amb-mask="blur"]').waitFor();
    await check('#anomalous-grid');
    await shield(page, 'all');
    await page.waitForFunction(() => !document.querySelector('#anomalous-grid .anomalous-card img[data-amb-mask="blur"]'));
    await shield(page, 'hide');
    await card.locator('img[data-amb-mask="blur"]').waitFor();
    await pick(page, card, '恢复正常');
    await page.waitForFunction(() => !document.querySelector('#anomalous-grid .anomalous-card img[data-amb-mask="blur"]'));
    // 「藏封面」: only the picture goes, the card stays.
    await pick(page, card, '藏封面');
    await card.locator('img[data-amb-mask="hide"]').waitFor({ state: 'attached' });
    await pick(page, card, '恢复正常');
    await page.waitForFunction(() => !document.querySelector('#anomalous-grid .anomalous-card img[data-amb-mask="hide"]'));
    // 「不显示」 by a Civitai tag: the model leaves the list; the toast leads to where it comes back.
    await page.locator('.anomalous-model-filter-btn').click();
    const tag = page.locator('.amb-mfilter-pop .amb-mtag').filter({ hasText: /^Painting/ });
    await pick(page, tag, '不显示带「Painting」的');
    await page.locator('.amb-mfilter-pop').waitFor({ state: 'detached' });
    await card.waitFor({ state: 'detached' });
    await page.locator('.anomalous-mixer-toast').getByText('去哪找回', { exact: true }).click();
    const dialog = page.locator('.amb-rules');
    const veils = dialog.locator('.amb-veil-page');
    await dialog.locator('[data-scope=models][aria-pressed=true]').waitFor();
    await veils.locator('.amb-veil-term[data-veil="hide"]', { hasText: 'painting' }).waitFor();
    // Gallery has its own independent 2-pool veils (blur/hide) and items: model tags never bleed into Gallery.
    await dialog.locator('[data-scope=gallery]').click();
    assert.equal(await veils.isVisible(), true, 'the veils page stays open when switching scopes');
    assert.equal(await veils.locator('.amb-veil-pools').getAttribute('data-count'), '2', 'gallery has two tag pools');
    assert.equal(await veils.locator('.amb-veil-pool[data-veil="cover"]').isVisible(), false, 'gallery hides the cover pool');
    assert.equal(await veils.locator('.amb-veil-term[data-veil="hide"]', { hasText: 'painting' }).count(), 0, 'model tags stay out of Gallery');
    assert.equal(await veils.locator('.amb-veil-picks').getByRole('button', { name: 'Ink wash', exact: true }).count(), 0, 'model Civitai tags stay out of Gallery candidates');
    await dialog.locator('[data-scope=models]').click();
    assert.equal(await veils.locator('.amb-veil-pools').getAttribute('data-count'), '3', 'models keep three tag pools');
    await veils.locator('.amb-veil-term[data-veil="hide"]', { hasText: 'painting' }).waitFor();
    assert.equal(await dialog.locator('.amb-rule-tab[data-level=veil]').getAttribute('aria-selected'), 'true');
    assert.equal(await dialog.locator('.amb-rule-tools').isVisible(), false, 'word tools belong to the level pages');
    // Candidates under the box: the most common tags (not the hidden one), narrowed by typing.
    const common = veils.locator('.amb-veil-picks [data-group=common]');
    const inkWash = common.getByRole('button', { name: 'Ink wash', exact: true });
    await inkWash.waitFor();
    assert.equal(await common.getByRole('button', { name: 'Painting', exact: true }).count(), 0, 'a hidden tag is not offered');
    await check('.amb-rules');
    const entry = veils.locator('.amb-rule-entry');
    await entry.fill('style 1');
    await page.waitForFunction(() => document.querySelectorAll('.amb-veil-picks [data-group=common] .amb-tag-chip').length === 3);
    await entry.fill('');
    // A click on a candidate asks hide or blur.
    await inkWash.click();
    await page.locator('.amb-float').getByText('模糊带「Ink wash」的', { exact: true }).click();
    await veils.locator('.amb-veil-term[data-veil="blur"]', { hasText: 'ink wash' }).waitFor();
    // Target a pool and add a typed tag, then drag it into another pool; × brings each back.
    await veils.locator('.amb-veil-pool[data-veil="hide"] .amb-veil-pool-head').click();
    await entry.fill('Style 01');
    await veils.locator('.amb-veil-add-btn').click();
    const moved = veils.locator('.amb-veil-term[data-veil="hide"]', { hasText: 'style 01' });
    await moved.waitFor();
    await moved.dragTo(veils.locator('.amb-veil-pool[data-veil="blur"]'));
    await veils.locator('.amb-veil-term[data-veil="blur"]', { hasText: 'style 01' }).waitFor();
    for (const tag of ['painting', 'ink wash', 'style 01']) {
        await veils.getByRole('button', { name: `恢复「${tag}」`, exact: true }).click();
    }
    await veils.locator('.amb-veil-term').first().waitFor({ state: 'detached' });
    assert.equal(await veils.locator('.amb-veil-pool-empty').count(), 3, 'all three pools show their drop hint');
    await dialog.locator('.amb-gf-primary').click();
    await dialog.waitFor({ state: 'detached' });
    await img.waitFor();
    // The shield card's corner lists only what is set to 「不显示」, blurred; a right-click puts one back.
    await page.locator('.amb-vis-shield').click();
    await page.locator('.amb-vis-menu').waitFor(); // its module loads first: an Esc before that closes AMB's window
    assert.equal(await page.locator('.amb-vis-menu .amb-shield-gone').count(), 0, 'no entry while nothing is set');
    await page.keyboard.press('Escape');
    await page.locator('.amb-vis-menu').waitFor({ state: 'detached' });
    await pick(page, card, '不显示');
    await card.waitFor({ state: 'detached' });
    await gone(page, '不显示的 · 1');
    await page.locator('#anomalous-grid .amb-gone-banner').waitFor();
    await card.locator('img[data-amb-mask="blur"]').waitFor();
    assert.equal(await page.locator('#anomalous-grid .anomalous-card').count(), 1, 'only what is set to never show');
    assert.equal(await page.locator('.amb-vis-shield').getAttribute('data-gone'), 'true', 'the shield says so');
    await page.locator('.amb-vis-shield').click();
    await check('.amb-vis-menu');
    await page.keyboard.press('Escape');
    await page.locator('.amb-vis-menu').waitFor({ state: 'detached' });
    // Switching to Green exits the Models 「不显示」 view immediately.
    await shield(page, 'sfw');
    await page.waitForFunction(() => document.querySelector('.amb-vis-shield').dataset.gone === 'false');
    await page.locator('#anomalous-grid .amb-gone-banner').waitFor({ state: 'detached' });
    await shield(page, 'hide');
    await gone(page, '不显示的 · 1');
    await card.locator('button.amb-mask-control').hover();
    await card.locator('.amb-mask-why').getByText('你设成了「不显示」，右键可放回来', { exact: true }).waitFor();
    await check('#anomalous-grid');
    await pick(page, card, '恢复正常');
    await page.waitForFunction(() => document.querySelector('.amb-vis-shield').dataset.gone === 'false');
    await page.locator('#anomalous-grid .amb-gone-banner').waitFor({ state: 'detached' });
    await img.waitFor();
    assert.equal(await img.getAttribute('data-amb-mask'), 'blur', 'restored sensitive cover blurs under Standard');
    await shield(page, 'all');
    await img.waitFor();
    assert.equal(await img.getAttribute('data-amb-mask'), null, 'back in the usual list, uncovered in Off');
    // A demo offers none of it, and the page cannot bring anything back.
    await shield(page, 'sfw');
    await card.click({ button: 'right' });
    await page.waitForTimeout(150);
    assert.equal(await menu(page).count(), 0, 'no hide or blur in a demo');
    await shield(page, 'all');
    await img.waitFor();
}

/** In the Gallery, using Custom (adult: blur, manual: apply rules) so the adult fixture stays visible. */
export async function exerciseGalleryVeils(page, check) {
    await page.locator('.amb-vis-shield').click();
    await page.locator('.amb-vis-menu .amb-shield-level[data-mode=blur]').click();
    await page.locator('.amb-vis-menu [data-rating=manual] [data-choice=hide]').click();
    await page.keyboard.press('Escape');
    await page.locator('.amb-vis-menu').waitFor({ state: 'detached' });
    const card = page.locator('.anomalous-gallery-grid .anomalous-gallery-card').first();
    await card.locator('img').waitFor();
    await pick(page, card, '模糊');
    await card.locator('img[data-amb-mask="blur"]').waitFor();
    // Row 4: switching to Off reveals manually blurred pictures in UI without removing the veil rule.
    await shield(page, 'all');
    await page.waitForFunction(() => !document.querySelector('.anomalous-gallery-card img[data-amb-mask="blur"]'));
    await shield(page, 'custom');
    await card.locator('img[data-amb-mask="blur"]').waitFor();
    // Multi-select clicking the blurred card center selects it instead of peeking.
    await page.locator('.amb-gf-select').click();
    await card.locator('.amb-mask-control').click({ force: true });
    await page.locator('.amb-gf-chips').getByText('已选 1', { exact: true }).waitFor();
    assert.equal(await card.locator('img').getAttribute('data-amb-mask'), 'blur', 'multi-select does not peek');
    await page.locator('.amb-gf-chips').getByText('完成', { exact: true }).click();
    // Gallery offers only 「模糊」 and 「不显示」 (no redundant 「隐藏」 or 「藏封面」).
    await card.click({ button: 'right' });
    await menu(page).waitFor();
    assert.equal(await menu(page).getByText('隐藏', { exact: true }).count(), 0, 'gallery menu omits hide');
    assert.equal(await menu(page).getByText('藏封面', { exact: true }).count(), 0, 'gallery menu omits cover');
    await menu(page).getByText('不显示', { exact: true }).click();
    await menu(page).waitFor({ state: 'detached' });
    await card.waitFor({ state: 'detached' });
    await page.locator('.anomalous-mixer-toast').getByText('撤销', { exact: true }).last().click();
    await page.locator('.anomalous-gallery-grid .anomalous-gallery-card img').first().waitFor();
    // 「不显示」: gone from the grid; the shield's corner lists it blurred, a right-click puts it back,
    // and pressing it again goes back.
    await pick(page, card, '不显示');
    await card.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.anomalousBrowserInstance.goneView?.('gallery')?.count === 1);
    await gone(page, '不显示的 · 1');
    await page.locator('#anomalous-gallery-panel > .amb-gone-banner').waitFor();
    await page.locator('.anomalous-gallery-card[data-amb-veil=gone] img[data-amb-mask="blur"]').waitFor();
    await check('.anomalous-gallery-grid');
    await page.locator('#anomalous-gallery-panel > .amb-gone-banner .amb-gone-banner-back').click();
    await page.waitForFunction(() => document.querySelector('.amb-vis-shield').dataset.gone === 'false');
    await page.locator('#anomalous-gallery-panel > .amb-gone-banner').waitFor({ state: 'detached' });
    await gone(page, '不显示的 · 1');
    await pick(page, card, '恢复正常');
    await page.waitForFunction(() => document.querySelector('.amb-vis-shield').dataset.gone === 'false');
    await page.locator('.anomalous-gallery-grid .anomalous-gallery-card:not([data-amb-veil]) img').first().waitFor();
    // Once more, to bring it back from the 「手动遮挡」 page.
    await pick(page, card, '不显示');
    await card.waitFor({ state: 'detached' });
    await page.locator('.anomalous-mixer-toast').getByText('去哪找回', { exact: true }).last().click();
    await page.locator('.amb-rules [data-scope=gallery][aria-pressed=true]').waitFor();
    const veils = page.locator('.amb-rules .amb-veil-page');
    const row = veils.locator('.amb-veil-item[data-veil="hide"]', { hasText: 'amb-smoke.png' });
    await row.waitFor();
    // Switching to Models hides Gallery items so the two scopes never mix.
    await page.locator('.amb-rules [data-scope=models]').click();
    assert.equal(await veils.locator('.amb-veil-item[data-veil="hide"]', { hasText: 'amb-smoke.png' }).count(), 0, 'gallery pictures stay out of Models');
    await page.locator('.amb-rules [data-scope=gallery]').click();
    await row.waitFor();
    await check('.amb-rules');
    await row.getByRole('button', { name: '恢复「amb-smoke.png」', exact: true }).click();
    await veils.getByText('还没有。', { exact: true }).waitFor();
    await page.locator('.amb-rules .amb-gf-primary').click();
    await page.locator('.amb-rules').waitFor({ state: 'detached' });
    await shield(page, 'all');
    await page.locator('.anomalous-gallery-grid .anomalous-gallery-card img').first().waitFor();
}

// The settings page: cards folded to a line open in place, a long help text opens behind its 「?」, and the box on
// top finds every setting that has everyday words of its own (WORDS), whichever tab it is on.
import assert from 'node:assert/strict';
import { WORDS } from '../../web/modules/ui_settings_search.js';

/** Opens the folded card `name` unless it is open. */
export async function openFold(page, name) {
    const fold = page.locator('#anomalous-settings-panel .anomalous-settings-fold', { has: page.getByText(name, { exact: true }) }).first();
    if (!await fold.evaluate(box => box.open)) await fold.locator('summary').click();
    return fold;
}

export async function exerciseSettingsPage(page, check) {
    const panel = page.locator('#anomalous-settings-panel');
    const box = panel.locator('.anomalous-settings-search'), tabs = panel.getByRole('tab');
    const shown = () => panel.locator('.anomalous-scan-setting:visible, .anomalous-menu-entry:visible');

    // A folded card opens in place; what was open is open again after another tab.
    const cards = await openFold(page, '模型卡片');
    const quality = cards.locator('[data-setting=sidebarCardQuality]');
    const rest = quality.locator('.anomalous-settings-rest');
    assert.equal(await rest.isVisible(), false, 'only the first sentence');
    await quality.locator('.anomalous-settings-ask').click();
    assert.equal(await rest.isVisible(), true, 'the rest behind ?');
    await check('#anomalous-settings-panel');
    await tabs.nth(1).click();
    await tabs.nth(0).click();
    assert.equal(await quality.isVisible(), true, 'still open');

    // Searching: every tab at once, one row for a precise word, the typing never interrupted.
    await box.click();
    await page.keyboard.type('梯子');
    await panel.locator('[data-setting=settingsProxy]').waitFor();
    assert.equal(await shown().count(), 1, 'only the proxy');
    assert.equal(await box.evaluate(input => input === document.activeElement), true, 'still typing');
    assert.equal(await tabs.first().isVisible(), false, 'no tabs over the results');
    await check('#anomalous-settings-panel');
    const lost = [];
    for (const [key, words] of Object.entries(WORDS)) {
        const word = words.split(' ')[0];
        await box.fill(word);
        const found = panel.locator(`.anomalous-settings-body [data-setting="${key}"]`).first();
        if (!await found.waitFor({ timeout: 3000 }).then(() => true, () => false)) lost.push(`${key}: ${word}`);
    }
    assert.deepEqual(lost, [], 'every setting with everyday words is found by them');
    await box.fill('没有这个设置');
    await panel.getByText('没找到「没有这个设置」，换个词试试。', { exact: true }).waitFor();
    assert.equal(await shown().count(), 0);
    await check('#anomalous-settings-panel');

    // Esc empties the box first; the window stays.
    await box.press('Escape');
    assert.equal(await box.inputValue(), '');
    await tabs.first().waitFor();
    assert.equal(await panel.isVisible(), true);

    // A link from elsewhere opens its card and brings it under the tabs, although the card over it fills in later.
    await tabs.nth(1).click();
    await page.evaluate(async () => {
        const url = performance.getEntriesByType('resource').map(entry => entry.name).find(name => name.includes('/ui_settings_page.js'));
        (await import(url)).openSettingsPage(window.anomalousBrowserInstance, { tab: 'models', section: 'network' });
    });
    await panel.locator('[data-setting=settingsDownloadKey]').waitFor();
    await page.waitForFunction(() => {
        const root = document.querySelector('#anomalous-settings-panel'), card = root.querySelector('[data-settings-section=network]');
        const gap = card.getBoundingClientRect().top - root.querySelector('.anomalous-settings-tabs').getBoundingClientRect().bottom;
        return card.open && gap >= 0 && gap < 40;
    }, null, { timeout: 5000 });
}

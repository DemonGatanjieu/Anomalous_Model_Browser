// Standalone negative control. Playwright serves every request from memory.
import assert from 'node:assert/strict';
import { chromeDriver, describeFailure, layoutIssues, observe, reportState } from '../../tools/ui_smoke.mjs';

const state = reportState();
const origin = 'http://smoke.invalid';
const browser = await chromeDriver().launch({channel:'chrome',headless:true,
    ...(process.env.AMB_CHROME ? {executablePath:process.env.AMB_CHROME} : {}),
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
try {
    const ctx = await browser.newContext({serviceWorkers:'block'});
    observe(ctx,origin,state);
    await ctx.route('**/*', route => route.fulfill(route.request().url().endsWith('/failure')
        ? {status:503,body:''} : {contentType:'text/html',body:'<main id="outer" style="width:500px;height:300px;overflow:auto"><section style="width:600px;height:400px;overflow:auto"><p style="height:800px"></p></section></main>'}));
    const page = await ctx.newPage();
    state.route = 'negative-control';
    await page.goto(origin);
    await Promise.all([page.waitForEvent('pageerror'),page.evaluate(async () => {
        console.error('injected console failure');
        alert('fixture'); confirm('fixture'); prompt('fixture');
        await fetch('/failure');
        setTimeout(() => { throw Error('injected page failure'); },0);
    })]);
    for (const detail of await page.locator('main').evaluate(layoutIssues)) state.record(state.route,'layout',detail);
    const {issues} = JSON.parse(JSON.stringify(state.report));
    assert.ok(issues.every(i => i.route === 'negative-control'));
    const details = kind => issues.filter(i => i.kind === kind).map(i => i.detail);
    assert.deepEqual(details('dialog'),['alert','confirm','prompt']);
    assert.ok(details('console').some(s => s.includes('injected console failure')));
    assert.ok(details('pageerror').some(s => s.includes('injected page failure')));
    assert.deepEqual(details('http'),['503 /failure']);
    assert.ok(details('layout').some(s => s.startsWith('horizontal')));
    assert.ok(details('layout').some(s => s.startsWith('double-scroll')));
    // A button that cannot be pressed says why: never there, hidden by which element, covered by what.
    await page.setContent('<div id="shut" style="display:none"><button id="inside">in</button></div><button id="under">under</button><div id="lid" class="cover" style="position:fixed;inset:0"></div>');
    const why = async selector => describeFailure(page, await page.locator(selector).click({timeout:600}).then(() => Error('clicked'), err => err));
    const missing = await why('#missing');
    assert.ok(missing.includes("locator('#missing') (never found) | now: not in the page"), missing);
    const hidden = await why('#inside');
    assert.ok(hidden.includes('(found) | element is not visible | now: hidden by div#shut display:none'), hidden);
    const covered = await why('#under');
    assert.ok(covered.includes('intercepts pointer events') && covered.includes('now: covered by div#lid.cover'), covered);
    assert.ok(!/retrying|waiting \d+ms/.test(covered), covered);
    console.log('Smoke failure capture passed');
} finally { await browser.close(); }

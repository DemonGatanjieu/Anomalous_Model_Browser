// Standalone release smoke check. Only the disposable host receives UI writes.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { poseFixtures, exerciseWiring, exerciseModules } from '../tests/ui_smoke/pose_wiring.mjs';
import { exerciseTab } from '../tests/ui_smoke/tab_complete.mjs';
import { exerciseTabDrag, exerciseTabDragNodes2, exerciseTabHabits, exerciseTabNothing } from '../tests/ui_smoke/tab_drag.mjs';
import { exercisePoses, exercisePoseMcp, exerciseExchange } from '../tests/ui_smoke/poses.mjs';
import { exercisePoseParts } from '../tests/ui_smoke/pose_parts.mjs';
import { exercisePoseBuild } from '../tests/ui_smoke/pose_build.mjs';
import { controlFixtures, exerciseControl } from '../tests/ui_smoke/control.mjs';
import { exerciseDrafts } from '../tests/ui_smoke/drafts.mjs';
import { exerciseDrawHere } from '../tests/ui_smoke/draw_here.mjs';
import { exerciseJobSheet } from '../tests/ui_smoke/job_sheet.mjs';
import { comfyPython, comfyRoot } from './comfy_paths.mjs';
import { exerciseTagsFill } from '../tests/ui_smoke/model_tags_fill.mjs';
import { exerciseSettingsPage, openFold } from '../tests/ui_smoke/settings_page.mjs';
import { galleryFixture, exerciseGallery, exerciseModelCover, exerciseContentRules } from '../tests/ui_smoke/gallery.mjs';
import { exerciseCards } from '../tests/ui_smoke/cards.mjs';
import { exercisePackReader } from '../tests/ui_smoke/pack_reader.mjs';
import { exerciseWorkflowCompare } from '../tests/ui_smoke/workflow_compare.mjs';
import { exerciseComfyWorkflows } from '../tests/ui_smoke/comfy_workflows.mjs';
import { exerciseWorkflowPage, exerciseCast } from '../tests/ui_smoke/workflow_page.mjs';
import { exerciseGalleryVeils, exerciseModelVeils, exerciseScanWall } from '../tests/ui_smoke/veils.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const local = '127.0.0.1';
const pluginName = 'Anomalous_Model_Browser';
const require = createRequire(import.meta.url);

export function chromeDriver() {
    const bundled = path.join(os.homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'node', 'node_modules', 'playwright');
    for (const spec of [process.env.AMB_PLAYWRIGHT, 'playwright', bundled].filter(Boolean)) {
        let entry;
        try { entry = require.resolve(spec); } catch { continue; }
        return require(entry).chromium;
    }
    throw Error('Playwright unavailable. Set AMB_PLAYWRIGHT to an existing Playwright installation.');
}

function short(value, max = 380) {
    return String(value).replace(/smoke\.[A-Za-z0-9_-]+\.invalid/g, '[fixture key]').replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** A Playwright failure in a few words: its first line, the element waited for, whether it was ever found,
 * and the distinct reasons it could not be used (hidden, moving, covered by…), not the retry chatter. */
export function failureSummary(message) {
    const [head, log = ''] = String(message).replace(/\x1b\[[0-9;]*m/g, '').split('Call log:');
    const target = log.match(/waiting for ((?:locator|getBy\w+)\(.*?\))(?=\s|$)/m)?.[1] || '';
    const reasons = [...new Set([...log.matchAll(/element is not (?:visible|stable|enabled)|element is outside of the viewport|element was detached from the DOM|<\w[^\n]*? intercepts pointer events|strict mode violation[^\n]*/g)]
        .map(match => match[0].replace(/\s+/g, ' ').slice(0, 200)))];
    return { head: head.trim().split('\n')[0], target, found: target ? /locator resolved to/.test(log) : null, reasons };
}

/** What the page shows for a failed locator('css') right now: missing, hidden by which ancestor, zero size, covered by what. */
async function probeTarget(page, target) {
    const css = target.match(/^locator\('(.+)'\)$/)?.[1];
    if (!css || page.isClosed()) return '';
    return page.evaluate((selector) => {
        const name = node => node.tagName.toLowerCase() + (node.id ? '#' + node.id : '') + [...node.classList].slice(0, 2).map(c => '.' + c).join('');
        const element = document.querySelector(selector);
        if (!element) return 'not in the page';
        for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
            const style = getComputedStyle(node);
            const why = style.display === 'none' ? (node.hidden ? '[hidden]' : 'display:none') : style.visibility === 'hidden' ? 'visibility:hidden' : '';
            if (why) return 'hidden by ' + name(node) + ' ' + why;
        }
        const box = element.getBoundingClientRect();
        if (!box.width || !box.height) return 'zero size';
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return top && !element.contains(top) ? 'covered by ' + name(top) : 'visible and on top';
    }, css).catch(err => 'probe failed: ' + err.message.split('\n')[0]);
}

/** A route failure's report line: the summary, then what the page shows now. */
export async function describeFailure(page, err) {
    const { head, target, found, reasons } = failureSummary(err?.message || err);
    const now = target ? await probeTarget(page, target) : '';
    return [head, target && target + (found ? ' (found)' : ' (never found)'), reasons.join('; '), now && 'now: ' + now].filter(Boolean).join(' | ');
}

export function reportState() {
    const report = { ok: false, routes: [], issues: [], mocked: { browser: 0, host: 0 } };
    const record = (route, kind, detail) => {
        const message = short(detail, kind === 'route' ? 900 : 380);
        const seen = report.issues.find(item => item.route === route && item.kind === kind && item.detail === message);
        if (seen) seen.count++;
        else report.issues.push({ route, kind, detail: message, count: 1 });
    };
    return { report, record, route: 'startup' };
}

export function observe(context, origin, state) {
    const started = new WeakMap();
    context.on('request', req => started.set(req, state.route));
    context.on('response', res => {
        const url = new URL(res.url());
        if (url.origin === origin && res.status() >= 400) state.record(started.get(res.request()) || state.route, 'http', res.status() + ' ' + url.pathname);
    });
    context.on('console', msg => {
        if (msg.type() === 'error') state.record(state.route, 'console', msg.text());
    });
    context.on('page', page => page.on('pageerror', err => state.record(state.route, 'pageerror', err.message)));
    context.on('dialog', dialog => {
        state.record(state.route, 'dialog', dialog.type());
        void dialog.dismiss().catch(() => {});
    });
}

async function listen(server) {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, local, resolve);
    });
    const port = server.address().port;
    if ([8188, 8787, 18188].includes(port)) { await shutServer(server); return listen(server); }
    return port;
}
async function shutServer(server) {
    if (!server?.listening) return;
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
}

async function fixture(base, id) {
    const plugin = path.join(base, 'custom_nodes', pluginName);
    // Only distributable plugin files. Read the working copy so an uncommitted edit is exercised, new files not yet
    // added to git too (a new api/ module left out would stop the plugin loading: "Isolated host did not start").
    const list = execFileSync('git', ['ls-files', '-z', '--', 'web/', 'api/', ':(top,glob)*.py', 'README.md', 'docs/guides/'], { cwd: root, encoding: 'utf8' });
    const added = execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard', '--', 'web/', 'api/', ':(top,glob)*.py'], { cwd: root, encoding: 'utf8' });
    for (const name of (list + added).split('\0').filter(Boolean)) {
        if (path.basename(name).toLowerCase() === 'config.json') continue;
        const source = path.join(root, name);
        if (!fs.existsSync(source)) continue;
        const actual = fs.realpathSync(source);
        if (path.relative(fs.realpathSync(root), actual) !== path.normalize(name)) throw Error('Unexpected source link: ' + name);
        const dest = path.join(plugin, name);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(source, dest);
    }
    const user = path.join(base, 'user', 'default');
    for (const name of ['workflows', 'subgraphs', 'anomalous_model_browser']) await fsp.mkdir(path.join(user, name), { recursive: true });
    await fsp.writeFile(path.join(user, 'comfy.templates.json'), '[]');
    await fsp.writeFile(path.join(user, 'comfy.settings.json'), JSON.stringify({'Comfy.TutorialCompleted': true}));
    await fsp.writeFile(path.join(user, 'anomalous_model_browser/model_check_memory.json'), '{"version":1,"workflows":{}}');
    await poseFixtures(base, plugin);
    await controlFixtures(plugin);
    await fsp.writeFile(path.join(plugin, 'web', 'smoke-instance.txt'), id);
    return plugin;
}

function childEnvironment(base) {
    const env = {};
    // Keep Windows DLL/process lookup and locale, never inherit tokens, proxies or model paths.
    for (const key of ['SystemRoot','WINDIR','SystemDrive','ComSpec','PATH','PATHEXT','LANG','LC_ALL','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE']) {
        if (process.env[key]) env[key] = process.env[key];
    }
    for (const key of ['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','TMPDIR','XDG_CACHE_HOME','HF_HOME','TORCH_HOME']) {
        env[key] = path.join(base, 'private', key);
        fs.mkdirSync(env[key], { recursive: true });
    }
    return { ...env, HF_HUB_OFFLINE:'1', TRANSFORMERS_OFFLINE:'1', DO_NOT_TRACK:'1', NO_PROXY:'*', PYTHONIOENCODING:'utf-8' };
}

function startHost(base, origin, mock) {
    const comfy = comfyRoot(root);
    const python = comfyPython(root, comfy) || 'python';
    const child = spawn(python, ['-B','-s', path.join(root,'tools/ui_smoke_host.py'), path.join(comfy,'main.py'), origin, mock,
        '--base-directory',base,'--cpu','--listen',local,'--port',new URL(origin).port,'--disable-auto-launch',
        '--disable-all-custom-nodes','--whitelist-custom-nodes',pluginName,'--disable-assets','--database-url','sqlite:///:memory:'],
        { cwd:base, env:childEnvironment(base), windowsHide:true, detached:process.platform !== 'win32', stdio:[process.platform === 'win32' ? 'ignore' : 'pipe','pipe','pipe'] });
    let tail = '';
    for (const stream of [child.stdout,child.stderr]) stream.on('data', data => { tail = (tail + data).slice(-2000); });
    let ended = false;
    const closed = new Promise(resolve => {
        child.on('error', error => { tail += error.message; });
        child.once('close', () => { ended = true; resolve(); });
    });
    return {
        async ready(id, signal) {
            const end = Date.now() + 120000;
            while (!ended && Date.now() < end) {
                signal.throwIfAborted();
                const res = await fetch(origin + '/extensions/' + pluginName + '/smoke-instance.txt', {
                    redirect:'error', signal:AbortSignal.timeout(1200),
                }).catch(() => null);
                if (res?.ok && await res.text() === id) return;
                await delay(200);
            }
            throw Error('Isolated host did not start: ' + tail.trim().split(/\r?\n/).slice(-2).join(' '));
        },
        async close() {
            if (!ended && child.pid) {
                if (process.platform === 'win32') {
                    try { execFileSync('taskkill', ['/PID',String(child.pid),'/T','/F'], { windowsHide:true,stdio:'ignore' }); }
                    catch { child.kill(); }
                } else { try { process.kill(-child.pid,'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; } }
            }
            await closed;
        },
    };
}

// Measure the document, the active AMB surface and its ancestors. A sidebar next to a list is fine.
// A competing main scroller must enclose the other and cover most of its working area.
export function layoutIssues(surface) {
    const viewport = document.documentElement;
    const chain = [];
    for (let node = surface; node && node !== document.body; node = node.parentElement) chain.push(node);
    const label = n => n.id || n.classList[0] || n.tagName;
    const issues = [];
    for (const node of new Set([viewport,...chain])) {
        if (node.clientWidth && node.scrollWidth > node.clientWidth) issues.push('horizontal ' + label(node) + ' ' + node.scrollWidth + '>' + node.clientWidth);
    }
    const r = surface.getBoundingClientRect();
    if (r.right > innerWidth + 1 || r.left < -1) issues.push('outside viewport ' + label(surface));
    // The shield covers a picture's box: pictures sharing one would lie under each other's covers.
    const shared = [...document.querySelectorAll('.amb-mask-control ~ .amb-mask-control')][0];
    if (shared) issues.push('several covers in one box ' + label(shared.parentElement));
    const scrolls = [document.scrollingElement,...chain,...surface.querySelectorAll('div,section,main,article')].filter(n => {
        if (!n || !n.clientHeight || n.scrollHeight <= n.clientHeight + 1) return false;
        if (n.clientWidth < r.width * .72 || n.clientHeight < Math.min(r.height, innerHeight) * .55) return false;
        return n === document.scrollingElement || /auto|scroll|overlay/.test(getComputedStyle(n).overflowY);
    });
    for (const outer of new Set(scrolls)) {
        const inner = scrolls.find(n => n !== outer && outer.contains(n));
        if (inner) { issues.push('double-scroll ' + label(outer) + ' > ' + label(inner)); break; }
    }
    return issues;
}

async function exercise(page, origin, plugin, state) {
    const { report, record } = state;
    const loc = s => page.locator(s);
    const button = (node, name) => node.getByRole('button', { name, exact:true });
    const tab = name => page.getByRole('tab', { name,exact:true }).click();
    let shotCount = 0;
    // AMB_SMOKE_ONLY=<pattern>: while writing one route, only it and the startup; the report names what ran.
    const only = process.env.AMB_SMOKE_ONLY && new RegExp(process.env.AMB_SMOKE_ONLY);
    async function step(name, run) {
        if (only && !name.startsWith('startup/') && !only.test(name)) return;
        state.route = name;
        report.routes.push(name);
        try { await run(); }
        catch (err) {
            const source = err.stack?.match(/(?:cast_page|poses|pose_parts|pose_build|pose_wiring|cards|pack_reader|control|drafts|draw_here|job_sheet|tab_complete|tab_drag)\.mjs:\d+:\d+/)?.[0];
            record(name, 'route', [source, await describeFailure(page, err)].filter(Boolean).join(' '));
            if (page.isClosed()) throw err;
            await page.reload({waitUntil:'domcontentloaded'});
            await ready();
        }
    }
    async function check(selector) {
        const surface = loc(selector);
        await surface.waitFor({state:'visible'});
        await surface.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        for (const issue of await surface.evaluate(layoutIssues)) record(state.route, 'layout', issue);
        // AMB_SMOKE_SHOTS=<folder>: a picture of the page at every checked surface, to look at by eye.
        const shots = process.env.AMB_SMOKE_SHOTS;
        if (shots) {
            const name = `${String(++shotCount).padStart(3, '0')}-${state.route}-${selector}`.replace(/[^\w.-]+/g, '_');
            await page.screenshot({ path: path.join(shots, name + '.png') });
        }
    }
    async function shell() {
        // Open is AMB's own state (the .visible class), not what is on screen this instant: the window fades.
        if (!await page.evaluate(() => window.anomalousBrowserInstance.modal.classList.contains('visible'))) await loc('#anomalous-trigger-btn').click();
        await loc('#anomalous-container').waitFor();
    }
    async function rail(id) {
        await shell();
        await loc(id).click();
    }
    async function settings(name) {
        await shell();
        if (!await loc('#anomalous-settings-panel').isVisible()) await loc('#anomalous-global-settings-btn').click();
        await tab(name);
    }
    const row = name => loc('#anomalous-settings-panel .anomalous-scan-setting').filter({has:page.getByText(name,{exact:true})});
    // Ready once AMB's stylesheet applies too (its window then stands fixed): it loads after the page is up.
    const ready = () => page.waitForFunction(() => !!window.anomalousBrowserInstance && !!window.app?.graph
        && getComputedStyle(window.anomalousBrowserInstance.modal).position === 'fixed', null, {timeout:50000});

    // AMB's stylesheet loads after its window is built. Held back on the first load, the closed window must stay
    // out of sight meanwhile (it once sat there unstyled and passed for open, so a click meant to open it was skipped).
    let releaseStyles;
    const heldStyles = new Promise(resolve => { releaseStyles = resolve; });
    await page.route(/\/styles\.css(\?|$)/, async route => { await heldStyles; await route.continue().catch(() => {}); }, {times:1}); // same origin; gone if the page reloaded
    await page.goto(origin, {waitUntil:'domcontentloaded'});
    await step('startup/before-styles', async () => {
        try {
            await page.waitForFunction(() => !!window.anomalousBrowserInstance, null, {timeout:50000});
            assert.equal(await loc('#anomalous-modal').isVisible(), false, 'the closed window shows before its stylesheet');
        } finally { releaseStyles(); }
    });
    await ready();
    await step('startup/reopen', async () => {
        const modal = loc('#anomalous-modal');
        await shell();
        assert.equal(await modal.evaluate(el => el.hidden), false);
        await loc('#anomalous-close').click();
        assert.equal(await modal.evaluate(el => el.hidden), true);
        assert.equal(await modal.isVisible(), false);
        await loc('#anomalous-trigger-btn').waitFor({state:'visible'});
        await shell();
        assert.equal(await modal.evaluate(el => el.hidden), false);
    });
    for (const [name,id,target] of [
        ['home','home','#anomalous-home-panel'], ['models','models','#anomalous-grid'],
        ['gallery','gallery','#anomalous-gallery-panel'], ['workflows','notebook','.anomalous-nb-modal'],
        ['prompts','prompts','#anomalous-prompt-panel'], ['ai','ai','#anomalous-ai-panel .anomalous-copilot-rail'],
    ]) {
        await step(name, async () => {
            await rail('#anomalous-' + id + '-btn');
            await check(target);
        });
        if (name === 'models') await step('models/visibility', () => exerciseModelCover(page, check));
        if (name === 'models') await step('models/tags-fill', () => exerciseTagsFill(page, check));
        if (name === 'models') await step('models/veils', () => exerciseModelVeils(page, check));
        if (name === 'models') await step('models/scan-wall', () => exerciseScanWall(page, check));
    }

    // One rail entry for all that goes back on the canvas: its tabs, Model Check and the way back from it.
    await step('workflows/tabs', async () => {
        const lit = () => loc('#anomalous-rail [aria-current="page"]').evaluateAll(items => items.map(el => el.dataset.page).join());
        await rail('#anomalous-notebook-btn');
        for (const [name, target] of [['搭配','.anomalous-nb-container'],['存档','.anomalous-saves-list'],['工作流','.anomalous-wf-list.is-grid']]) {
            const tabs = loc('.anomalous-page-tabs').filter({visible:true});
            await tabs.getByRole('tab', {name, exact:true}).click();
            await loc(target).filter({visible:true}).first().waitFor();
            assert.equal(await tabs.locator('[aria-selected="true"]').textContent(), name);
            assert.equal(await lit(), 'recipes');
            await check('.anomalous-nb-modal');
        }
        await loc('[data-workflows-check]').click();
        await check('#anomalous-doctor-panel');
        assert.equal(await lit(), 'recipes');
        assert.equal(await loc('#anomalous-page-back').textContent(), '工作流');
        await loc('#anomalous-page-back').click();
        await loc('[data-workflows-check]').waitFor();
        assert.equal(await loc('#anomalous-page-back').isVisible(), false);
    });

    await step('ai/cards', () => exerciseCards(page, { rail, check }));
    await step('copilot/ask-first', async () => {
        const grow = loc('.anomalous-copilot-tool.is-grow');
        await loc('#anomalous-ai-panel .anomalous-copilot-home-input').waitFor(); // the page itself starts a task
        await grow.click();
        await loc('.graph-canvas-panel .anomalous-copilot-home-input').waitFor();
        assert.equal(await loc('.anomalous-modal').first().isVisible(), false, 'beside the canvas the window gives way');
        await check('#anomalous-copilot');
        await grow.click();
        await loc('#anomalous-ai-panel .anomalous-copilot-rail').waitFor();
        await loc('.anomalous-copilot-switch').click();
        await button(page,'先问我').click();
        const dialog = loc('.anomalous-ai-connect-dialog');
        await dialog.locator('[data-level]').first().waitFor();
        assert.deepEqual(await dialog.locator('[data-level]').evaluateAll(items => items.map(el => el.dataset.level)), ['careful','balanced','free']);
        const careful = dialog.locator('[data-level="careful"]');
        await careful.click();
        await page.waitForFunction(() => document.querySelector('[data-level="careful"]')?.getAttribute('aria-checked') === 'true');
        await check('.anomalous-ai-connect-dialog');
        await dialog.locator('.anomalous-ai-connect-close').click();
    });
    // The start says what an AI can do: a card writes the sentence, a picture and a model of the user's own go into the box and out again.
    await step('copilot/start-page', async () => {
        const start = loc('#anomalous-ai-panel .anomalous-copilot-home');
        const inBox = start.locator('.anomalous-copilot-home-chip');
        assert.equal(await start.locator('.anomalous-copilot-home-can').count(), 8);
        await start.locator('[data-start="upscale"]').click();
        await start.locator('.anomalous-copilot-home-can.is-on[data-start="upscale"]').waitFor();
        const picture = start.locator('.anomalous-copilot-home-pics .anomalous-ai-pics-tile').first();
        await picture.click();
        await inBox.waitFor();
        await start.locator('.anomalous-copilot-home-things').click();
        const card = loc('.anomalous-tb-card:not(.is-skeleton)').first();
        await card.locator('.anomalous-tb-open').click();
        await loc('.anomalous-tb-detail').waitFor();
        await loc('.anomalous-tb-back').click();
        await card.click();
        await loc('.anomalous-tb-got .anomalous-tb-note-input').fill('脸用这个');
        await check('.anomalous-ai-connect-dialog');
        await loc('.anomalous-tb-done').click();
        assert.equal(await inBox.count(), 2, 'the picture and the model');
        await check('#anomalous-ai-panel');
        for (let left = 2; left; left -= 1) await inBox.locator('.anomalous-copilot-home-chip-remove').first().click();
        await start.locator('.anomalous-copilot-home-strip-close').click();
        await start.locator('.anomalous-copilot-home-input').fill('');
    });
    // A finished task goes on where it is: what the user writes, then any AI app by the line that names the task.
    await step('copilot/go-on', async () => {
        const mcp = async (app, name, args) => (await (await page.request.post(origin + '/anomalous/mcp', { headers:{'User-Agent':app}, data:{jsonrpc:'2.0', id:1, method:'tools/call', params:{name, arguments:args}} })).json()).result.structuredContent;
        const { task } = await mcp('first-app/1', 'begin_task', {title:'两只猫', new_task:true});
        await mcp('first-app/1', 'report', {text:'画好了', done:true, task});
        await page.evaluate(id => window.anomalousBrowserInstance.openAiTask(id), task);
        const words = loc('#anomalous-ai-panel .anomalous-copilot-message textarea');
        await loc('.anomalous-copilot-beat.is-done').waitFor();
        await words.fill('左边那只换成黑的');
        await words.press('Enter');
        const line = loc('#anomalous-ai-panel .anomalous-copilot-handoff-sentence');
        await line.waitFor();
        assert.ok((await line.textContent()).includes(task), 'the line names the task');
        await check('#anomalous-copilot');
        const taken = await mcp('second-app/1', 'begin_task', {title:'接着做', task});
        assert.deepEqual([taken.task, taken.user_messages.map(item => item.text)], [task, ['左边那只换成黑的']]);
        await line.waitFor({ state:'detached' });
    });
    for (const [theme,name] of [['dark','深色'],['light','浅色']]) {
        await step('settings/theme/' + theme, async () => {
            await settings('外观与交互');
            const radio = page.getByRole('radio',{name,exact:true});
            await radio.click();
            assert.equal(await radio.getAttribute('aria-checked'),'true');
            assert.equal(await loc('html').evaluate(el => el.classList.contains('amb-theme-light')), theme === 'light');
            await check('#anomalous-settings-panel');
            await openFold(page, '图库');
            await exerciseContentRules(page, check, theme);
        });
        await step('gallery/visibility/' + theme, async () => {
            await rail('#anomalous-gallery-btn');
            await exerciseGallery(page, check, theme);
            if (theme === 'dark') await exerciseGalleryVeils(page, check);
            if (theme === 'light') {
                await rail('#anomalous-models-btn');
                const before = page.viewportSize();
                try {
                    await page.setViewportSize({ width: 390, height: 700 });
                    await check('.anomalous-model-types');
                    // Narrow: the page's tabs and the header's buttons stay apart, and the bars wrap instead of widening the page.
                    const under = await loc('#anomalous-header').evaluate(header => {
                        const right = header.querySelector('.anomalous-header-right').getBoundingClientRect();
                        return [...header.querySelectorAll('.anomalous-page-tabs:not([hidden]) button')].filter(tab => {
                            const box = tab.getBoundingClientRect();
                            return box.right > right.left && box.bottom > right.top && box.top < right.bottom;
                        }).map(tab => tab.textContent);
                    });
                    assert.deepEqual(under, [], "tabs under the header's buttons");
                    assert.ok(await loc('#anomalous-grid').evaluate(grid => grid.scrollWidth <= grid.clientWidth), 'the bars fit');
                } finally { await page.setViewportSize(before); }
            }
        });
    }
    await step('settings/page', async () => { await settings('外观与交互'); await exerciseSettingsPage(page, check); });
    await step('settings/first-steps', async () => {
        await settings('备份与帮助');
        await button(row('起步清单'),'打开').click();
        await check('#anomalous-home-panel .anomalous-first-steps');
        assert.equal(await loc('#anomalous-home-panel .anomalous-first-steps-row').count() >= 4, true);
        await loc('#anomalous-home-panel .anomalous-first-steps-hide').click();
        await loc('#anomalous-home-panel .anomalous-first-steps').waitFor({ state: 'hidden' });
    });

    // The UI only discloses presence. Check exact length/content in this private host's config.
    const key = 'smoke.' + randomBytes(416).toString('base64url') + '.invalid';
    async function setKey(value) {
        await settings('模型与网络');
        await button(row('Civitai API Key'), '设置…').click();
        const box = loc('.anomalous-dialog-overlay');
        await box.locator('input').fill(value);
        await button(box, '确定').click();
        await box.getByText(value ? 'API Key 已保存。' : 'API Key 已清除。', {exact:true}).waitFor();
        await button(box,'确定').click();
        const cfg = JSON.parse(await fsp.readFile(path.join(plugin,'api/config.json'),'utf8'));
        assert.ok(cfg.CIVITAI_API_KEY === value,'saved fixture value differs');
    }
    async function afterReload(present) {
        await page.reload({waitUntil:'domcontentloaded'});
        await ready();
        await shell();
        await rail('#anomalous-models-btn');
        await loc('#anomalous-scan-btn').click();
        await loc('#anomalous-scan-panel').getByText(present ? '已设置：要登录才能看的模型也能查。' : '没设置：部分模型要登录 Civitai 才能看。',{exact:true}).waitFor();
        await check('#anomalous-scan-panel');
    }
    await step('settings/key/save', () => setKey(key));
    await step('settings/key/reload', () => afterReload(true));
    await step('settings/key/clear', () => setKey(''));
    await step('settings/key/cleared-after-reload', () => afterReload(false));
    await step('canvas/job-sheet', async () => { await page.reload({waitUntil:'domcontentloaded'}); await ready(); await exerciseJobSheet(page, { check }); }); // before the narrow window (Prompts comes beside it) and the steps that change the canvas
    await step('narrow/home', async () => { await page.setViewportSize({width:640,height:820}); await rail('#anomalous-home-btn'); await check('#anomalous-home-panel'); });
    await step('poses/edit-save-drop-undo', () => exercisePoses(page, { shell, check }));
    await step('poses/parts-new-from-canvas', () => exercisePoseParts(page, { shell, check }));
    await step('poses/build', () => exercisePoseBuild(page, { shell, check }));
    await step('poses/import-export', () => exerciseExchange(page, {shell,check}, origin));
    await step('poses/mcp-confirm-image', () => exercisePoseMcp(page, origin));
    await step('control/extract-depth-menus', () => exerciseControl(page, { shell, check }, origin));
    await step('control/drafts', () => exerciseDrafts(page, { shell, check }, origin));
    await step('home/draw', async () => { await shell(); await exerciseDrawHere(page, { check }, origin); });
    await step('poses/standalone-controls', () => exerciseModules(page, shell, check));
    await step('poses/verified-auto-wire', () => exerciseWiring(page, shell, origin));
    await step('canvas/tab', () => exerciseTab(page, { check }, plugin));
    await step('canvas/wire-tab', () => exerciseTabDrag(page, { check }, plugin));
    await step('canvas/wire-tab-nodes2', () => exerciseTabDragNodes2(page, { check }));
    await step('canvas/wire-tab-nothing', () => exerciseTabNothing(page, { check }));
    await step('canvas/wire-habits', () => exerciseTabHabits(page, plugin));
    await step('ai/pack-reader', () => exercisePackReader(page, { rail, check }, plugin, origin));
    await step('workflows/cast', () => exerciseCast(page, { check }));
    await step('workflows/page', () => exerciseWorkflowPage(page, { shell, check })); // these three last: they leave canvases a reload would ask about
    await step('workflows/comfy', () => exerciseComfyWorkflows(page, { rail, check }, plugin));
    await step('workflows/compare', () => exerciseWorkflowCompare(page, { shell, check }));
}

export async function runSmoke() {
    const state = reportState();
    const cancel = new AbortController();
    const interrupt = () => cancel.abort(Error('Smoke run interrupted'));
    process.once('SIGINT',interrupt);
    process.once('SIGTERM',interrupt);
    let base, host, browser, mock;
    const proxySockets = new Set();
    try {
        base = await fsp.mkdtemp(path.join(os.tmpdir(),'amb-ui-smoke-'));
        const id = randomUUID();
        const plugin = await fixture(base,id);
        await galleryFixture(base);
        mock = http.createServer((req,res) => {
            if (req.url === '/fixture') state.report.mocked.host++;
            res.writeHead(200,{'Content-Type':'application/json'}).end('{}');
        });
        // Chrome can reset an in-flight proxy CONNECT while shutting down.
        mock.on('connection', socket => {
            proxySockets.add(socket);
            socket.on('error', () => socket.destroy());
            socket.once('close', () => proxySockets.delete(socket));
        });
        const proxy = 'http://' + local + ':' + await listen(mock);
        mock.on('connect', (_req,socket) => socket.end('HTTP/1.1 403 Offline\r\nConnection: close\r\n\r\n'));
        const reserve = net.createServer();
        state.report.port = await listen(reserve);
        const origin = 'http://' + local + ':' + state.report.port;
        await shutServer(reserve);
        cancel.signal.throwIfAborted();
        state.route = 'host-startup';
        host = startHost(base,origin,proxy + '/fixture');
        await host.ready(id,cancel.signal);
        state.route = 'chrome-startup';
        // Chrome needs the OS desktop environment on Windows. Playwright creates a fresh profile.
        const chromeEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
            !/token|secret|password|api_?key|proxy/i.test(key)));
        browser = await chromeDriver().launch({channel:'chrome', headless:true, env:chromeEnv,
            ...(process.env.AMB_CHROME ? {executablePath:process.env.AMB_CHROME} : {}),
            args:['--disable-background-networking','--disable-quic','--proxy-server=' + proxy,
                // Chromium otherwise bypasses proxies for *all* loopback ports, including redirects.
                '--proxy-bypass-list=<-loopback>;' + new URL(origin).host,
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
        cancel.signal.throwIfAborted();
        const context = await browser.newContext({viewport:{width:1440,height:900},locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'});
        observe(context,origin,state);
        await context.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
            if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
                state.record(state.route, 'unexpected-local', url.origin + url.pathname);
            }
            state.report.mocked.browser++;
            return route.fulfill({json:{}});
        });
        await context.routeWebSocket('**/*', socket => {
            if (new URL(socket.url()).origin === origin.replace('http:', 'ws:')) socket.connectToServer();
            else { state.report.mocked.browser++; socket.close({code:1000,reason:'offline fixture'}); }
        });
        await context.addInitScript(expected => {
            if (location.origin !== expected) return;
            localStorage.setItem('anomalous_lang','zh');
            localStorage.setItem('anomalous_first_run_hidden','1');
        }, origin);
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        const stopPage = () => void context.close().catch(() => {});
        cancel.signal.addEventListener('abort',stopPage,{once:true});
        cancel.signal.throwIfAborted();
        await exercise(page,origin,plugin,state);
        // Include async responses already started by the last route.
        await page.waitForLoadState('networkidle', {timeout:6000});
        cancel.signal.throwIfAborted();
    } catch (err) { state.record(state.route,'runner', err.message); }
    finally {
        for (const close of [() => browser?.close(), () => host?.close(), () => {
            for (const socket of proxySockets) socket.destroy();
            return shutServer(mock);
        },
            () => base && fsp.rm(base,{recursive:true,force:true,maxRetries:5,retryDelay:200})]) {
            try { await close(); } catch (err) { state.record('cleanup','runner',err.message); }
        }
        process.removeListener('SIGINT',interrupt);
        process.removeListener('SIGTERM',interrupt);
    }
    state.report.ok = !state.report.issues.length;
    return state.report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const report = await runSmoke();
    console.log(JSON.stringify(report,null,process.argv.includes('--json') ? undefined : 2));
    process.exitCode = report.ok ? 0 : 1;
}

// node tests/graph_load_hook.mjs — shared app.loadGraphData hook (web/modules/app_graph_hook.js)
// Proves multiple subscribers (usage_notes + review_sandbox enter/exit/re-enter) never clobber each other.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const mockApp = {
    loadGraphData: null,
};
globalThis.__ambGraphHookApp = mockApp;

const raw = await fs.readFile(new URL('../web/modules/app_graph_hook.js', import.meta.url), 'utf8');
const patched = raw.replace(
    /import\s*\{\s*app\s*\}\s*from\s*'[^']+';/,
    'const app = globalThis.__ambGraphHookApp;',
);
assert.ok(!/^import /m.test(patched), 'app_graph_hook.js imports rewritten cleanly');
const { graphLoadListenerCount, onGraphLoad } = await import(
    `data:text/javascript;base64,${Buffer.from(patched).toString('base64')}`
);

// Non-function loadGraphData: safely returns no-op unsubscribe without installing anything.
const noop = onGraphLoad(() => { throw new Error('must not run'); });
assert.equal(graphLoadListenerCount(), 0);
noop();

const baseCalls = [];
async function baseLoad(graph, clean, restore, name) {
    baseCalls.push({ graph, clean, restore, name });
    return { ok: true, name };
}
mockApp.loadGraphData = baseLoad;

// 1. Single subscriber installed lazily; one wrapper reused across multiple subscribers.
const log = [];
const offUsage = onGraphLoad((result, args) => log.push(['usage', result.name, args[0]]));
const wrapperRef = mockApp.loadGraphData;
assert.notEqual(wrapperRef, baseLoad, 'shared wrapper installed');
assert.equal(wrapperRef.__ambGraphHook, true);
assert.equal(graphLoadListenerCount(), 1);

let res = await mockApp.loadGraphData('g1', true, true, 'start');
assert.deepEqual(res, { ok: true, name: 'start' });
assert.deepEqual(log, [['usage', 'start', 'g1']]);

// 2. Enter sandbox after usage_notes: both run, still only ONE wrapper installed.
log.length = 0;
let offSandbox = onGraphLoad((result, args) => log.push(['sandbox', result.name, args[0]]));
assert.equal(mockApp.loadGraphData, wrapperRef, 'wrapper is not double-wrapped');
assert.equal(graphLoadListenerCount(), 2);

await mockApp.loadGraphData('g2', true, true, 'sandbox-open');
assert.deepEqual(log, [
    ['usage', 'sandbox-open', 'g2'],
    ['sandbox', 'sandbox-open', 'g2'],
]);

// 3. Exit sandbox: usage_notes stays active; sandbox stops; idempotent unsubscribe.
log.length = 0;
offSandbox();
offSandbox();
assert.equal(graphLoadListenerCount(), 1);

await mockApp.loadGraphData('g3', true, true, 'after-exit');
assert.deepEqual(log, [['usage', 'after-exit', 'g3']]);

// 4. Re-enter sandbox: both active again, still the same wrapper.
log.length = 0;
offSandbox = onGraphLoad((result, args) => log.push(['sandbox2', result.name, args[0]]));
assert.equal(mockApp.loadGraphData, wrapperRef);
assert.equal(graphLoadListenerCount(), 2);

await mockApp.loadGraphData('g4', true, true, 're-enter');
assert.deepEqual(log, [
    ['usage', 're-enter', 'g4'],
    ['sandbox2', 're-enter', 'g4'],
]);

// 5. Throwing listener does not break return value or other listeners.
const origWarn = console.warn;
const warnings = [];
console.warn = (...items) => warnings.push(items);
const offBad = onGraphLoad(() => { throw new Error('boom'); });
log.length = 0;
try {
    res = await mockApp.loadGraphData('g5', true, true, 'with-error');
} finally {
    console.warn = origWarn;
}
assert.deepEqual(res, { ok: true, name: 'with-error' });
assert.deepEqual(log, [
    ['usage', 'with-error', 'g5'],
    ['sandbox2', 'with-error', 'g5'],
]);
assert.equal(warnings.length, 1);
offBad();

// 6. Reverse order: unsubscribe usage_notes while sandbox is active; sandbox survives.
log.length = 0;
offUsage();
await mockApp.loadGraphData('g6', true, true, 'sandbox-only');
assert.deepEqual(log, [['sandbox2', 'sandbox-only', 'g6']]);

// 7. Unsubscribing a sibling listener during dispatch prevents it from running in that turn.
let offB = () => {};
const order = [];
const offA = onGraphLoad(() => { order.push('A'); offB(); });
offB = onGraphLoad(() => { order.push('B'); });
await mockApp.loadGraphData('g7', true, true, 'mid-unsub');
assert.deepEqual(order, ['A']);
offA();
offSandbox();

// 8. If host swaps app.loadGraphData with a brand new function, next subscribe wraps it cleanly.
const altLoad = async (name) => ({ alt: name });
mockApp.loadGraphData = altLoad;
const altLog = [];
const offAlt = onGraphLoad((result) => altLog.push(result.alt));
assert.notEqual(mockApp.loadGraphData, altLoad);
assert.deepEqual(await mockApp.loadGraphData('hello'), { alt: 'hello' });
assert.deepEqual(altLog, ['hello']);
offAlt();

console.log('graph_load_hook ok');

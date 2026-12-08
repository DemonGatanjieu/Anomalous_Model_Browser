import assert from 'node:assert/strict';
import { queueTracked, varySeeds } from '../web/modules/mcp_run.js';

// Only the host is substituted: its queue drains batches (last filed first), emits request IDs, and calls widgets around
// submissions. `legacy` keeps the queue on the app (app.nextQueueRequestId, app.processingQueue); `submission` is the newer
// frontend's QueueSubmission (app.queueSubmission, nothing on the app); `hidden` the same with its state out of reach.
function host({ failAt = 0, manual = false, refuse = null, variant = 'legacy', announce = true } = {}) {
    const api = new EventTarget();
    const events = (name, detail) => api.dispatchEvent(Object.assign(new Event(name), { detail }));
    let count = 0;
    const hooks = [];
    api.queuePrompt = async () => {
        const n = ++count;
        await Promise.resolve();
        if (n === failAt) throw Object.assign(new Error('invalid graph'), refuse ? { response: refuse, toString: () => 'Prompt outputs failed validation' } : {});
        return { prompt_id: `p${n}` };
    };
    const queue = {
        nextQueueRequestId: 0, processingQueue: false, queueItems: [],
        async queuePrompt(number, batchCount) {
            const requestId = this.nextQueueRequestId++;
            this.queueItems.push({ number, batchCount, requestId });
            if (announce) events('promptQueueing', { requestId, batchCount });
            if (this.processingQueue) return false;
            this.processingQueue = true;
            try {
                while (this.queueItems.length) {
                    const item = this.queueItems.pop();
                    let queuedCount = 0;
                    for (let i = 0; i < item.batchCount; i++) {
                        hooks.push('before');
                        try {
                            const result = await api.queuePrompt(item.number, { output: { n: count + 1 } });
                            assert.ok(result.prompt_id);
                            if (manual && count === 1) void app.queuePrompt(0, 1);
                        } catch { break; }
                        queuedCount++;
                        hooks.push('after');
                    }
                    if (queuedCount > 0) events('promptQueued', { number: item.number, batchCount: queuedCount, requestId: item.requestId });
                }
            } finally { this.processingQueue = false; }
            return true;
        },
    };
    const app = variant === 'legacy' ? queue
        : { queueSubmission: variant === 'submission' ? queue : undefined, queuePrompt: (...args) => queue.queuePrompt(...args) };
    return { app, api, hooks, queue };
}
const VARIANTS = ['legacy', 'submission', 'hidden'];

for (const variant of VARIANTS) for (const manual of [false, true]) {
    const { app, api, hooks } = host({ manual, variant });
    const original = api.queuePrompt;
    const result = await queueTracked(app, api, 2);
    assert.deepEqual(result.prompt_ids, ['p1', 'p2'], variant);
    assert.equal(result.queued, 2);
    assert.equal(api.queuePrompt, original);
    await new Promise(setImmediate); // a later manual batch may still be draining
    assert.deepEqual(hooks, Array(manual ? 3 : 2).fill(['before', 'after']).flat());
}
for (const variant of VARIANTS) {
    const { app, api, queue } = host({ manual: true, variant });
    const submit = api.queuePrompt;
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let count = 0;
    api.queuePrompt = async function (...args) {
        if (++count === 3) await held;
        return submit.apply(this, args);
    };
    const result = await queueTracked(app, api, 2);
    assert.deepEqual(result.prompt_ids, ['p1', 'p2']);
    assert.equal(queue.processingQueue, true, 'AI receipt does not wait for the manual batch behind it');
    release();
    await new Promise(setImmediate);
}
for (const variant of VARIANTS) {
    const { app, api } = host({ failAt: 2, manual: true, variant });
    const result = await queueTracked(app, api, 3);
    assert.deepEqual(result.prompt_ids, ['p1'], 'manual submission after a partial failure is not captured');
    assert.match(result.submission_error, /invalid graph/);
}
for (const variant of VARIANTS) {
    // the first prompt refused: no promptQueued comes (nothing queued), the receipt still ends
    const { app, api } = host({ failAt: 1, variant });
    assert.equal((await queueTracked(app, api)).queued, 0);
    const result = await queueTracked(app, api);
    assert.deepEqual(result.prompt_ids, ['p2'], 'failed capture leaves no listeners or wrapper behind');
}
for (const variant of ['legacy', 'submission']) {
    const { app, api } = host({ variant });
    const first = queueTracked(app, api, 2);
    await assert.rejects(queueTracked(app, api), /another batch/, 'a busy queue the frontend shows is refused before anything is filed');
    assert.deepEqual((await first).prompt_ids, ['p1', 'p2']);
}
{
    // the busy flag out of reach: the native queue files our request behind the running batch and answers false at once;
    // that batch's prompts are neither taken as ours nor cut, and ours goes later without a receipt
    const { app, api } = host({ variant: 'hidden' });
    const sent = [];
    const submit = api.queuePrompt;
    api.queuePrompt = async (number, prompt) => { sent.push(prompt.output); return submit(number, prompt); };
    const first = queueTracked(app, api, 2);
    const second = await queueTracked(app, api, 1, { cut: () => ({ cut: true }) });
    assert.deepEqual(second.prompt_ids, []);
    assert.match(second.submission_error, /waits in its queue/);
    assert.deepEqual((await first).prompt_ids, ['p1', 'p2'], 'the running batch keeps its own receipt');
    await new Promise(setImmediate);
    assert.equal(sent.length, 3, 'the filed request still goes after it');
    assert.ok(sent.every(output => !output.cut), 'no prompt cut by a request that did not own it');
}
{
    // a frontend that announces nothing: not followed, but no hang and nothing left behind
    const { app, api } = host({ variant: 'hidden', announce: false });
    const original = api.queuePrompt;
    const result = await queueTracked(app, api);
    assert.deepEqual(result.prompt_ids, []);
    assert.match(result.submission_error, /did not announce/);
    assert.equal(api.queuePrompt, original);
    await new Promise(setImmediate);
}
{
    // a native queue that gives up after its first await (sign-in, workspace) answers false late: the receipt ends
    const { app, api } = host({ variant: 'hidden' });
    app.queuePrompt = async () => { api.dispatchEvent(Object.assign(new Event('promptQueueing'), { detail: { requestId: 7, batchCount: 1 } })); await null; return false; };
    const result = await queueTracked(app, api);
    assert.equal(result.queued, 0);
    assert.match(result.submission_error, /Only 0 of 1/);
    await assert.rejects(queueTracked({ queueSubmission: {} }, api), /cannot queue prompts/);
}
{
    // ComfyUI's refusal goes on as data too, for the server to say what to do next.
    const refuse = { error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation', details: '' },
        node_errors: { 3: { class_type: 'KSampler', errors: [{ type: 'required_input_missing', message: 'Required input is missing', details: 'model', extra_info: { input_name: 'model' } }] } } };
    const result = await queueTracked(...Object.values(host({ failAt: 1, refuse })).slice(0, 2));
    assert.equal(result.queued, 0);
    assert.equal(result.refusal.type, 'prompt_outputs_failed_validation');
    assert.deepEqual(result.refusal.nodes, [{ node: '3', class_type: 'KSampler', type: 'required_input_missing', message: 'Required input is missing',
        details: 'model', input: 'model', value: undefined }]);
}
console.log('mcp_run: exact receipts on old and QueueSubmission frontends, manual interleaving, partial failure, busy queues and cleanup passed');

// A batch of tries with a seed held fixed: it counts up while queued (N pictures, not one), then is as it was.
{
    const seedNode = (control, value = 7) => {
        const seed = { name: 'seed', value };
        seed.linkedWidgets = [{ name: 'control_after_generate', value: control }];
        return { widgets: [seed, { name: 'steps', value: 20 }] };
    };
    const held = seedNode('fixed');
    const random = seedNode('randomize');
    const { app, api } = host();
    app.graph = { _nodes: [held, random] };
    const seen = [];
    const submit = api.queuePrompt;
    api.queuePrompt = async (...args) => {
        seen.push(held.widgets[0].linkedWidgets[0].value);
        held.widgets[0].value += 1; // what the native 'increment' control does after each prompt
        return submit(...args);
    };
    await queueTracked(app, api, 3);
    assert.deepEqual(seen, ['increment', 'increment', 'increment']);
    assert.deepEqual([held.widgets[0].value, held.widgets[0].linkedWidgets[0].value], [7, 'fixed'], 'the canvas keeps its seed');
    assert.equal(random.widgets[0].linkedWidgets[0].value, 'randomize', 'a seed that changes anyway is left alone');
    const undo = varySeeds({ _nodes: [held] });
    assert.equal(held.widgets[0].linkedWidgets[0].value, 'increment');
    undo();
    assert.equal(held.widgets[0].linkedWidgets[0].value, 'fixed');
    const single = host();
    single.app.graph = { _nodes: [held] };
    single.api.queuePrompt = async (...args) => { seen.push(held.widgets[0].linkedWidgets[0].value); return { prompt_id: 'one' }; };
    await queueTracked(single.app, single.api, 1);
    assert.equal(seen.at(-1), 'fixed', 'one run keeps the seed it was given');
}
console.log('mcp_run: seeds ok');

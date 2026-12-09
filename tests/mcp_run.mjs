import assert from 'node:assert/strict';
import { queueTracked, varySeeds } from '../web/modules/mcp_run.js';

// Only the host is substituted: its queue drains batches (last filed first), sends a batch's prompts before the next request
// it holds, and calls widgets around submissions. Four kinds of frontend:
//   legacy      the queue on the app, announced (app.nextQueueRequestId, app.processingQueue, promptQueueing/promptQueued)
//   submission  newer QueueSubmission: announced, nothing on the app, its busy flag readable at app.queueSubmission
//   hidden      the same with its state out of reach
//   bare        an old or slim frontend: state out of reach and nothing announced
// `wrapped` puts another extension's async app.queuePrompt in front, awaiting a task before the native one.
function host({ failAt = 0, manual = false, refuse = null, variant = 'legacy', wrapped = false } = {}) {
    const api = new EventTarget();
    const announce = variant !== 'bare';
    const events = (name, detail) => announce && api.dispatchEvent(Object.assign(new Event(name), { detail }));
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
            events('promptQueueing', { requestId, batchCount });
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
                            if (manual && count === 1) void file(0, 1); // the user presses Queue during our batch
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
    const file = queue.queuePrompt.bind(queue); // the native method, even after an extension wraps the app's
    const app = variant === 'legacy' ? queue : { queueSubmission: variant === 'submission' ? queue : undefined, queuePrompt: file };
    if (wrapped) {
        const inner = app.queuePrompt.bind(app);
        app.queuePrompt = async (...args) => { await new Promise(setImmediate); return inner(...args); };
    }
    return { app, api, hooks, queue, file };
}
const KINDS = [
    ['legacy'], ['submission'], ['hidden'], ['bare'],
    ['legacy', true], ['submission', true], ['hidden', true], ['bare', true],
].map(([variant, wrapped = false]) => ({ variant, wrapped, name: `${variant}${wrapped ? ' behind an async extension' : ''}` }));
const tick = () => new Promise(setImmediate);

// exact receipts, a manual request filed during our batch (sent after it) not taken, the wrapper gone afterwards
for (const kind of KINDS) for (const manual of [false, true]) {
    const { app, api, hooks } = host({ ...kind, manual });
    const original = api.queuePrompt;
    const result = await queueTracked(app, api, 2);
    assert.deepEqual(result.prompt_ids, ['p1', 'p2'], kind.name);
    assert.equal(result.submission_error, undefined, kind.name);
    assert.equal(api.queuePrompt, original);
    await tick(); await tick(); // a later manual batch may still be draining
    assert.deepEqual(hooks, Array(manual ? 3 : 2).fill(['before', 'after']).flat(), kind.name);
}
// the receipt does not wait for a manual batch behind ours
for (const kind of KINDS) {
    const { app, api, queue } = host({ ...kind, manual: true });
    const submit = api.queuePrompt;
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let count = 0;
    api.queuePrompt = async function (...args) {
        if (++count === 3) await held;
        return submit.apply(this, args);
    };
    const result = await queueTracked(app, api, 2);
    assert.deepEqual(result.prompt_ids, ['p1', 'p2'], kind.name);
    assert.equal(queue.processingQueue, true, `${kind.name}: AI receipt does not wait for the manual batch behind it`);
    release();
    await tick();
}
// a refusal part way: what went is ours, the manual request after it is not
for (const kind of KINDS) {
    const { app, api } = host({ ...kind, failAt: 2, manual: true });
    const result = await queueTracked(app, api, 3);
    assert.deepEqual(result.prompt_ids, ['p1'], `${kind.name}: manual submission after a partial failure is not captured`);
    assert.match(result.submission_error, /invalid graph/);
    await tick();
}
// the first prompt refused (no promptQueued comes), ComfyUI's refusal as data, and nothing left behind for the next run
for (const kind of KINDS) {
    const refuse = { error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation', details: '' },
        node_errors: { 3: { class_type: 'KSampler', errors: [{ type: 'required_input_missing', message: 'Required input is missing', details: 'model', extra_info: { input_name: 'model' } }] } } };
    const { app, api } = host({ ...kind, failAt: 1, refuse });
    const failed = await queueTracked(app, api);
    assert.equal(failed.queued, 0, kind.name);
    assert.equal(failed.refusal.type, 'prompt_outputs_failed_validation');
    assert.deepEqual(failed.refusal.nodes, [{ node: '3', class_type: 'KSampler', type: 'required_input_missing', message: 'Required input is missing',
        details: 'model', input: 'model', value: undefined }]);
    assert.deepEqual((await queueTracked(app, api)).prompt_ids, ['p2'], `${kind.name}: failed capture leaves no listeners or wrapper behind`);
}
// `cut` changes only our prompts; a manual request sent right after ours goes as it was
for (const kind of KINDS) {
    const { app, api } = host(kind);
    const sent = [];
    const submit = api.queuePrompt;
    api.queuePrompt = async (number, prompt) => { sent.push(prompt.output); return submit(number, prompt); };
    const run = queueTracked(app, api, 2, { cut: output => ({ ...output, cut: true }) });
    void app.queuePrompt(0, 1); // the user presses Queue at once
    assert.deepEqual((await run).prompt_ids, ['p1', 'p2'], kind.name);
    await tick(); await tick();
    assert.deepEqual(sent.map(output => Boolean(output.cut)), [true, true, false], kind.name);
}
// a busy queue the frontend shows is refused before anything is filed
for (const kind of KINDS.filter(kind => ['legacy', 'submission'].includes(kind.variant) && !kind.wrapped)) {
    const { app, api } = host(kind);
    const first = queueTracked(app, api, 2);
    await assert.rejects(queueTracked(app, api), /another batch/, kind.name);
    assert.deepEqual((await first).prompt_ids, ['p1', 'p2']);
}
// a busy flag out of reach: the native queue files ours behind the running batch and answers false at once; that batch's
// prompts are neither taken as ours nor cut, and ours goes later without a receipt
for (const kind of KINDS.filter(kind => ['hidden', 'bare'].includes(kind.variant) && !kind.wrapped)) {
    const { app, api } = host(kind);
    const sent = [];
    const submit = api.queuePrompt;
    api.queuePrompt = async (number, prompt) => { sent.push(prompt.output); return submit(number, prompt); };
    const first = queueTracked(app, api, 2);
    const second = await queueTracked(app, api, 1, { cut: () => ({ cut: true }) });
    assert.deepEqual(second.prompt_ids, [], kind.name);
    assert.match(second.submission_error, /waits in its queue/);
    assert.deepEqual((await first).prompt_ids, ['p1', 'p2'], `${kind.name}: the running batch keeps its own receipt`);
    await tick();
    assert.equal(sent.length, 3, 'the filed request still goes after it');
    assert.ok(sent.every(output => !output.cut), 'no prompt cut by a request that did not own it');
}
// behind an extension's await, a batch that started meanwhile is seen when ours is announced: ours waits, nothing taken or cut
for (const kind of KINDS.filter(kind => ['legacy', 'submission'].includes(kind.variant) && kind.wrapped)) {
    const { app, api, file } = host(kind);
    const sent = [];
    const submit = api.queuePrompt;
    // each send takes a while, so the user's batch is still going when ours is announced
    api.queuePrompt = async (number, prompt) => { sent.push(prompt.output); await new Promise(resolve => setTimeout(resolve, 5)); return submit(number, prompt); };
    const run = queueTracked(app, api, 1, { cut: () => ({ cut: true }) });
    void file(0, 2); // a batch the user started directly while the extension awaited
    const result = await run;
    assert.deepEqual(result.prompt_ids, [], kind.name);
    assert.match(result.submission_error, /waits in its queue|another batch/, kind.name);
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.equal(sent.length, 3, 'ours still goes after that batch');
    assert.ok(sent.every(output => !output.cut), `${kind.name}: no prompt cut by a request that did not own it`);
}
{
    // a frontend that answers false after its first await (sign-in, workspace) and sends nothing: the receipt ends
    const { app, api } = host({ variant: 'hidden' });
    app.queuePrompt = async () => { api.dispatchEvent(Object.assign(new Event('promptQueueing'), { detail: { requestId: 7, batchCount: 1 } })); await null; return false; };
    const result = await queueTracked(app, api);
    assert.equal(result.queued, 0);
    assert.match(result.submission_error, /did not send this run/);
}
{
    // a frontend that finishes without sending anything at all
    const { app, api } = host({ variant: 'bare' });
    app.queuePrompt = async () => true;
    const original = api.queuePrompt;
    const result = await queueTracked(app, api, 2);
    assert.deepEqual(result.prompt_ids, []);
    assert.match(result.submission_error, /finished without sending/);
    assert.equal(api.queuePrompt, original);
    await assert.rejects(queueTracked({ queueSubmission: {} }, api), /cannot queue prompts/);
}
console.log('mcp_run: exact receipts on legacy, QueueSubmission (seen and hidden), silent and extension-wrapped frontends; manual requests, cut, refusals, busy queues and cleanup passed');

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

// node tests/model_memory.mjs — Model Check's remembered choices (model_memory.js).
import assert from 'node:assert/strict';
import {
    cleanMemory, emptyMemory, findWorkflow, forgetPick, pickFor, rememberPick, suggestionFor, workflowSignature,
} from '../web/modules/model_memory.js';

const sig = workflowSignature([{ type: 'LoraLoader', value: 'a\\style.safetensors' }, { type: 'CheckpointLoaderSimple', value: 'base.safetensors' }]);

// The signature does not care about slashes or order.
assert.equal(sig, workflowSignature([{ type: 'CheckpointLoaderSimple', value: 'base.safetensors' }, { type: 'LoraLoader', value: 'a/style.safetensors' }]));

// A choice is found again by the workflow's id, or by its models when it opens without that id.
{
    const memory = emptyMemory();
    rememberPick(memory, { key: 'wf-1', sig, name: 'Theirs' }, 'a\\style.safetensors', { to: 'mine\\style.safetensors', hash: 'H', size: 5 }, 10);
    assert.equal(pickFor(memory, 'wf-1', '', 'a\\style.safetensors').to, 'mine\\style.safetensors');
    assert.equal(pickFor(memory, '', sig, 'a\\style.safetensors').to, 'mine\\style.safetensors');
    assert.equal(pickFor(memory, 'other', 'other-sig', 'a\\style.safetensors'), null);
    assert.equal(pickFor(memory, 'another-file', sig, 'a\\style.safetensors'), null);
    // An id-less legacy workflow is migrated under its signature.
    rememberPick(memory, { key: '', sig, name: 'Theirs' }, 'base.safetensors', { to: 'mine.safetensors' }, 20);
    assert.deepEqual(Object.keys(memory.workflows), [`sig:${sig}`]);
    assert.equal(Object.keys(findWorkflow(memory, 'new-random-id', sig).picks).length, 2);
}

// Picking the same file again is no choice; forgetting the last one drops the workflow.
{
    const memory = emptyMemory();
    rememberPick(memory, { key: 'wf', sig: 's', name: '' }, 'x.safetensors', { to: 'x.safetensors' });
    assert.deepEqual(memory.workflows, {});
    rememberPick(memory, { key: 'wf', sig: 's', name: '' }, 'x.safetensors', { to: 'y.safetensors' });
    assert.equal(forgetPick(memory, 'wf', 's', 'x.safetensors'), true);
    assert.deepEqual(memory.workflows, {});
    assert.equal(forgetPick(memory, 'wf', 's', 'x.safetensors'), false);
}

// Another workflow's choice for a file of the same name is only a suggestion, the newest first.
{
    const memory = emptyMemory();
    rememberPick(memory, { key: 'w1', sig: 's1', name: 'Old' }, 'sub/style.safetensors', { to: 'one.safetensors' }, 1);
    rememberPick(memory, { key: 'w2', sig: 's2', name: 'New' }, 'other/STYLE.safetensors', { to: 'two.safetensors' }, 2);
    assert.deepEqual(suggestionFor(memory, 'w3', 's3', 'style.safetensors'), { to: 'two.safetensors', name: 'New', at: 2 });
    assert.equal(suggestionFor(memory, 'w2', 's2', 'style.safetensors').to, 'one.safetensors'); // never its own
    assert.equal(pickFor(memory, 'w3', 's3', 'style.safetensors'), null);
}

// A damaged file reads as what can be used of it.
{
    const memory = cleanMemory({ workflows: { a: { picks: { x: { to: 'y' }, bad: { to: 5 }, '': { to: 'z' } } }, b: null, c: { picks: {} } } });
    assert.deepEqual(Object.keys(memory.workflows), ['a']);
    assert.deepEqual(Object.keys(memory.workflows.a.picks), ['x']);
    assert.deepEqual(cleanMemory(null), emptyMemory());
}

// Caps: the oldest workflows go.
{
    const memory = emptyMemory();
    for (let i = 0; i < 305; i += 1) rememberPick(memory, { key: `w${i}`, sig: `s${i}`, name: '' }, 'a', { to: 'b' }, i);
    assert.equal(Object.keys(memory.workflows).length, 300);
    assert.equal(memory.workflows.w0, undefined);
    assert.ok(memory.workflows.w304);
}

console.log('model_memory: ok');

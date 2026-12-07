import assert from 'node:assert/strict';
import { describeWorkflow, docKind, MAX_NOTE_CHARS, MAX_TEXT_BYTES, readDoc } from '../web/modules/ai_start_docs.js';

// Words as the locale writes them, keys and values plainly.
const t = (key, params = {}) => (key === 'listSeparator' ? ', ' : `${key}${Object.keys(params).length ? ` ${JSON.stringify(params)}` : ''}`);
const file = (name, text, size = Buffer.byteLength(text)) => ({ name, size, text: async () => text });
const failsWith = async (doc, key) => assert.rejects(readDoc(doc, t), error => error.message === key);

// Only workflows and plain words come along; sizes are checked before reading.
assert.deepEqual(['a.json', 'b.TXT', 'c.md', 'd.py', 'e.html', 'f'].map(name => docKind({ name })), ['workflow', 'text', 'text', null, null, null]);
await failsWith(file('run.py', 'import os'), 'aiStartDocUnsupported');
await failsWith({ name: 'big.txt', size: MAX_TEXT_BYTES + 1, text: async () => assert.fail('a file too big is never read') }, 'aiStartDocTooBig');
await failsWith(file('broken.json', '{ nope'), 'aiStartDocNotWorkflow');
await failsWith(file('list.json', '[1, 2]'), 'aiStartDocNotWorkflow');

// Words: as they are, cut to fit one message.
{
    const doc = await readDoc(file('idea.md', '# 想法\r\n一个女孩<script>alert(1)</script>'), t);
    assert.equal(doc.kind, 'text');
    assert.ok(doc.text.includes('一个女孩<script>alert(1)</script>')); // plain text; the page puts it in as text only
    const long = await readDoc(file('long.txt', 'x'.repeat(5000)), t);
    assert.ok(long.text.length < 2000 && long.text.includes('aiStartDocCut'));
    assert.ok(MAX_NOTE_CHARS < 2000);
}

// A workflow is described, never run: its nodes, how many of each, the model files it names; both ways ComfyUI writes one.
{
    const ui = { nodes: [
        { type: 'KSampler', widgets_values: [1, 'fixed', 20] },
        { type: 'KSampler', widgets_values: [2, 'fixed', 10] },
        { type: 'UNETLoader', widgets_values: ['Anima\\realskin_13.safetensors', 'default'] },
        { type: 'LoraLoader', widgets_values: ['style.safetensors', 1, 1] },
    ] };
    assert.deepEqual(describeWorkflow(ui), { count: 4, types: [['KSampler', 2], ['UNETLoader', 1], ['LoraLoader', 1]], models: ['realskin_13.safetensors', 'style.safetensors'] });
    const api = { 3: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sdxl/base.safetensors' } }, 4: { class_type: 'KSampler', inputs: { steps: 20 } } };
    assert.deepEqual(describeWorkflow(api), { count: 2, types: [['CheckpointLoaderSimple', 1], ['KSampler', 1]], models: ['base.safetensors'] });
    const doc = await readDoc(file('两段.json', JSON.stringify(ui)), t);
    assert.equal(doc.kind, 'workflow');
    assert.ok(doc.text.startsWith('aiStartWorkflowNote') && doc.text.includes('KSampler ×2') && doc.text.includes('realskin_13.safetensors'));
}

console.log('ai start docs: only workflows and words, sizes first, described not run OK');

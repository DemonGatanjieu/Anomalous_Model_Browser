// node tests/comfy_workflows.mjs — a copy of an AMB workflow in ComfyUI's own list (comfy_workflows.js): never over a
// file there, the same one not twice, AMB's marks and its number left out; and ComfyUI's own opened as that very file.
import assert from 'node:assert/strict';
import './load_order/page.mjs';

let files;
let calls;
let race = null; // a file another page saves just before ours is written
const listed = () => Object.keys(files).map(path => ({ path }));
const workflows = {
    list: [], activeWorkflow: null,
    get workflows() { return this.list; },
    async syncWorkflows() { calls.push('sync'); this.list = listed(); },
    getWorkflowByPath(path) { return this.list.find(file => file.path === path) || null; },
};
const host = {
    extensionManager: { workflow: workflows },
    user: 'someone',
    async loadGraphData(...given) { calls.push(['load', ...given]); },
    async getUserData(path) { return path in files ? { status: 200, text: async () => files[path] } : { status: 404 }; },
    async fetchApi(url, { method, body }) {
        const { pathname, searchParams } = new URL(url, 'http://x');
        const path = decodeURIComponent(pathname.replace('/userdata/', ''));
        assert.deepEqual([method, searchParams.get('overwrite')], ['POST', 'false'], 'ComfyUI is told never to write over a file');
        calls.push(path);
        if (race) { files[path] = race; race = null; }
        if (path.includes('full')) return { ok: false, status: 507 };
        if (path in files) return { ok: false, status: 409 };
        files[path] = body;
        return { ok: true, status: 200 };
    },
};
globalThis.__loadOrderStand = host;
const { comfyFileName, copyToComfy, openComfyWorkflow } = await import('../web/modules/comfy_workflows.js');
const fresh = (given = {}) => { files = { ...given }; calls = []; workflows.list = []; workflows.activeWorkflow = null; };

// A name as a file's.
assert.equal(comfyFileName(' 人像: 放大/两遍? '), '人像 放大 两遍');
assert.equal(comfyFileName('..hidden.'), 'hidden');
assert.equal(comfyFileName('***'), 'workflow');
assert.equal(comfyFileName(undefined), 'workflow');
assert.equal(comfyFileName('x'.repeat(300)).length, 100);

const own = { id: 'its-own', nodes: [{ id: 1 }], links: [], extra: { ds: { scale: 1 }, anomalous_card: 'a.json', anomalous_preset: '', anomalous_saves: 'k' } };
const before = structuredClone(own);

// Put there, without what is AMB's; ComfyUI's list knows it at once.
fresh();
assert.deepEqual(await copyToComfy(own, '海边'), { name: '海边', there: false });
assert.deepEqual(JSON.parse(files['workflows/海边.json']), { nodes: [{ id: 1 }], links: [], extra: { ds: { scale: 1 } } });
assert.deepEqual(own, before, 'the card\'s own stays as it is');
assert.equal(calls.at(-1), 'sync');

// Again: it is there already, and nothing is sent.
calls = [];
assert.deepEqual(await copyToComfy(own, '海边'), { name: '海边', there: true });
assert.deepEqual(calls, ['sync']);

// Another of that name, in other capitals too: left alone, ours gets a number.
fresh({ 'workflows/Beach.json': '{"nodes":[]}', 'workflows/beach (2).json': 'x' });
assert.deepEqual(await copyToComfy(own, 'beach'), { name: 'beach (3)', there: false });
assert.equal(files['workflows/Beach.json'], '{"nodes":[]}');

// Taken in the very moment.
fresh();
race = '{"nodes":[2]}';
assert.deepEqual(await copyToComfy(own, 'now'), { name: 'now (2)', there: false });
assert.equal(files['workflows/now.json'], '{"nodes":[2]}');

// What goes wrong is said, not tried under a hundred names.
fresh();
await assert.rejects(copyToComfy(own, 'full'), /507/);
assert.equal(calls.length, 2);

// Opened as that very file; one saved since the page opened is found; the one open already is left as it stands.
fresh({ 'workflows/a/b.json': '{}' });
const file = { path: 'workflows/a/b.json', activeState: { nodes: [] }, async load() { calls.push('read'); } };
workflows.syncWorkflows = async function sync() { calls.push('sync'); this.list = [file]; };
await openComfyWorkflow('a/b.json');
assert.deepEqual(calls, ['sync', 'read', ['load', file.activeState, true, true, file]]);
workflows.activeWorkflow = file;
calls = [];
await openComfyWorkflow('a/b.json');
assert.deepEqual(calls, []);
await assert.rejects(openComfyWorkflow('gone.json'));
console.log('comfy_workflows ok');

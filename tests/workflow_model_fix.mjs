// node tests/workflow_model_fix.mjs — a saved workflow's models as one list (recipe_identity.js), the same for the
// state in its details bar, the reading view and the model list of its values: a control model a model patch
// loader loads (Anima LLLite through ComfyUI's ModelPatchLoader), one the LLLite node loads itself, one inside a
// subgraph and one a third-party loader names; each looked up in its own folder, never a guessed one. Then a
// missing one's candidate found as Model Check finds one (workflow_model_fix.js: same hash, one file of the same
// size, a contradiction), the counts the bar says, and Model Check's fixes kept for a sync to saved workflows
// (model_check_sync.js): pending while the node still holds the file, one per old value, gone after an undo.
import assert from 'node:assert/strict';
import './load_order/page.mjs';

const host = {};
globalThis.__loadOrderStand = host;
const { deriveRecipeModelReferences, referenceFolderTypes } = await import('../web/modules/recipe_identity.js');
const { readFlow } = await import('../web/modules/recipe_flow.js');
const { modelChoices, referenceFor, lackingReferences } = await import('../web/modules/reading_view.js');
const { findCandidates, missingCounts, candidateFolders, sameName } = await import('../web/modules/workflow_model_fix.js');
const { noteFix, pendingFixes, forgetFixes } = await import('../web/modules/model_check_sync.js');
const { canvasSource, markedWithCard, sourceCard } = await import('../web/modules/canvas_source.js');
const { withoutSaves } = await import('../web/modules/recipe_parser.js');

const NAMES = {
    UNETLoader: ['unet_name', 'weight_dtype'], ModelPatchLoader: ['name'], AnimaLLLiteApply: ['strength', 'start_percent', 'end_percent'],
    AnimaLLLiteApply_sdscripts: ['lllite_name', 'strength', 'start_percent', 'end_percent', 'preserve_wrapper'],
    CLIPTextEncode: ['text'], EmptyLatentImage: ['width', 'height', 'batch_size'], LoadImage: ['image', 'upload'],
    KSampler: ['seed', 'control_after_generate', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'], SaveImage: ['filename_prefix'],
};
const names = type => NAMES[type] || [];
let linkId = 0;
const workflow = () => {
    const nodes = [];
    const links = [];
    const node = (id, type, values = [], feeds = {}) => {
        const inputs = Object.entries(feeds).map(([name, origin]) => {
            linkId += 1;
            links.push([linkId, origin, 0, id, 0, '*']);
            return { name, link: linkId };
        });
        nodes.push({ id, type, title: type, widgets_values: values, inputs, mode: 0 });
    };
    node(1, 'UNETLoader', ['anima/anima-base.safetensors', 'default']);
    node(2, 'ModelPatchLoader', ['animaTileRepair_v20.safetensors']);
    node(3, 'LoadImage', ['tile.png', 'image']);
    node(4, 'AnimaLLLiteApply', [0.8, 0, 1], { model: 1, model_patch: 2, image: 3 });
    node(5, 'CLIPTextEncode', ['a fox'], {});
    node(6, 'EmptyLatentImage', [1024, 1024, 1]);
    node(7, 'KSampler', [7, 'fixed', 28, 5, 'euler', 'normal', 1], { model: 4, positive: 5, negative: 5, latent_image: 6 });
    node(8, 'SaveImage', ['fox'], { images: 7 });
    node(9, 'AnimaLLLiteApply_sdscripts', ['lllite/lineart.safetensors', 1, 0, 1, true], { model: 1, image: 3 });
    node(10, 'SomeoneElsesLoader', ['extras/odd-file.safetensors', 3]);
    return { nodes, links, extra: { anomalous_hashes: { '2_animaTileRepair_v20.safetensors': { hash: 'c'.repeat(64), size: 314572800 } } } };
};

// 1. One list: the references saved with an older card (only the base model), then every other model file its nodes name.
{
    const recipe = {
        workflow: workflow(),
        params: { model_references: [{ node_id: 1, widget_index: 0, saved_value: 'anima/anima-base.safetensors', category: 'unet', identity: { status: 'verified', sha256: 'a'.repeat(64) } }] },
    };
    const inner = { id: '12:4', type: 'LoraLoader', title: 'LoraLoader', widgets_values: ['inside/sub.safetensors', 1, 1] };
    const references = deriveRecipeModelReferences(recipe, [...recipe.workflow.nodes, inner]);
    const by = value => references.find(reference => reference.saved_value === value);
    assert.deepEqual(references.map(reference => reference.saved_value), [
        'anima/anima-base.safetensors', 'animaTileRepair_v20.safetensors', 'lllite/lineart.safetensors', 'extras/odd-file.safetensors', 'inside/sub.safetensors',
    ], 'the saved one first, then each other model file once');
    assert.equal(by('animaTileRepair_v20.safetensors').category, 'model_patch', 'a model patch loader by its type');
    assert.deepEqual(referenceFolderTypes(by('animaTileRepair_v20.safetensors')), ['model_patches'], 'looked up in model_patches, not controlnet');
    assert.deepEqual(by('animaTileRepair_v20.safetensors').identity, { status: 'verified', sha256: 'c'.repeat(64), provenance: 'workflow snapshot', size: 314572800 },
        'with the hash and size the workflow carries');
    assert.equal(by('lllite/lineart.safetensors').category, 'controlnet', 'the LLLite node reads the controlnet folder');
    assert.equal(by('inside/sub.safetensors').category, 'lora', 'a model inside a subgraph is on the list too');
    assert.equal(by('extras/odd-file.safetensors').category, '', 'an unknown loader: no folder guessed');
    assert.equal(referenceFolderTypes(by('extras/odd-file.safetensors')), null, '… so it is looked up in every folder');
    assert.deepEqual(candidateFolders(by('extras/odd-file.safetensors')), []);

    // the reading view's models are the same references: none is "lacking", so none is looked up in a guessed folder
    const flow = readFlow(recipe.workflow, names);
    const items = modelChoices(flow, []).map(choice => ({ node: choice.node, value: choice.value }));
    assert.ok(items.some(item => item.value === 'animaTileRepair_v20.safetensors'), 'the flow finds the patch file through ModelPatchLoader');
    assert.deepEqual(lackingReferences(items, references, flow), [], 'every model of the reading view is on the one list');
    for (const item of items) assert.ok(references.includes(referenceFor(references, item)), item.value);

    // the bar, the reading card and the model list read the same state from the same objects
    references.forEach((reference, at) => { reference.currentAvailability = at === 1 ? 'missing' : 'available'; });
    assert.deepEqual(missingCounts(references), { missing: 1, found: 0, files: [references[1]] }, 'the bar is not green while the patch model is missing');
    assert.equal(referenceFor(references, items.find(item => item.value === 'animaTileRepair_v20.safetensors')).currentAvailability, 'missing');
}

// 2. A missing model's candidate, as Model Check finds one: by hash, by size (with or without the same name), a contradiction.
{
    const asked = [];
    globalThis.fetch = async (url, { body }) => {
        assert.equal(url, '/anomalous/resolve_hash_batch');
        const { items } = JSON.parse(body);
        asked.push(...items);
        const results = items.map((item) => ({ key: item.key, result: item.hash === 'd'.repeat(64)
            ? { found: true, matched_by_hash: true, type: 'model_patches', filename: 'dedup\\animaTileRepair_v20 (2).safetensors' }
            : item.size === 100 ? { found: false, confirmation_required: true, matched_by_size: true, type: 'loras', filename: 'renamed.safetensors' }
            : item.size === 200 ? { found: false, confirmation_required: true, type: 'loras', filename: 'sub/same.safetensors' }
            : item.hash === 'e'.repeat(64) ? { found: false, identity_conflict: true } : { found: false } }));
        return { ok: true, json: async () => ({ results }) };
    };
    const ref = (value, identity, category, availability = 'missing') => ({ saved_value: value, category, identity, currentAvailability: availability });
    const references = [
        ref('animaTileRepair_v20.safetensors', { status: 'verified', sha256: 'd'.repeat(64), size: 5 }, 'model_patch'),
        ref('old-name.safetensors', { status: 'unverified', size: 100 }, 'lora'),
        ref('same.safetensors', { status: 'unverified', size: 200 }, 'lora'),
        ref('broken.safetensors', { status: 'verified', sha256: 'e'.repeat(64) }, 'lora'),
        ref('nothing.safetensors', { status: 'unverified' }, 'lora'),
        ref('here.safetensors', { status: 'verified', sha256: 'd'.repeat(64) }, 'lora', 'available'),
    ];
    await findCandidates(references);
    assert.equal(asked.length, 4, 'only missing ones with a recorded hash or size are asked about');
    assert.equal(asked[0].type, 'model_patches', 'in its own folder');
    assert.deepEqual(references[0].candidate, { to: 'dedup\\animaTileRepair_v20 (2).safetensors', folder: 'model_patches', via: 'hash' }, 'a renamed copy: the same file');
    assert.equal(references[1].candidate.via, 'size', 'another name, the same size: only offered');
    assert.equal(references[2].candidate.via, 'name-size');
    assert.equal(references[3].candidate, undefined);
    assert.equal(references[3].candidateConflict, true);
    assert.equal(references[4].candidate, undefined, 'nothing recorded: only the list to pick from');
    assert.deepEqual(missingCounts(references), { missing: 5, found: 3, files: references.slice(0, 5) }, 'which ones, for the title of the list');
    const twice = missingCounts([...references, { ...references.find(reference => reference.candidate) }]);
    assert.deepEqual([twice.missing, twice.found, twice.files.length], [5, 3, 5], 'one file two nodes load is one missing model');
    assert.ok(sameName('sub\\Same.safetensors', 'other/same.safetensors') && !sameName('a.safetensors', 'b.safetensors'));
}

// 3. Model Check's fixes, kept for a sync: pending while the node holds the file, one per old value, an undo drops one.
{
    const widget = (value) => ({ name: 'name', type: 'combo', value });
    const a = { id: 2, type: 'ModelPatchLoader', widgets: [widget('dedup/new.safetensors')] };
    const b = { id: 9, type: 'LoraLoader', widgets: [widget('picked.safetensors')] };
    const c = { id: 11, type: 'LoraLoader', widgets: [widget('picked.safetensors')] };
    const nodes = [a, b, c];
    host.graph = { extra: { anomalous_card: 'Tile repair.json' }, getNodeById: id => nodes.find(node => node.id === id) };
    noteFix(a, a.widgets[0], 'animaTileRepair_v20.safetensors', 'dedup/new.safetensors');
    noteFix(b, b.widgets[0], 'gone.safetensors', 'first-pick.safetensors');
    noteFix(b, b.widgets[0], 'first-pick.safetensors', 'picked.safetensors'); // picked again: the old value stays the workflow's
    noteFix(c, c.widgets[0], 'gone.safetensors', 'picked.safetensors');
    assert.deepEqual(pendingFixes(), [
        { from: 'animaTileRepair_v20.safetensors', to: 'dedup/new.safetensors', folders: ['model_patches'] },
        { from: 'gone.safetensors', to: 'picked.safetensors', folders: ['loras'] },
    ], 'one per old value, with the folders Model Check knows');
    a.widgets[0].value = 'animaTileRepair_v20.safetensors'; // Ctrl+Z
    assert.deepEqual(pendingFixes().map(fix => fix.from), ['gone.safetensors'], 'undone: no longer offered');
    assert.equal(sourceCard(), 'Tile repair.json', 'the card the canvas came from');
    host.graph.extra = { anomalous_saved: 'Tile repair.json#preset.json' };
    assert.equal(sourceCard(), 'Tile repair.json', 'the card an AI opened with one of its presets');
    assert.deepEqual(canvasSource(), { card: 'Tile repair.json', preset: 'preset.json' }, 'and that preset');
    host.graph.extra = { anomalous_card: 'Mine.json', anomalous_preset: 'night.json', anomalous_saved: 'Tile repair.json' };
    assert.deepEqual(canvasSource(), { card: 'Mine.json', preset: 'night.json' }, 'what the user opened or saved it as comes first');
    host.graph.extra = { anomalous_saved: 'picture:2026/fox.png' };
    assert.equal(sourceCard(), '', "a picture's workflow is no card's");
    forgetFixes(['gone.safetensors']);
    assert.deepEqual(pendingFixes(), []);
    const marked = markedWithCard({ nodes: [], extra: { anomalous_saves: 'k', anomalous_preset: 'p.json', anomalous_saved: 'x.json' } }, 'Tile repair.json');
    assert.equal(marked.extra.anomalous_card, 'Tile repair.json');
    assert.deepEqual(withoutSaves(marked).extra, {}, 'saving the canvas as a workflow drops the marks');
}

console.log('workflow_model_fix: ok');

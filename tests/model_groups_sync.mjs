import assert from 'node:assert/strict';
import test from 'node:test';
import { installPage } from './fake_page/dom.mjs';

installPage();

const { adaptPickerModel, filterPickerModels, modelTypes } = await import('../web/modules/ai_model_pick.js');
const { catalogItems, invalidateCatalog, keptCatalog, loadCatalog } = await import('../web/modules/ai_toolbox_data.js');
const { findModelGroup, groupModelCount, modelGroupKey, modelGroupOrder, sameGroup, typeLabel } = await import('../web/modules/model_type_labels.js');
const { facetOf, facets } = await import('../web/modules/ui_ai_toolbox_sources.js');
const { modelListUrl, renderTypeBar } = await import('../web/modules/ui_model_types.js');
const { renderFolderColumn } = await import('../web/modules/ui_folder_list.js');

test('model_type_labels unifies naming, multi-root matching, and counting', () => {
    assert.equal(typeLabel({ type: 'diffusion_models' }), 'Diffusion');
    assert.equal(typeLabel({ type: 'unet' }), 'UNet');
    assert.equal(typeLabel({ type: 'text_encoders' }), 'Text Encoder');
    assert.equal(typeLabel({ type: 'clip' }), 'CLIP');
    assert.equal(typeLabel({ group_id: 'diffusion_models', type: 'diffusion_models', label: 'diffusion_models' }), 'Diffusion');

    const mergedGroup = {
        group_id: 'text_encoders',
        type: 'text_encoders',
        path_idx: 0,
        label: 'text_encoders',
        model_count: 5,
        roots: [
            { type: 'text_encoders', path_idx: 0, label: 'text_encoders', model_count: 2, folders: { '/': { name: '[Root]', model_count: 2 } } },
            { type: 'text_encoders', path_idx: 1, label: 'clip', model_count: 3, folders: { '/': { name: '[Root]', model_count: 3 } } },
        ],
    };
    assert.equal(groupModelCount(mergedGroup), 5);
    assert.equal(sameGroup(mergedGroup, { group_id: 'text_encoders', type: 'text_encoders', path_idx: 0 }), true);
    assert.equal(sameGroup(mergedGroup, { type: 'text_encoders', path_idx: 1 }), true);
    assert.equal(findModelGroup([mergedGroup], 'text_encoders', 1), mergedGroup);

    // Multi-root Models page chip & folder sidebar render merged group and drill down to individual roots.
    const owner = {
        foldersData: [mergedGroup],
        modelScope: { group_id: 'text_encoders', type: 'text_encoders', path_idx: 0 },
        collapsedFolders: new Set(),
        grid: { style: {} },
        hideAllPanels() {},
        renderSidebar() {},
        loadModels() {},
        isScanning: () => true,
    };
    assert.equal(modelListUrl(owner), '/anomalous/type_models?group=text_encoders');
    const bar = renderTypeBar(owner, 5);
    const actions = bar.querySelector('.anomalous-model-actions');
    assert.ok(actions.querySelector('.anomalous-model-import'), 'Import ends the type bar');
    assert.ok(actions.querySelector('.anomalous-model-scan').classList.contains('is-scanning'), 'Scan sits beside Import and shows a running scan');
    const chips = () => [...renderTypeBar(owner, 5).querySelectorAll('.anomalous-model-type-chip')]
        .filter(chip => !chip.closest('.anomalous-model-actions')).map(chip => chip.textContent);
    assert.deepEqual(chips(), ['Text Encoder5'], 'one seldom browsed type is a chip like the rest');
    // Two or more of them wait under one button, which wears the name of the one listed.
    const lora = { group_id: 'loras', type: 'loras', path_idx: 0, model_count: 7 };
    owner.foldersData = [lora, mergedGroup, { group_id: 'vae', type: 'vae', path_idx: 0, model_count: 2 }];
    assert.deepEqual(chips(), ['LoRA7', 'Text Encoder5']);
    owner.modelScope = { group_id: 'loras', type: 'loras', path_idx: 0 };
    assert.deepEqual(chips(), ['LoRA5', '其他7']);
    owner.foldersData = [mergedGroup];
    owner.modelScope = { group_id: 'text_encoders', type: 'text_encoders', path_idx: 0 };

    const col = renderFolderColumn(owner);
    const rootRows = col.querySelectorAll('.anomalous-folder-item.is-root-group');
    assert.equal(rootRows.length, 2);
    assert.equal(rootRows[0].querySelector('.anomalous-folder-name').textContent, 'text_encoders');
    assert.equal(rootRows[1].querySelector('.anomalous-folder-name').textContent, 'clip');

    // Clicking the second root scopes to that root alone and shows a crumb.
    rootRows[1].onclick();
    assert.equal(owner.modelScope.rootOnly, true);
    assert.equal(owner.modelScope.path_idx, 1);
    assert.equal(modelListUrl(owner), '/anomalous/type_models?type=text_encoders&path_idx=1');
    const scopedBar = renderTypeBar(owner, 3);
    assert.equal(scopedBar.querySelector('.anomalous-model-type-crumb').textContent, 'clip✕');
});

test('the folder column keeps folders with nothing in them behind one line', () => {
    const owner = {
        foldersData: [{ group_id: 'loras', type: 'loras', path_idx: 0, model_count: 3, folders: {
            '/': { name: '[Root]', model_count: 1 }, '/Anima': { name: 'Anima', model_count: 0 }, '/Anima/old': { name: 'old', model_count: 2 },
            '/icon': { name: 'icon', model_count: 0 }, '/icon/3d': { name: '3d', model_count: 0 } } }],
        modelScope: { group_id: 'loras', type: 'loras', path_idx: 0 },
        collapsedFolders: new Set(),
        renderSidebar() {},
    };
    const names = () => [...renderFolderColumn(owner).querySelectorAll('.anomalous-folder-name')].map(node => node.textContent);
    const used = names();
    assert.deepEqual(used.slice(1, 3), ['Anima', 'old'], 'a folder whose subfolder has models stays');
    assert.equal(used.includes('icon'), false);
    const line = renderFolderColumn(owner).querySelector('.anomalous-folder-empties');
    assert.match(line.textContent, /2/);
    line.onclick();
    assert.equal(names().includes('icon') && names().includes('3d'), true, 'one press shows them');
    // The folder listed now stays in sight though it is empty.
    owner.showsEmptyFolders = false;
    owner.modelScope = { group_id: 'loras', type: 'loras', path_idx: 0, subfolder: '/icon' };
    assert.deepEqual(names().filter(name => ['icon', '3d'].includes(name)), ['icon']);
});

test('AI Workbench model facets follow unified control-hub order and physical/abstract grouping', () => {
    const physicalItems = catalogItems({
        models: [
            { id: 'checkpoints:0:a.safetensors', name: 'A', file: 'a.safetensors', type: 'checkpoints', group: 'checkpoints', group_order: 2 },
            { id: 'checkpoints:0:b.safetensors', name: 'B', file: 'b.safetensors', type: 'checkpoints', group: 'checkpoints', group_order: 2 },
            { id: 'checkpoints:0:c.safetensors', name: 'C', file: 'c.safetensors', type: 'checkpoints', group: 'checkpoints', group_order: 2 },
            { id: 'diffusion_models:0:u.safetensors', name: 'U', file: 'u.safetensors', type: 'diffusion_models', group: 'unet', group_order: 0 },
            { id: 'text_encoders:1:cl.safetensors', name: 'CL', file: 'cl.safetensors', type: 'text_encoders', group: 'clip', group_order: 1 },
        ],
    });
    const list = facets(physicalItems, 'models');
    assert.deepEqual(list.map(f => [f.key, f.label, f.count]), [
        ['unet', 'UNet', 1],
        ['clip', 'CLIP', 1],
        ['checkpoints', 'Checkpoint', 3],
    ]);
    assert.equal(facetOf(physicalItems[3]).label, 'UNet');
    assert.equal(physicalItems[3].haystack.includes('unet'), true);

    const abstractItems = catalogItems({
        models: [
            { id: 'text_encoders:0:t1.safetensors', name: 'T1', file: 't1.safetensors', type: 'text_encoders', group: 'text_encoders', group_order: 0 },
            { id: 'text_encoders:1:c1.safetensors', name: 'C1', file: 'c1.safetensors', type: 'text_encoders', group: 'text_encoders', group_order: 0 },
            { id: 'diffusion_models:0:u1.safetensors', name: 'U1', file: 'u1.safetensors', type: 'diffusion_models', group: 'diffusion_models', group_order: 1 },
        ],
    });
    assert.deepEqual(facets(abstractItems, 'models').map(f => [f.key, f.label, f.count]), [
        ['text_encoders', 'Text Encoder', 2],
        ['diffusion_models', 'Diffusion', 1],
    ]);
});

test('reusable model picker respects central group and group_order', () => {
    const models = [
        adaptPickerModel({ model_id: 'checkpoints:0:c.safetensors', name: 'C', type: 'checkpoints', group: 'checkpoints', group_order: 2 }),
        adaptPickerModel({ model_id: 'diffusion_models:0:u.safetensors', name: 'U', type: 'diffusion_models', group: 'unet', group_order: 0 }),
        adaptPickerModel({ model_id: 'diffusion_models:0:u2.safetensors', name: 'U2', type: 'diffusion_models', group: 'unet', group_order: 0 }),
    ];
    assert.deepEqual(modelTypes(models), [['unet', 2], ['checkpoints', 1]]);
    assert.deepEqual(filterPickerModels(models, { type: 'unet' }).map(m => m.model_id), [
        'diffusion_models:0:u.safetensors',
        'diffusion_models:0:u2.safetensors',
    ]);
    assert.equal(modelGroupKey(models[1]), 'unet');
    assert.equal(modelGroupOrder(models[1]), 0);
});

test('invalidateCatalog drops cached catalog immediately after folder config changes', async () => {
    let calls = 0;
    const fetcher = async () => {
        calls += 1;
        return {
            ok: true,
            status: 200,
            json: async () => ({ models: [{ id: `loras:0:m${calls}.safetensors`, name: `M${calls}`, file: `m${calls}.safetensors`, type: 'loras', group: 'loras', group_order: 0 }] }),
        };
    };
    invalidateCatalog();
    const first = await loadCatalog({ fetcher });
    assert.equal(first[0].name, 'M1');
    assert.ok(keptCatalog());
    invalidateCatalog();
    assert.equal(keptCatalog(), null);
    const second = await loadCatalog({ fetcher });
    assert.equal(second[0].name, 'M2');
    assert.equal(calls, 2);
});

test('extra paths retain the group, show distinct disks and clear a stale root filter', async () => {
    const { settleModelScope } = await import('../web/modules/ui_model_types.js');
    const { matchesModelQuery } = await import('../web/modules/ui_model_search.js');
    const { modelItem } = await import('../web/modules/quick_search_data.js');
    const roots = ['D:', 'E:', 'E:'].map((drive, path_idx) => ({
        type: 'loras', path_idx, drive, parent: 'models', label: 'loras',
        folders: { '/': { model_count: 1 } },
    }));
    const owner = { foldersData: [{ group_id: 'loras', type: 'loras', path_idx: 0, roots }], collapsedFolders: new Set() };
    localStorage.setItem('anomalous_model_scope', JSON.stringify({ type: 'loras', path_idx: 2 }));
    settleModelScope(owner);
    assert.equal(modelListUrl(owner), '/anomalous/type_models?group=loras');
    const names = renderFolderColumn(owner).querySelectorAll('.is-root-group');
    const labels = Array.from(names, item => item.querySelector(".anomalous-folder-name").textContent);
    assert.equal(new Set(labels).size, 3);
    assert.ok(labels[0].startsWith('D:'));
    owner.modelScope = { ...owner.modelScope, rootOnly: true, path_idx: 9 };
    settleModelScope(owner);
    assert.equal(modelListUrl(owner), '/anomalous/type_models?group=loras');
    const model = { type: 'loras', path_idx: 1, subfolder: 'Art', filename: 'Bird.safetensors' };
    assert.equal(matchesModelQuery(model, 'bird art'), true);
    assert.notEqual(modelItem(model).key, modelItem({ ...model, path_idx: 0 }).key);
});

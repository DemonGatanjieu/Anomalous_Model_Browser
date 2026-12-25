// node tests/home_shelf.mjs — Home's shelf 「我攒下的」 (ui_home_shelf.js) with the real modules and texts: how many of each
// kind and the latest few, a name where there is no picture, how the first comes in where there is none, and where a
// press goes; what an earlier visit saw is there at once, and a failed read leaves the way in.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const none = { count: 0, items: [] };
let shelf = {
    controls: { count: 9, items: [{ id: 'draft:park', title: { zh: '公园', en: 'Park' }, aspect: 'portrait' }] },
    words: { count: 2, items: [{ name: '雨天' }, { name: '逆光' }] },
    models: { count: 1200, items: [{ type: 'checkpoints', path_idx: 0, subfolder: '/', filename: 'a.safetensors', preview_url: '/anomalous/image?filename=a.png' }] },
    combos: none,
    workflows: { count: 1, items: [{ filename: 'recipe_1.json', data: { name: '画猫的', presentation: null, thumbnail: null, source_image: null } }] },
    pictures: null, // that store could not be read
};
const server = recordingFetch(() => { if (!shelf) throw new Error('offline'); return shelf; });
installPage({ fetch: server.fetch });
globalThis.Node = globalThis.Element = document.createElement('div').constructor;
const { translate: t } = await import('../web/modules/locales.js');
const { homeShelf } = await import('../web/modules/ui_home_shelf.js');

const went = [];
const owner = { goTo: page => went.push([page, owner.controlWish?.id]) };
const visit = async () => { document.body.replaceChildren(); const node = homeShelf(owner); document.body.append(node); const first = node.textContent; await settle(); await settle(); return { node, first }; };
const tile = (node, kind) => node.querySelectorAll('.anomalous-shelf-tile').find(item => item.dataset.kind === kind);
const says = (node, kind, name) => tile(node, kind).querySelector(`.anomalous-shelf-${name}`)?.textContent;

let { node } = await visit();
assert.ok(buttonNamed(node, t('homeImportModels')), 'models can still be brought in from Home');
assert.equal(says(node, 'controls', 'count'), '9');
assert.match(tile(node, 'controls').querySelector('img').src, /draft%3Apark/);
assert.equal(says(node, 'words', 'names'), '雨天 · 逆光');
assert.equal(says(node, 'models', 'count'), (1200).toLocaleString());
assert.equal(says(node, 'combos', 'none'), t('shelfNone_combos'), 'none yet: how the first comes in');
assert.equal(says(node, 'workflows', 'cover'), '画猫的', 'no picture: its name');
assert.equal(says(node, 'pictures', 'none'), undefined, 'not read is not the same as none');

for (const kind of ['controls', 'words', 'models', 'combos', 'workflows', 'pictures']) fire(tile(node, kind).querySelector('.anomalous-shelf-open'), 'click');
assert.deepEqual(went.map(([page]) => page), ['poses', 'prompts', 'models', 'combos', 'recipes', 'gallery']);
assert.equal(went[0][1], 'draft:park', 'the library opens on the newest');

// Home drawn twice in a row: the second, on screen, is brought up to date though the first already read the news.
shelf = { ...shelf, combos: { count: 3, items: [] }, models: { count: 1200, items: [] } };
homeShelf(owner);
({ node } = await visit());
assert.equal(says(node, 'combos', 'count'), '3');
assert.equal(says(node, 'models', 'none'), t('shelfNoCovers'), 'models never scanned: where covers come from');

shelf = null;
let first;
({ node, first } = await visit());
assert.match(first, /1,?200/, 'what the last visit saw, at once');
assert.equal(says(node, 'controls', 'count'), '9', 'and it stays when the read fails');
console.log('home_shelf ok');

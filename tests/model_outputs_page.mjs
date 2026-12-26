// A model's outputs (ui_model_history.js) and choosing its cover in the gallery (ui_gallery.js): pages with the way back
// at the top left. The rail and header stay usable, what is under them is not, and closing leaves everything as it was.
import assert from 'node:assert/strict';
import { fire, installPage, recordingFetch, settle } from './fake_page/dom.mjs';

const images = [{ filename: 'a.png', subfolder: '', url: '/view?filename=a.png' }];
const server = recordingFetch(call => (call.url.startsWith('/anomalous/model_images') ? { images, total: 1, start: 0, bounds: [], skipped: 0 } : {}));
installPage({ fetch: server.fetch });
const { translate: t } = await import('../web/modules/locales.js');
const { showGeneratedGallery } = await import('../web/modules/ui_model_history.js');
const { showGallerySelectMode } = await import('../web/modules/ui_gallery.js');

const part = (id, parent) => { const node = document.createElement('div'); node.id = id; parent.append(node); return node; };
const modal = part('anomalous-modal', document.body), container = part('anomalous-container', modal);
const rail = part('anomalous-rail', container), folders = part('anomalous-sidebar-wrapper', container), content = part('anomalous-content', container);
const header = part('anomalous-header', content), details = part('anomalous-detail-panel', content);
const opener = document.createElement('button');
details.append(opener);
const owner = { modal, showGeneratedGallery };
const model = { filename: 'vid_glow.safetensors', metadata: { custom_name: '流光', version_name: 'v2' } };
const inert = () => [rail, header, folders, details].map(node => Boolean(node.inert));
const open = async () => { opener.focus(); void owner.showGeneratedGallery(model); await settle(); return container.querySelector('.amb-history-panel'); };

let page = await open();
const buttons = page.querySelectorAll('button');
assert.equal(buttons[0].textContent, t('detailBack'), 'the first thing on the page is the way back');
assert.equal(document.activeElement, buttons[0]);
assert.equal(buttons.some(button => button.textContent === '×'), false, 'no second way out that looks like closing AMB');
assert.match(page.querySelector('h2').textContent, /流光/, 'the model by its AMB name');
assert.equal(page.querySelector('h2').title, model.filename);
assert.deepEqual(inert(), [false, false, true, true], 'the rail and header stay usable');
assert.equal(container.classList.contains('anomalous-outputs-open'), true);
fire(buttons[0], 'click');
assert.equal(container.querySelector('.amb-history-panel'), null);
assert.deepEqual(inert(), [false, false, false, false]);
assert.equal(container.classList.contains('anomalous-outputs-open'), false);
assert.equal(document.activeElement, opener, 'back where it was opened');

// Left through the rail or the search box: the focus stays there.
page = await open();
const search = document.createElement('input');
header.append(search);
search.focus();
owner.closeModelHistory();
assert.equal(document.activeElement, search);

// ---- choosing a cover: back leads to the editor ----
const pane = (display) => { const node = document.createElement('div'); node.style.display = display; content.append(node); return node; };
const editing = [];
Object.assign(owner, { currentType: 'loras', currentPathIdx: 0, currentSubfolder: '', galleryLoaded: true, currentDetailModel: model, foldersData: [],
    grid: pane('none'), detailPanel: pane('flex'), galleryPanel: pane('none'), showEditModal: chosen => editing.push(chosen.filename) });
showGallerySelectMode.call(owner, model);
showGallerySelectMode.call(owner, model); // asked again: still one bar
const bars = owner.galleryPanel.querySelectorAll('.anomalous-cover-choosing');
assert.equal(bars.length, 1);
assert.equal(bars[0].querySelector('.anomalous-detail-back').textContent, t('galleryCoverBack'));
assert.match(bars[0].textContent, /流光/);
assert.deepEqual([owner.detailPanel.style.display, owner.galleryPanel.style.display], ['none', 'flex']);
fire(bars[0].querySelector('.anomalous-detail-back'), 'click');
assert.deepEqual([owner.detailPanel.style.display, owner.galleryPanel.style.display], ['flex', 'none']);
assert.deepEqual([editing, owner.gallerySelectModel, owner.galleryPanel.classList.contains('is-cover-selecting')], [[model.filename], null, false]);
assert.equal(owner.galleryPanel.querySelector('.anomalous-cover-choosing'), null);
console.log('A model\'s outputs and choosing its cover lead back at the top left: passed');

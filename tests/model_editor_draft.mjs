// The model editor (ui_model_editor.js) keeps changes not saved from one stray click or Esc: with nothing
// changed both close at once; with a changed name, link, notes, rename tick or cover waiting, they ask first
// in AMB's own dialog (a browser that blocks dialogs made the native one fail), Keep editing and Esc keep
// the draft and the focus, and closing in any way sends nothing. The real editor, dialog and texts are
// loaded; only the page and fetch are stand-ins.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, recordingFetch, settle, topDialog } from './fake_page/dom.mjs';

let release = null; // set while a save is held open
const net = recordingFetch(async ({ url }) => {
    if (url.startsWith('/anomalous/model_covers')) return {};
    if (url.startsWith('/anomalous/gallery_images')) return { images: [] };
    if (url === '/anomalous/update_metadata') {
        if (release) await new Promise(resolve => { release = resolve; });
        return { status: 'success' };
    }
    return {};
});
const document = installPage({ fetch: net.fetch });
const { showEditModal } = await import('../web/modules/ui_model_editor.js');
const { translate: t } = await import('../web/modules/locales.js');

const model = { filename: 'demo_model.safetensors', type: 'checkpoints', path_idx: 0, subfolder: '',
    metadata: { custom_name: '', custom_notes: 'old notes', source_url: '', ai_note: '', info_source: 'civitai' } };

function open() {
    const owner = { gallery: [], loadModels: async () => {}, showGallerySelectMode: (m) => owner.toGallery.push(m), toGallery: [] };
    showEditModal.call(owner, structuredClone(model));
    const overlay = document.querySelector('.anomalous-medit-overlay');
    assert.ok(overlay?.isConnected, 'the editor opens');
    return {
        owner, overlay,
        name: overlay.querySelector('input.anomalous-medit-input'),
        notes: overlay.querySelector('textarea'),
        rename: overlay.querySelector('.anomalous-medit-check input'),
        gallery: overlay.querySelectorAll('.anomalous-medit-choice').find(node => node.title === t('modelEditCoverGallery')),
        upload: overlay.querySelectorAll('input').find(node => node.type === 'file'),
    };
}
const writes = () => net.calls.filter(call => call.method !== 'GET').length;
const esc = target => fire(target, 'keydown', { key: 'Escape' });

// Nothing changed: Esc and a click beside the editor close it at once, with no question.
{
    const editor = open();
    esc(editor.name);
    await settle();
    assert.equal(editor.overlay.isConnected, false, 'Esc closes an unchanged editor');
    assert.equal(topDialog(), null, 'no question for an unchanged editor');
    const again = open();
    fire(again.overlay, 'mousedown');
    await settle();
    assert.equal(again.overlay.isConnected, false, 'a click beside an unchanged editor closes it');
    assert.equal(topDialog(), null);
}

// A changed name: the click beside asks; Keep editing keeps the draft and puts the focus back.
{
    const editor = open();
    editor.name.value = 'My own name';
    editor.name.focus();
    fire(editor.overlay, 'mousedown');
    await settle();
    const ask = topDialog();
    assert.ok(ask, 'a click beside a changed editor asks first');
    assert.ok(ask.textContent.includes(t('modelEditDiscardTitle')));
    fire(editor.overlay, 'mousedown'); // a second stray click while asked
    await settle();
    assert.equal(document.querySelectorAll('.anomalous-dialog-overlay').length, 1, 'one question at a time');
    buttonNamed(ask, t('modelEditKeepEditing')).click();
    await settle();
    assert.equal(topDialog(), null);
    assert.ok(editor.overlay.isConnected, 'Keep editing keeps the editor');
    assert.equal(editor.name.value, 'My own name', 'and the draft');
    assert.equal(document.activeElement, editor.name, 'and gives the focus back');

    // Esc in a text field asks too; Esc in the question answers it as Keep editing and goes no further.
    editor.notes.value = 'new notes';
    editor.notes.focus();
    esc(editor.notes);
    await settle();
    const second = topDialog();
    assert.ok(second, 'Esc in a field of a changed editor asks first');
    esc(document.activeElement);
    await settle();
    assert.equal(topDialog(), null, 'Esc closes the question');
    assert.ok(editor.overlay.isConnected, 'and not the editor under it');
    assert.equal(editor.notes.value, 'new notes');
    assert.equal(document.activeElement, editor.notes);

    // Close without saving: the editor goes and nothing is written.
    esc(editor.notes);
    await settle();
    buttonNamed(topDialog(), t('modelEditDiscard')).click();
    await settle();
    assert.equal(editor.overlay.isConnected, false, 'Close without saving closes');
    assert.equal(writes(), 0, 'closing writes nothing to the model or its files');
}

// A rename tick alone and a cover waiting to go in count as changes too.
{
    const ticked = open();
    ticked.rename.checked = true;
    esc(ticked.name);
    await settle();
    assert.ok(topDialog(), 'a rename tick is a change');
    buttonNamed(topDialog(), t('modelEditDiscard')).click();
    await settle();

    const covered = open();
    covered.upload.files = [{ name: 'cover.png', type: 'image/png' }];
    covered.upload.onchange();
    fire(covered.overlay, 'mousedown');
    await settle();
    assert.ok(topDialog(), 'a cover waiting to go in is a change');
    buttonNamed(topDialog(), t('modelEditDiscard')).click();
    await settle();
    assert.equal(covered.overlay.isConnected, false);
    assert.equal(writes(), 0, 'the cover waiting is not uploaded on close');
}

// Leaving for the gallery: at once when unchanged, asked (in AMB's dialog) when changed.
{
    const clean = open();
    clean.gallery.click();
    await settle();
    assert.equal(clean.owner.toGallery.length, 1, 'an unchanged editor leaves for the gallery at once');
    assert.equal(clean.overlay.isConnected, false);

    const changed = open();
    changed.name.value = 'Draft';
    changed.gallery.click();
    await settle();
    buttonNamed(topDialog(), t('modelEditKeepEditing')).click();
    await settle();
    assert.equal(changed.owner.toGallery.length, 0, 'Keep editing stays');
    assert.ok(changed.overlay.isConnected);
    changed.gallery.click();
    await settle();
    buttonNamed(topDialog(), t('modelEditToGallery')).click();
    await settle();
    assert.equal(changed.owner.toGallery.length, 1, 'the answer leaves for the gallery');
    assert.equal(changed.overlay.isConnected, false);
    assert.equal(writes(), 0);
}

// While Save is on its way, Esc and the click beside do nothing; the save itself is sent once.
{
    const editor = open();
    editor.name.value = 'Saved name';
    release = true;
    buttonNamed(editor.overlay, t('modelEditSave')).click();
    await settle();
    esc(editor.name);
    fire(editor.overlay, 'mousedown');
    await settle();
    assert.equal(topDialog(), null, 'no question while saving');
    assert.ok(editor.overlay.isConnected, 'and no close');
    release();
    release = null;
    await settle();
    assert.equal(editor.overlay.isConnected, false, 'Save closes when it is done');
    const saves = net.calls.filter(call => call.url === '/anomalous/update_metadata');
    assert.equal(saves.length, 1, 'one save request');
    assert.equal(JSON.parse(saves[0].body).custom_name, 'Saved name');
}

console.log('model editor draft: ok');

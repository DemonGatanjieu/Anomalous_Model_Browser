// The model editor (ui_model_editor.js) keeps changes not saved from one stray click or Esc: with nothing
// changed both close at once; with a changed name, link, notes, rename tick or cover waiting, they ask first
// in AMB's own dialog (a browser that blocks dialogs made the native one fail), Keep editing and Esc keep
// the draft and the focus, and closing in any way sends nothing. The real editor, dialog and texts are
// loaded; only the page and fetch are stand-ins.
import assert from 'node:assert/strict';
import { buttonNamed, fire, installPage, nativeCalls, recordingFetch, settle, topDialog } from './fake_page/dom.mjs';

let release = null; // set while a save is held open
const net = recordingFetch(async ({ url, body }) => {
    if (url.startsWith('/anomalous/model_covers')) return {};
    if (url.startsWith('/anomalous/gallery_images')) return { images: [] };
    if (url === '/anomalous/update_metadata') {
        if (release) await new Promise(resolve => { release = resolve; });
        // Reset: no cover of Civitai's to bring back, so the current one stays and the editor says so.
        if (JSON.parse(body).reset_cover) return { status: 'success', cover_reset: false, cover_reset_source: 'preserved_current' };
        return { status: 'success' };
    }
    return {};
});
const document = installPage({ fetch: net.fetch });
const { showEditModal } = await import('../web/modules/ui_model_editor.js');
const { translate: t } = await import('../web/modules/locales.js');

const model = { filename: 'demo_model.safetensors', type: 'checkpoints', path_idx: 0, subfolder: '',
    metadata: { custom_name: '', custom_notes: 'old notes', source_url: '', ai_note: '', info_source: 'civitai' } };

function open(override = {}) {
    const owner = { gallery: [], loadModels: async () => {}, showGallerySelectMode: (m) => owner.toGallery.push(m), toGallery: [] };
    const sample = structuredClone(model);
    if (override.type) sample.type = override.type;
    if (override.metadata) Object.assign(sample.metadata, override.metadata);
    showEditModal.call(owner, sample);
    const overlay = document.querySelector('.anomalous-medit-overlay');
    assert.ok(overlay?.isConnected, 'the editor opens');
    return {
        owner, overlay,
        name: overlay.querySelector('input.anomalous-medit-input'),
        notes: overlay.querySelector('textarea.anomalous-medit-notes'),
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

// Reset asks in AMB's own dialog: Cancel and Esc keep the editor, its draft and the focus and send nothing (Esc
// goes no further than the question); a double click asks once; the answer sends one reset, and the note that
// the current cover stayed comes in AMB's own dialog too.
{
    const editor = open();
    const resets = () => net.writes('/anomalous/update_metadata').filter(call => JSON.parse(call.body).reset_cover).length;
    const reset = buttonNamed(editor.overlay, t('modelEditReset'));
    editor.notes.value = 'draft notes';
    editor.notes.focus();
    reset.click();
    await settle();
    assert.ok(topDialog()?.textContent.includes(t('modelEditResetTitle')), 'Reset asks first');
    buttonNamed(topDialog(), t('dialogCancel')).click();
    await settle();
    assert.equal(topDialog(), null);
    assert.ok(editor.overlay.isConnected, 'Cancel keeps the editor');
    assert.equal(editor.notes.value, 'draft notes', 'and the draft');
    assert.equal(document.activeElement, editor.notes, 'and the focus');
    reset.click();
    await settle();
    esc(document.activeElement);
    await settle();
    assert.equal(topDialog(), null, 'Esc closes the question');
    assert.ok(editor.overlay.isConnected, 'and only the question');
    assert.equal(resets(), 0, 'Cancel and Esc send nothing');
    reset.click();
    reset.click(); // a double click
    await settle();
    assert.equal(document.querySelectorAll('.anomalous-dialog-overlay').length, 1, 'a double click asks once');
    buttonNamed(topDialog(), t('modelEditReset')).click();
    await settle();
    assert.equal(resets(), 1, 'the answer sends one reset');
    assert.equal(editor.overlay.isConnected, false, 'and closes the editor');
    assert.ok(topDialog()?.textContent.includes(t('modelEditResetCoverKept')), "the cover note comes in AMB's own dialog");
    buttonNamed(topDialog(), t('dialogOk')).click();
    await settle();
    assert.equal(topDialog(), null);
}

// Tabbed layout, recognized site links (without polluting user links), IME-safe Enter, auto-tab validation and multi-pack tab.
{
    const civitaiUrl = 'https://civitai.com/models/42?modelVersionId=99';
    const editor = open({ metadata: { civitai_url: civitaiUrl, source_url: '' } });
    assert.ok(editor.overlay.getAttribute('aria-labelledby'), 'dialog has aria-labelledby');
    assert.ok(editor.overlay.getAttribute('aria-describedby'), 'dialog has aria-describedby');
    const tabs = editor.overlay.querySelectorAll('[role="tab"]');
    const panels = editor.overlay.querySelectorAll('[role="tabpanel"]');
    assert.equal(tabs.length, 3, 'checkpoint shows three tabs (Basic, Sources, Word packs)');
    assert.equal(tabs[0].getAttribute('aria-selected'), 'true', 'Basic tab selected initially');
    assert.equal(panels[0].hidden, false);
    assert.equal(panels[1].hidden, true);
    assert.equal(panels[2].hidden, true);

    // ArrowRight moves selection to Sources tab.
    fire(editor.overlay.querySelector('[role="tablist"]'), 'keydown', { key: 'ArrowRight' });
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true', 'ArrowRight activates Sources tab');
    assert.equal(panels[1].hidden, false);
    const recognized = panels[1].querySelector('.anomalous-medit-recognized');
    assert.ok(recognized, 'recognized Civitai link box renders on Sources tab');
    assert.ok(recognized.textContent.includes(civitaiUrl), 'shows recognized Civitai URL');
    assert.ok(recognized.textContent.includes('Civitai'), 'shows Civitai platform tag');
    const linkInput = panels[1].querySelector('.anomalous-medit-link input.anomalous-medit-input');
    assert.equal(linkInput.value, '', 'recognized link is not copied into editable user source_urls');

    // Invalid link on Sources tab, then switch back to Basic tab: Save jumps back to Sources and sets aria-invalid.
    linkInput.value = 'not a url';
    fire(linkInput, 'input');
    assert.ok(tabs[1].querySelector('.anomalous-medit-tab-dot.is-dirty'), 'edited Sources tab shows dirty dot');
    tabs[0].click();
    assert.equal(tabs[0].getAttribute('aria-selected'), 'true');

    // Composing Enter must not submit the editor.
    const savesBefore = net.writes('/anomalous/update_metadata').length;
    editor.name.value = 'IME Draft';
    fire(editor.name, 'keydown', { key: 'Enter', isComposing: true });
    await settle();
    assert.equal(net.writes('/anomalous/update_metadata').length, savesBefore, 'IME composing Enter does not submit');
    assert.ok(editor.overlay.isConnected);

    buttonNamed(editor.overlay, t('modelEditSave')).click();
    await settle();
    assert.equal(tabs[1].getAttribute('aria-selected'), 'true', 'validation auto-switches to Sources tab');
    assert.equal(linkInput.getAttribute('aria-invalid'), 'true', 'invalid link marks aria-invalid');
    linkInput.value = '';
    fire(linkInput, 'input');
    assert.equal(linkInput.getAttribute('aria-invalid'), null, 'editing clears aria-invalid');

    // Saving only custom_name keeps source_urls absent so the user layer stays untouched.
    buttonNamed(editor.overlay, t('modelEditSave')).click();
    await settle();
    const lastBody = JSON.parse(net.writes('/anomalous/update_metadata').at(-1).body);
    assert.equal(lastBody.custom_name, 'IME Draft');
    assert.equal('source_urls' in lastBody, false, 'recognized link does not pollute saved source_urls');

    // Standalone Word packs tab on LoRA: create a 2nd pack, toggle official trigger chip, promote to default, save prompt_packs.
    const loraEd = open({
        type: 'loras',
        metadata: { trainedWords: ['glow'], prompt_packs: [{ name: '日常', words: 'daylight', weight: 0.8 }] },
    });
    const loraTabs = loraEd.overlay.querySelectorAll('[role="tab"]');
    const loraPanels = loraEd.overlay.querySelectorAll('[role="tabpanel"]');
    assert.equal(loraTabs[2].querySelector('.anomalous-medit-tab-count')?.textContent, '1', 'pack count badge shows 1');
    loraTabs[2].click();
    assert.equal(loraPanels[2].hidden, false);
    buttonNamed(loraPanels[2], t('loraPackNew')).click();
    const cards = loraPanels[2].querySelectorAll('.anomalous-medit-pack-card');
    assert.equal(cards.length, 2, 'added second pack card');
    assert.equal(loraTabs[2].querySelector('.anomalous-medit-tab-count')?.textContent, '2', 'count badge updates to 2');
    const secondCard = cards[1];
    const secondName = secondCard.querySelector('.anomalous-medit-pack-name');
    secondName.value = '夜景';
    fire(secondName, 'input');
    const secondWeight = secondCard.querySelector('.anomalous-medit-pack-weight');
    secondWeight.value = '0.7';
    fire(secondWeight, 'input');
    buttonNamed(secondCard, 'glow').click();
    assert.ok(secondCard.querySelector('.anomalous-medit-lora-words').value.includes('glow'), 'official trigger chip toggles into pack');
    buttonNamed(secondCard, t('loraPackMakeDefault')).click();
    assert.ok(loraTabs[2].querySelector('.anomalous-medit-tab-dot.is-dirty'), 'Word packs tab shows dirty dot');
    buttonNamed(loraEd.overlay, t('modelEditSave')).click();
    await settle();
    const savedPacks = JSON.parse(net.writes('/anomalous/update_metadata').at(-1).body).prompt_packs;
    assert.deepEqual(savedPacks, [
        { name: '夜景', words: 'glow', weight: 0.7 },
        { name: '日常', words: 'daylight', weight: 0.8 },
    ], 'reordered multi-pack list saved cleanly');

    // Base model hides weight inputs in Word packs tab; non-pack type (vae) shows only 2 tabs and renders ModelScope link_url.
    const ckptEd = open({ type: 'checkpoints', metadata: { prompt_packs: [{ name: '起手', words: 'masterpiece', weight: null }] } });
    assert.equal(ckptEd.overlay.querySelector('.anomalous-medit-pack-weight'), null, 'base model hides weight in Word packs tab');
    esc(ckptEd.name);
    await settle();

    const vae = open({ type: 'vae', metadata: { info_source: 'link', link_site: 'modelscope', link_url: 'https://www.modelscope.cn/models/o/n', civitai_url: '' } });
    assert.equal(vae.overlay.querySelectorAll('[role="tab"]').length, 2, 'non-pack model shows two tabs');
    assert.ok(vae.overlay.querySelector('.anomalous-medit-recognized')?.textContent.includes('ModelScope'), 'shows recognized ModelScope link');
    esc(vae.name);
    await settle();
    assert.equal(vae.overlay.isConnected, false);
}

assert.deepEqual(nativeCalls, [], 'no native alert, confirm or prompt');
console.log('model editor draft: ok');

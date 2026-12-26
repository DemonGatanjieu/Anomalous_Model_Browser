/**
 * The model editor (the details' Edit, a notes card's pencil, the "read from the file" note):
 * the cover on the left (the one shown, Civitai's own when the one shown is the user's, recent
 * pictures, a file to upload, or the whole gallery), the name, the source link and the notes on
 * the right, Reset, Cancel and Save always in view. Nothing is written before Save; then the
 * cover goes first and the fields after (renaming the file takes its cover along). Fields left as
 * they were are not sent, so they do not count as the user's own. Esc or a click outside closes
 * at once while nothing was changed; with changes not saved it asks first (Keep editing is the
 * safe answer), as leaving for the gallery does. Closing never writes anything.
 */

import { translate as t } from './locales_model_sources.js';
import { lockReveals, rateCover } from './ui_visibility.js';
import { isPhysicalRenameProtectedType } from './model_policies.js';
import { modelPlace, refreshModelDetail } from './model_location.js';
import { reasonText } from './scan_results.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { button, el } from './ui_dom.js';
import { isVideoCover, mountCover } from './ui_model_cover.js';
import { coverPages, uncoverPages } from './ui_video_rest.js';
import { openLinkFetch } from './ui_link_fetch.js';
import { loraWordsFields } from './ui_lora_words_field.js';
import { buildSourcesSection } from './ui_model_editor_sources.js';

const RECENT_PICTURES = 6;
const PICTURE = /\.(png|jpe?g|webp|gif|avif)$/i;
let fieldCount = 0;

/** A field: its label (for `input`, the control itself unless it is a row holding one), the control, the lines under it. */
function field(parent, label, control, under = [], input = control) {
    const box = el('div', 'anomalous-medit-field');
    const name = el('label', 'anomalous-medit-label', label);
    input.id = `anomalous-medit-field-${++fieldCount}`;
    name.htmlFor = input.id;
    box.append(name, control, ...under);
    parent.append(box);
    return box;
}

async function postJson(url, body) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status !== 'success') throw Object.assign(new Error(data.message || `HTTP ${res.status}`), { taken: data.code === 'name_taken' && data.file });
    return data;
}

/** A semantic fieldset group inside the editor right column (`legend` as first child). */
function section(parent, title) {
    const group = el('fieldset', 'anomalous-medit-section');
    const body = el('div', 'anomalous-medit-section-body');
    group.append(el('legend', 'anomalous-medit-legend', title), body);
    parent.append(group);
    return body;
}

/** The line under the title: where the model's information came from ('' for files scans never read). */
function originLine(model, meta) {
    if (meta.info_source === 'civitai') return t('modelEditFromCivitai');
    if (meta.info_source === 'link') return t('modelSourceLink', { site: t(meta.link_site === 'modelscope' ? 'linkSiteModelscope' : 'linkSiteOther') });
    if (meta.info_source === 'local') {
        return meta.unmatched_reason === 'damaged' ? `⚠ ${t('modelSourceDamaged')}`
            : `≈ ${t('modelSourceLocal')} · ${reasonText(meta.unmatched_reason)}`;
    }
    return /\.safetensors$/i.test(model.filename) ? t('modelSourceNotScanned') : '';
}

/**
 * The cover side: the chosen cover large, the choices under it. `pick(change)` gets what Save is
 * to do: null keeps the cover, { picture } copies an output picture, { file } uploads one,
 * { civitai: true } brings Civitai's own back. Returns { dispose } (object URLs to give back).
 */
function coverSide(parent, model, place, pick, toGallery) {
    const side = el('div', 'anomalous-medit-cover-side');
    const preview = el('div', 'anomalous-medit-cover');
    const actions = el('div', 'anomalous-medit-cover-actions');
    const hint = el('small', 'anomalous-medit-hint');
    const choices = el('div', 'anomalous-medit-choices');
    const objectUrls = [];
    side.append(preview, actions, el('span', 'anomalous-medit-label', t('modelEditCoverQuick')), choices, hint);
    parent.append(side);

    const show = (url, video = isVideoCover(url || '')) => {
        preview.replaceChildren();
        if (!url) {
            preview.append(el('span', 'anomalous-medit-cover-empty', t('modelEditNoCover')));
            return;
        }
        if (video) {
            mountCover(preview, url, { player: 'hover', video, imageUrl: url.startsWith('blob:') ? url : undefined,
                fallback: () => preview.replaceChildren(el('span', 'anomalous-medit-cover-empty', t('modelCoverUnavailable'))) });
        } else {
            const img = el('img');
            img.alt = '';
            img.src = url;
            preview.append(img);
        }
        if (url.startsWith('blob:')) preview.querySelector('img, video').dataset.ambRating = 'unknown';
    };
    const choose = (tile, url, change, note, video) => {
        choices.querySelectorAll('.is-selected').forEach(other => other.classList.remove('is-selected'));
        tile.classList.add('is-selected');
        show(url, video);
        hint.textContent = note;
        pick(change);
    };
    const tile = (title, thumb, onClick, className = '') => {
        const node = button(`anomalous-medit-choice${className ? ` ${className}` : ''}`, undefined, onClick);
        node.title = title;
        node.setAttribute('aria-label', title);
        if (thumb) {
            const img = el('img');
            img.alt = '';
            img.loading = 'lazy';
            img.src = thumb;
            if (thumb.startsWith('blob:')) img.dataset.ambRating = 'unknown';
            img.onerror = () => img.remove();
            node.append(img);
        }
        return node;
    };
    const thumbOf = url => `${url}&variant=${isVideoCover(url) ? 'poster' : 'card'}`;

    const current = model.preview_url || '';
    const now = tile(t('modelEditCoverNow'), current ? thumbOf(current) : '', () => choose(now, current, null, ''), 'is-selected');
    if (!current) now.append(el('span', 'anomalous-medit-choice-text', t('modelEditCoverNoneShort')));
    const upload = button('anomalous-medit-cover-btn anomalous-medit-choice is-action', `↑ ${t('modelEditCoverUploadShort')}`, () => input.click());
    upload.title = t('modelEditCoverUpload');
    upload.setAttribute('aria-label', t('modelEditCoverUpload'));
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/*,video/mp4,video/webm';
    input.hidden = true;
    input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        const video = file.type.startsWith('video/');
        objectUrls.push(url);
        const chosen = tile(file.name, video ? '' : url, () => choose(chosen, url, { file }, t('modelEditCoverHint'), video));
        if (video) chosen.append(el('span', 'anomalous-medit-choice-mark', '▶'));
        choices.append(chosen);
        chosen.click();
        input.value = '';
    };
    const gallery = button('anomalous-medit-cover-btn anomalous-medit-choice is-action', t('modelEditCoverGalleryShort'), toGallery);
    gallery.title = t('modelEditCoverGallery');
    gallery.setAttribute('aria-label', t('modelEditCoverGallery'));
    actions.append(upload, gallery, input);
    if (current) {
        const rate = button('anomalous-medit-cover-btn anomalous-medit-choice is-action', t('visCover'), () => rateCover(rate, current));
        actions.append(rate);
    }
    choices.append(now);
    show(current);

    // Civitai's own cover, when the one shown is the user's; then the newest pictures.
    const query = new URLSearchParams(place);
    fetch(`/anomalous/model_covers?${query}`).then(res => (res.ok ? res.json() : null)).then((covers) => {
        if (!covers?.custom || !covers.civitai || !side.isConnected) return;
        const civitai = tile(t('modelEditCoverCivitai'), thumbOf(covers.civitai), () => choose(civitai, covers.civitai, { civitai: true }, t('modelEditCoverCivitaiHint')));
        now.after(civitai);
    }).catch(() => {});
    fetch(`/anomalous/gallery_images?page=1&limit=${RECENT_PICTURES * 2}`).then(res => (res.ok ? res.json() : null)).then((data) => {
        if (!side.isConnected) return;
        const pictures = (data?.images || []).filter(image => PICTURE.test(image.filename || '')).slice(0, RECENT_PICTURES);
        for (const image of pictures) {
            const thumb = `/anomalous/output_thumbnail?${new URLSearchParams({ filename: image.filename, subfolder: image.subfolder || '' })}`;
            const source = image.subfolder ? `${image.subfolder}/${image.filename}` : image.filename;
            const chosen = tile(image.filename, thumb, () => choose(chosen, thumb, { picture: source }, t('modelEditCoverHint'), false));
            choices.append(chosen);
        }
    }).catch(() => {});
    return { dispose: () => objectUrls.forEach(url => URL.revokeObjectURL(url)) };
}

/** Puts the cover change in (before the fields, so a renamed file takes it along). */
async function applyCover(place, change) {
    if (change?.picture) {
        await postJson('/anomalous/set_custom_cover', { ...place, source_image: change.picture });
    } else if (change?.file) {
        const form = new FormData();
        for (const [key, value] of Object.entries(place)) form.append(key, value);
        form.append('image', change.file);
        const res = await fetch('/anomalous/upload_custom_cover', { method: 'POST', body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.status !== 'success') throw new Error(data.message || `HTTP ${res.status}`);
    }
}

export function showEditModal(model) {
    const owner = this;
    const meta = model.metadata || {};
    const place = modelPlace(owner, model);
    let coverChange = null;
    let busy = false;
    let asking = false;

    const overlay = el('div', 'anomalous-medit-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const dialog = el('div', 'anomalous-medit');
    overlay.append(dialog);

    const head = el('div', 'anomalous-medit-head');
    const titles = el('div', 'anomalous-medit-titles');
    const heading = el('h3', '', t('modelEditTitle'));
    heading.id = `anomalous-medit-title-${++fieldCount}`;
    const intro = el('p', 'anomalous-medit-sub', t('modelEditIntro'));
    intro.id = `anomalous-medit-intro-${++fieldCount}`;
    overlay.setAttribute('aria-labelledby', heading.id);
    overlay.setAttribute('aria-describedby', intro.id);
    const metaStrip = el('div', 'anomalous-medit-meta');
    metaStrip.append(el('span', 'anomalous-medit-file', model.filename));
    const origin = originLine(model, meta);
    if (origin) metaStrip.append(el('span', `anomalous-medit-origin is-${meta.info_source || 'none'}`, origin));
    titles.append(heading, intro, metaStrip);
    const shut = button('anomalous-medit-close', '×', () => closeOrAsk());
    shut.setAttribute('aria-label', t('modelEditClose'));
    head.append(titles, shut);

    const tabBar = el('div', 'anomalous-medit-tabs');
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', t('modelEditTitle'));

    const body = el('div', 'anomalous-medit-body');
    const basicDirty = () => nameInput.value.trim() !== (meta.custom_name || '')
        || notesInput.value.trim() !== (meta.custom_notes || '').trim()
        || aiNoteInput.value.trim() !== (meta.ai_note || '') || rename.checked;
    // `withLink` false: the link typed is not a change to lose (Fetch takes it along).
    const dirty = (withLink = true) => Boolean(coverChange) || basicDirty()
        || sources.dirty(withLink) || Boolean(loraWords?.dirty());
    const cover = coverSide(body, model, place, (change) => { coverChange = change; }, async () => {
        if (!await mayDrop(t('modelEditLeaveForGallery'), t('modelEditToGallery'))) return;
        close();
        owner.showGallerySelectMode(model);
    });
    const fields = el('div', 'anomalous-medit-fields');
    body.append(fields);

    const tabItems = [];
    let activeTab = 'basic';
    const activateTab = (id, moveFocus = false) => {
        activeTab = id;
        for (const item of tabItems) {
            const on = item.id === id;
            item.tab.setAttribute('aria-selected', String(on));
            item.tab.tabIndex = on ? 0 : -1;
            item.panel.hidden = !on;
            if (on && moveFocus) item.tab.focus?.();
        }
    };
    const addTab = (id, labelText, withCount = false) => {
        const tabId = `anomalous-medit-tab-${id}-${++fieldCount}`;
        const tab = el('button', 'anomalous-medit-tab');
        tab.type = 'button';
        tab.id = tabId;
        tab.setAttribute('role', 'tab');
        tab.append(el('span', 'anomalous-medit-tab-label', labelText));
        const countEl = withCount ? el('span', 'anomalous-medit-tab-count') : null;
        if (countEl) {
            countEl.hidden = true;
            tab.append(countEl);
        }
        const dotEl = el('span', 'anomalous-medit-tab-dot');
        dotEl.setAttribute('aria-hidden', 'true');
        tab.append(dotEl);
        tab.onclick = () => activateTab(id);
        tabBar.append(tab);

        const panel = el('div', 'anomalous-medit-panel');
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tabId);
        fields.append(panel);
        const item = { id, tab, panel, countEl, dotEl };
        tabItems.push(item);
        return item;
    };
    tabBar.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !tabItems.length) return;
        event.preventDefault();
        const cur = tabItems.findIndex(item => item.id === activeTab);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabItems.length - 1
            : (cur + (event.key === 'ArrowLeft' ? -1 : 1) + tabItems.length) % tabItems.length;
        activateTab(tabItems[next].id, true);
    });

    const basicTab = addTab('basic', t('modelEditTabBasic'));
    const sourcesTab = addTab('sources', t('modelEditTabSources'));
    const packModel = ['loras', 'checkpoints', 'unet', 'diffusion_models', 'unet_gguf'].includes(place.type);
    const packsTab = packModel ? addTab('packs', t('modelEditTabPacks'), true) : null;

    const basicSec = section(basicTab.panel, t('modelEditSecBasic'));
    const nameInput = el('input', 'anomalous-medit-input');
    nameInput.type = 'text';
    nameInput.maxLength = 200;
    nameInput.value = meta.custom_name || '';
    nameInput.placeholder = meta.name || model.filename;
    const renameRow = el('label', 'anomalous-medit-check');
    const rename = el('input');
    rename.type = 'checkbox';
    const locked = isPhysicalRenameProtectedType(place.type);
    rename.disabled = locked;
    renameRow.classList.toggle('is-disabled', locked);
    renameRow.append(rename, el('span', '', t('modelEditRename')));
    const renameHint = el('small', 'anomalous-medit-hint', t(locked ? 'modelEditRenameProtected' : 'modelEditNameHint'));
    rename.onchange = () => {
        renameHint.textContent = t(rename.checked ? 'modelEditRenameHint' : 'modelEditNameHint');
        syncTabState();
    };
    field(basicSec, t('modelEditName'), nameInput, [renameRow, renameHint]);

    const notesSec = section(basicTab.panel, t('modelEditSecNotes'));
    const notesInput = el('textarea', 'anomalous-medit-input anomalous-medit-notes');
    notesInput.maxLength = 5000;
    notesInput.rows = 4;
    notesInput.value = meta.custom_notes || '';
    notesInput.placeholder = t('modelEditNotesPlaceholder');
    field(notesSec, t('modelEditNotes'), notesInput);

    const aiNoteInput = el('input', 'anomalous-medit-input');
    aiNoteInput.type = 'text';
    aiNoteInput.maxLength = 300;
    aiNoteInput.value = meta.ai_note || '';
    aiNoteInput.placeholder = t('modelEditAiNotePlaceholder');
    field(notesSec, t('modelEditAiNote'), aiNoteInput, [el('small', 'anomalous-medit-hint', t('modelEditAiNoteHint'))]);

    async function fetchFromUrl(url) {
        if (busy || asking || !await mayDrop(t('linkEditorLeave'), t('modelEditDiscard'), false)) return;
        close();
        openLinkFetch({ place, url, onSaved: () => refreshModelDetail(owner, place) });
    }
    async function clearFetched() {
        if (asking || busy || !await mayDrop(t('modelEditDiscardText'), t('modelEditDiscard'))) return;
        asking = true;
        const yes = await anomalousConfirm(t('modelClearExplain'), t('modelClearFetched'), { okLabel: t('modelClearFetched') });
        asking = false;
        if (!yes || !overlay.isConnected) return;
        setBusy(true);
        try {
            await postJson('/anomalous/link_fetch/clear', place);
        } catch (failure) {
            setBusy(false);
            return fail(t('modelEditSaveFailed', { error: failure.message }));
        }
        close();
        await refreshModelDetail(owner, place);
    }
    const sourcesSec = section(sourcesTab.panel, t('modelEditSecSources'));
    const sources = buildSourcesSection(sourcesSec, meta, { field, onFetch: fetchFromUrl, onClearFetched: clearFetched });

    const loraWords = packsTab
        ? loraWordsFields(packsTab.panel, meta, field, { allowWeight: place.type === 'loras', onChange: () => syncTabState() })
        : null;

    function syncTabState() {
        basicTab.dotEl.classList.toggle('is-dirty', basicDirty());
        sourcesTab.dotEl.classList.toggle('is-dirty', sources.linksDirty());
        if (packsTab && loraWords) {
            const count = loraWords.count();
            packsTab.countEl.hidden = count === 0;
            packsTab.countEl.textContent = String(count);
            packsTab.dotEl.classList.toggle('is-dirty', loraWords.dirty());
        }
    }
    activateTab('basic');
    syncTabState();

    const foot = el('div', 'anomalous-medit-foot');
    const reset = button('anomalous-medit-reset', t('modelEditReset'), () => resetAll());
    reset.title = t('modelEditResetHint');
    const error = el('div', 'anomalous-medit-error');
    error.setAttribute('role', 'alert');
    const cancel = button('anomalous-medit-cancel', t('modelEditCancel'), () => close());
    const save = button('anomalous-btn-primary anomalous-medit-save', t('modelEditSave'), () => submit());
    foot.append(reset, error, cancel, save);
    dialog.append(head, tabBar, body, foot);

    function close() {
        lockReveals();
        cover.dispose();
        overlay.remove();
        uncoverPages(overlay);
    }
    /** Whether the changes not saved may go: yes at once when there are none, else the user's answer
     * (Keep editing, Esc or Cancel keep them, and the focus goes back where it was). */
    async function mayDrop(message, okLabel, withLink = true) {
        if (!dirty(withLink)) return true;
        if (asking) return false;
        asking = true;
        const back = document.activeElement;
        const drop = await anomalousConfirm(message, t('modelEditDiscardTitle'), { okLabel, cancelLabel: t('modelEditKeepEditing') });
        asking = false;
        if (!drop && overlay.isConnected) (back?.isConnected && overlay.contains(back) ? back : nameInput).focus();
        return drop === true && overlay.isConnected;
    }
    /** Esc or a click beside the editor. */
    async function closeOrAsk() {
        if (!busy && await mayDrop(t('modelEditDiscardText'), t('modelEditDiscard'))) close();
    }
    function setBusy(on) {
        busy = on;
        for (const node of [reset, cancel, save]) node.disabled = on;
        save.textContent = t(on ? 'modelEditSaving' : 'modelEditSave');
    }
    let invalidTarget = null;
    function clearInvalid(node = invalidTarget) {
        if (node?.removeAttribute) node.removeAttribute('aria-invalid');
        if (node === invalidTarget) invalidTarget = null;
    }
    function fail(message, focus, tabId = null) {
        clearInvalid();
        if (tabId) activateTab(tabId);
        error.textContent = message;
        if (focus) {
            focus.setAttribute('aria-invalid', 'true');
            invalidTarget = focus;
            focus.focus?.();
        }
    }

    async function submit() {
        if (busy) return;
        clearInvalid();
        const name = nameInput.value.trim();
        const notes = notesInput.value.trim();
        const invalid = sources.invalid();
        if (invalid) return fail(t('modelEditLinkInvalid'), invalid, 'sources');
        if (rename.checked && !name) return fail(t('modelEditRenameNeedsName'), nameInput, 'basic');
        const badPack = loraWords?.invalid();
        if (badPack) return fail(badPack.message, badPack.focus, 'packs');
        const request = { ...place, physical_rename: rename.checked };
        if (name !== (meta.custom_name || '') || rename.checked) request.custom_name = name;
        if (notes !== (meta.custom_notes || '').trim()) request.custom_notes = notes;
        if (aiNoteInput.value.trim() !== (meta.ai_note || '')) request.ai_note = aiNoteInput.value.trim();
        if (sources.linksDirty()) request.source_urls = sources.normalizedValues();
        if (coverChange?.civitai) request.reset_cover = true;
        Object.assign(request, loraWords?.request());
        setBusy(true);
        error.textContent = '';
        let filename = model.filename;
        try {
            await applyCover(place, coverChange);
            const data = await postJson('/anomalous/update_metadata', request);
            filename = data.new_filename || filename;
        } catch (failure) {
            setBusy(false);
            if (failure.taken) return fail(t('modelEditNameTaken', { file: failure.taken }), nameInput, 'basic');
            return fail(t('modelEditSaveFailed', { error: failure.message }));
        }
        close();
        await refreshModelDetail(owner, place, filename);
    }

    /** Reset, asked first in AMB's own dialog (one question however fast the clicks; Esc or Cancel keep everything). */
    async function resetAll() {
        if (busy || asking) return;
        asking = true;
        const back = document.activeElement;
        const yes = await anomalousConfirm(t('modelEditResetConfirm'), t('modelEditResetTitle'), { okLabel: t('modelEditReset') });
        asking = false;
        if (!overlay.isConnected) return;
        if (!yes) return void (back?.isConnected && overlay.contains(back) ? back : nameInput).focus();
        setBusy(true);
        try {
            const data = await postJson('/anomalous/update_metadata', { ...place, custom_name: '', custom_notes: '', ai_note: '', ...loraWords?.clear(), reset_cover: true, physical_rename: false });
            close();
            if (data.cover_reset === false) void anomalousAlert(t(data.cover_reset_source === 'preserved_current' ? 'modelEditResetCoverKept' : 'modelEditResetCoverFailed'), t('modelEditReset'));
            await refreshModelDetail(owner, place);
        } catch (failure) {
            setBusy(false);
            fail(t('modelEditSaveFailed', { error: failure.message }));
        }
    }

    overlay.addEventListener('input', (event) => {
        if (event.target?.getAttribute?.('aria-invalid') === 'true') clearInvalid(event.target);
        syncTabState();
    });
    overlay.addEventListener('click', () => syncTabState());
    overlay.addEventListener('mousedown', (event) => {
        if (event.target === overlay) void closeOrAsk();
    });
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            void closeOrAsk();
        } else if (event.key === 'Enter' && !event.isComposing && (event.target.tagName === 'INPUT' && event.target.type === 'text' || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
        }
    });
    document.body.append(overlay);
    coverPages(overlay);
    nameInput.focus();
}

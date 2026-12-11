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

import { translate } from './locales_model_sources.js';
import { isPhysicalRenameProtectedType } from './model_policies.js';
import { normalizeUrl } from './model_source_links.js';
import { usableSourceUrl } from './model_source_data.js';
import { modelPlace, refreshModelDetail } from './model_location.js';
import { reasonText } from './scan_results.js';
import { anomalousAlert, anomalousConfirm } from './ui_dialog.js';
import { openLinkFetch } from './ui_link_fetch.js';
import { loraWordsFields } from './ui_lora_words_field.js';

const t = (key, params) => translate(key, params);
const RECENT_PICTURES = 6;
const VIDEO = /\.(mp4|webm|mov|avi)(?:[?&#]|$)/i;
const PICTURE = /\.(png|jpe?g|webp|gif|avif)$/i;
let fieldCount = 0;

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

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
    if (!res.ok || data.status !== 'success') throw new Error(data.message || `HTTP ${res.status}`);
    return data;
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

/** A web address to keep ('' for none), or null when it is not one. */
function linkValue(raw) {
    const text = raw.trim();
    if (!text) return '';
    const url = normalizeUrl(text);
    return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) && usableSourceUrl(url) ? url : null;
}

/**
 * The cover side: the chosen cover large, the choices under it. `pick(change)` gets what Save is
 * to do: null keeps the cover, { picture } copies an output picture, { file } uploads one,
 * { civitai: true } brings Civitai's own back. Returns { dispose } (object URLs to give back).
 */
function coverSide(parent, model, place, pick, toGallery) {
    const side = el('div', 'anomalous-medit-cover-side');
    const preview = el('div', 'anomalous-medit-cover');
    const hint = el('small', 'anomalous-medit-hint');
    const choices = el('div', 'anomalous-medit-choices');
    const objectUrls = [];
    side.append(preview, el('span', 'anomalous-medit-label', t('modelEditCover')), choices, hint);
    parent.append(side);

    const show = (url, video = VIDEO.test(url || '')) => {
        preview.replaceChildren();
        if (!url) {
            preview.append(el('span', 'anomalous-medit-cover-empty', t('modelEditNoCover')));
            return;
        }
        const media = el(video ? 'video' : 'img');
        if (video) Object.assign(media, { muted: true, autoplay: true, loop: true, playsInline: true });
        else media.alt = '';
        media.src = url;
        preview.append(media);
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
            img.onerror = () => img.remove();
            node.append(img);
        }
        return node;
    };
    const thumbOf = url => `${url}&variant=${VIDEO.test(url) ? 'poster' : 'card'}`;

    const current = model.preview_url || '';
    const now = tile(t('modelEditCoverNow'), current ? thumbOf(current) : '', () => choose(now, current, null, ''), 'is-selected');
    if (!current) now.append(el('span', 'anomalous-medit-choice-mark', '∅'));
    const upload = tile(t('modelEditCoverUpload'), '', () => input.click(), 'is-action');
    upload.append(el('span', 'anomalous-medit-choice-mark', '⤒'));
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
        upload.before(chosen);
        chosen.click();
        input.value = '';
    };
    const gallery = tile(t('modelEditCoverGallery'), '', toGallery, 'is-action');
    gallery.append(el('span', 'anomalous-medit-choice-mark', '…'));
    choices.append(now, upload, gallery, input);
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
            upload.before(chosen);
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
    titles.append(el('h3', '', t('modelEditTitle')), el('p', 'anomalous-medit-file', model.filename));
    const origin = originLine(model, meta);
    if (origin) titles.append(el('p', `anomalous-medit-origin is-${meta.info_source || 'none'}`, origin));
    const shut = button('anomalous-medit-close', '×', () => close());
    shut.setAttribute('aria-label', t('modelEditClose'));
    head.append(titles, shut);

    const body = el('div', 'anomalous-medit-body');
    // `withLink` false: the link typed is not a change to lose (Fetch takes it along).
    const dirty = (withLink = true) => coverChange || nameInput.value.trim() !== (meta.custom_name || '')
        || notesInput.value.trim() !== (meta.custom_notes || '').trim() || (linksDirty() && (withLink || inputs.length > 1 || initialLinks.length > 1))
        || aiNoteInput.value.trim() !== (meta.ai_note || '') || rename.checked || Boolean(loraWords?.dirty());
    const cover = coverSide(body, model, place, (change) => { coverChange = change; }, async () => {
        if (!await mayDrop(t('modelEditLeaveForGallery'), t('modelEditToGallery'))) return;
        close();
        owner.showGallerySelectMode(model);
    });
    const fields = el('div', 'anomalous-medit-fields');
    body.append(fields);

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
    rename.onchange = () => { renameHint.textContent = t(rename.checked ? 'modelEditRenameHint' : 'modelEditNameHint'); };
    field(fields, t('modelEditName'), nameInput, [renameRow, renameHint]);

    const initialLinks = Array.from(new Set([meta.source_url, ...(meta.source_urls || [])].filter(Boolean)));
    const inputs = [];
    const links = el('div', 'anomalous-medit-sources');
    const values = () => [...new Set(inputs.map(input => input.value.trim()).filter(Boolean))];
    const linksDirty = () => JSON.stringify(values()) !== JSON.stringify(initialLinks);
    async function fetchFrom(input) {
        if (busy || asking || !await mayDrop(t('linkEditorLeave'), t('modelEditDiscard'), false)) return;
        close();
        openLinkFetch({ place, url: input.value.trim(), onSaved: () => refreshModelDetail(owner, place) });
    }
    function addLink(value) {
        const row = el('div', 'anomalous-medit-link');
        const input = el('input', 'anomalous-medit-input');
        Object.assign(input, { type: 'text', inputMode: 'url', spellcheck: false, maxLength: 2048,
            value, placeholder: t('modelEditLinkPlaceholder') });
        input.setAttribute('aria-label', t('modelEditLink'));
        const refresh = button('anomalous-medit-fetch', '↻', () => fetchFrom(input));
        refresh.title = t('modelRefreshSource');
        refresh.setAttribute('aria-label', refresh.title);
        const update = () => {
            let supported = false;
            try {
                supported = /(^|\.)(modelscope\.(cn|ai)|civitai\.(com|red))$/i.test(new URL(normalizeUrl(input.value)).hostname);
            } catch { /* An incomplete address can still be edited. */ }
            refresh.hidden = !!input.value.trim() && !supported;
        };
        input.oninput = update;
        update();
        const remove = button('anomalous-medit-fetch', '×', () => {
            if (inputs.length === 1) { input.value = ''; update(); input.focus(); }
            else { inputs.splice(inputs.indexOf(input), 1); row.remove(); }
        });
        remove.title = t('modelRemoveSource');
        remove.setAttribute('aria-label', remove.title);
        row.append(input, refresh, remove);
        inputs.push(input);
        links.append(row);
        return input;
    }
    for (const url of initialLinks.length ? initialLinks : ['']) addLink(url);
    const add = button('anomalous-medit-fetch', '+ ' + t('modelAddSource'), () => addLink('').focus());
    const tools = el('div', 'anomalous-source-actions');
    tools.append(add);
    if (['link', 'civitai'].includes(meta.info_source)) {
        tools.append(button('anomalous-medit-fetch', t('modelClearFetched'), async () => {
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
        }));
    }
    field(fields, t('modelEditLink'), links, [tools], inputs[0]);

    const notesInput = el('textarea', 'anomalous-medit-input anomalous-medit-notes');
    notesInput.maxLength = 5000;
    notesInput.rows = 6;
    notesInput.value = meta.custom_notes || '';
    notesInput.placeholder = t('modelEditNotesPlaceholder');
    field(fields, t('modelEditNotes'), notesInput);

    const aiNoteInput = el('input', 'anomalous-medit-input');
    aiNoteInput.type = 'text';
    aiNoteInput.maxLength = 300;
    aiNoteInput.value = meta.ai_note || '';
    aiNoteInput.placeholder = t('modelEditAiNotePlaceholder');
    field(fields, t('modelEditAiNote'), aiNoteInput, [el('small', 'anomalous-medit-hint', t('modelEditAiNoteHint'))]);
    // Word packs for LoRAs (with strength) and base models (Checkpoint / UNet / GGUF, words only).
    const packModel = ['loras', 'checkpoints', 'unet', 'diffusion_models', 'unet_gguf'].includes(place.type);
    const loraWords = packModel ? loraWordsFields(fields, meta, field, { allowWeight: place.type === 'loras' }) : null;

    const foot = el('div', 'anomalous-medit-foot');
    const reset = button('anomalous-medit-reset', t('modelEditReset'), () => resetAll());
    reset.title = t('modelEditResetHint');
    const error = el('div', 'anomalous-medit-error');
    error.setAttribute('role', 'alert');
    const cancel = button('anomalous-medit-cancel', t('modelEditCancel'), () => close());
    const save = button('anomalous-btn-primary anomalous-medit-save', t('modelEditSave'), () => submit());
    foot.append(reset, error, cancel, save);
    dialog.append(head, body, foot);

    function close() {
        cover.dispose();
        overlay.remove();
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
    function fail(message, focus) {
        error.textContent = message;
        focus?.focus();
    }

    async function submit() {
        if (busy) return;
        const name = nameInput.value.trim();
        const notes = notesInput.value.trim();
        const invalid = inputs.find(input => linkValue(input.value) === null);
        if (invalid) return fail(t('modelEditLinkInvalid'), invalid);
        if (rename.checked && !name) return fail(t('modelEditRenameNeedsName'), nameInput);
        const badWeight = loraWords?.invalid();
        if (badWeight) return fail(t('loraWeightInvalid'), badWeight);
        const request = { ...place, physical_rename: rename.checked };
        if (name !== (meta.custom_name || '') || rename.checked) request.custom_name = name;
        if (notes !== (meta.custom_notes || '').trim()) request.custom_notes = notes;
        if (aiNoteInput.value.trim() !== (meta.ai_note || '')) request.ai_note = aiNoteInput.value.trim();
        if (linksDirty()) request.source_urls = values().map(linkValue);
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

    overlay.addEventListener('mousedown', (event) => {
        if (event.target === overlay) void closeOrAsk();
    });
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            void closeOrAsk();
        } else if (event.key === 'Enter' && (event.target.tagName === 'INPUT' && event.target.type === 'text' || event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
        }
    });
    document.body.append(overlay);
    nameInput.focus();
}

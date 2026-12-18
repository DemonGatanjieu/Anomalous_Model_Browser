/**
 * 「分级和标签」 for one picture or a selection: shows what is being edited, plain-language
 * explanation for every rating option (including what Automatic currently resolves to), personal
 * tags kept separate from prompts, an explicit add button, and one-click reuse of existing tags.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button, sheet } from './ui_filter_sheet.js';
import { markRequest, policy, ratings } from './media_visibility.js';
import { customChoice, reloadMarks, visibility } from './ui_visibility.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';
import { outputThumbnail } from './ui_kept_toast.js';
import { localRead } from './ui_rule_state.js';

const MAX_TAGS = 32;
const MAX_SUGGEST = 12;
const MASK_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9.5c2.2 3.4 5.1 5.1 8.5 5.1s6.3-1.7 8.5-5.1M12 14.6v3.2M7.1 13.4l-1.7 2.7M16.9 13.4l1.7 2.7"/></svg>';
const split = value => value.split(/[,，]/).map(s => s.trim()).filter(Boolean);

function statusLine(item) {
    const level = item.rating && item.rating !== 'unknown' ? t('rate_' + item.rating) : '';
    if (item.manual && item.manual !== 'unknown') return { text: t('markNowManual', { level: t('rate_' + item.manual) }), level: item.manual };
    if (item.automatic && level) return { text: t('markNowAuto', { level }), level: item.rating };
    if (level) return { text: t('markNowAuto', { level }), level: item.rating };
    return { text: t('markNowUnrated'), level: 'unknown' };
}

function explainRating(value, single, count) {
    if (!value) return t('markSay_keep', { n: count });
    if (value !== 'unknown') return t(single ? 'markSay_' + value : 'markSayMany_' + value, { n: count });
    if (!single) return t('markSay_autoMany', { n: count });
    if (single.why?.by === 'prompt' && single.why.word && single.rating && single.rating !== 'unknown') {
        return t('markSay_autoPrompt', { word: single.why.word, level: t('rate_' + single.rating) });
    }
    if (single.automatic && single.rating && single.rating !== 'unknown') {
        return t('markSay_autoLevel', { level: t('rate_' + single.rating) });
    }
    if (single.manual && single.manual !== 'unknown') return t('markSay_autoClear');
    return t('markSay_autoNone');
}

function renderPreview(body, single) {
    const card = text(body, 'div', '', 'amb-marks-preview');
    const state = policy(visibility(), single.rating || 'unknown', single.veil || '', customChoice());
    if (state === 'show') {
        const thumb = document.createElement('img');
        thumb.className = 'amb-marks-thumb';
        thumb.alt = '';
        thumb.src = outputThumbnail({ type: 'output', filename: single.filename, subfolder: single.subfolder || '', mtime: single.mtime });
        card.append(thumb);
    } else {
        const masked = text(card, 'span', '', 'amb-marks-thumb is-masked');
        masked.innerHTML = MASK_ICON; // static markup only
    }
    const meta = text(card, 'div', '', 'amb-marks-meta');
    const name = text(meta, 'div', single.filename || '', 'amb-marks-name');
    name.title = single.subfolder ? `${single.subfolder}/${single.filename}` : (single.filename || '');
    const sub = text(meta, 'div', '', 'amb-marks-sub');
    const status = statusLine(single);
    const pill = text(sub, 'span', status.text, 'amb-marks-status');
    pill.dataset.level = status.level;
    if (single.width && single.height) text(sub, 'small', `${single.width} × ${single.height}`);
}

export function editMarks(items, saved = () => {}) {
    const single = items.length === 1 ? items[0] : null;
    const { dialog, body, foot, error, signal } = sheet(single ? t('markEdit') : t('markEditMany', { n: items.length }));
    dialog.classList.add('amb-marks');
    if (single) renderPreview(body, single);
    else text(body, 'p', t('markBatchNote'), 'amb-marks-batch');

    const rateBox = text(body, 'section', '', 'amb-gf-sec');
    text(text(rateBox, 'div', '', 'amb-gf-sec-head'), 'b', t('markRating'));
    const seg = text(rateBox, 'div', '', 'amb-marks-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('markRating'));
    const explainId = 'amb-marks-explain-' + Math.random().toString(36).slice(2, 8);
    const explain = text(rateBox, 'p', '', 'amb-marks-explain');
    explain.id = explainId;
    seg.setAttribute('aria-describedby', explainId);

    // One picture starts on what it has (no mark = automatic); several start on "keep".
    const start = single ? single.manual || 'unknown' : '';
    let rating = start;
    const options = [...(single ? [] : ['']), ...ratings];
    const buttons = [];
    const pickRating = (value) => {
        rating = value;
        for (const node of buttons) node.setAttribute('aria-checked', String(node.dataset.value === rating));
        explain.textContent = explainRating(rating, single, items.length);
        explain.dataset.level = rating || 'keep';
    };
    for (const value of options) {
        const label = t(value === '' ? 'markSame' : value === 'unknown' ? 'rate_reset' : 'rate_' + value);
        const choice = button(seg, label, () => pickRating(value));
        choice.setAttribute('role', 'radio');
        choice.dataset.value = value;
        choice.dataset.level = value || 'keep';
        buttons.push(choice);
    }
    seg.onkeydown = (e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        const at = buttons.indexOf(document.activeElement);
        if (at < 0) return;
        e.preventDefault();
        const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
        const next = buttons[(at + step + buttons.length) % buttons.length];
        pickRating(next.dataset.value);
        next.focus();
    };
    pickRating(start);

    const tagBox = text(body, 'section', '', 'amb-gf-sec');
    const tagHead = text(tagBox, 'div', '', 'amb-gf-sec-head amb-marks-tag-head');
    text(tagHead, 'b', t('markTags'));
    const tagHintId = 'amb-marks-hint-' + Math.random().toString(36).slice(2, 8);
    const tagHint = text(tagHead, 'small', t('markTagsHint'), 'amb-marks-hint');
    tagHint.id = tagHintId;
    const chips = text(tagBox, 'div', '', 'amb-marks-tags');
    const had = [...new Set(items.flatMap(item => item.tags || []))];
    const removed = new Set();
    const added = [];
    let knownTags = [];

    const entryRow = text(tagBox, 'div', '', 'amb-marks-entry-row');
    const entry = text(entryRow, 'input', '', 'amb-tag-search amb-marks-entry');
    entry.type = 'text';
    entry.maxLength = 1024;
    entry.autocomplete = 'off';
    entry.placeholder = t('markAddHint');
    entry.setAttribute('aria-label', t('markAdd'));
    entry.setAttribute('aria-describedby', tagHintId);
    const addBtn = button(entryRow, t('markAddBtn'), () => { take(); entry.focus(); }, 'amb-marks-add-btn');

    const suggestBox = text(tagBox, 'div', '', 'amb-marks-suggest');
    suggestBox.hidden = true;
    const suggestHead = text(suggestBox, 'small', t('markSuggest'), 'amb-marks-suggest-title');
    const suggestList = text(suggestBox, 'div', '', 'amb-marks-suggest-list');

    function addOne(tag) {
        if (tag.length > 48) return void (error.textContent = t('markTagLong'));
        if (removed.delete(tag) || had.includes(tag) || added.includes(tag)) return true;
        if (had.length + added.length >= MAX_TAGS) return void (error.textContent = t('markTagMany', { n: MAX_TAGS }));
        added.push(tag);
        return true;
    }

    function drawSuggest() {
        const active = new Set([...had.filter(tag => !removed.has(tag)), ...added]);
        const choices = knownTags.filter(tag => !active.has(tag)).slice(0, MAX_SUGGEST);
        suggestBox.hidden = !choices.length;
        if (!choices.length) return;
        suggestHead.textContent = t('markSuggest');
        suggestList.replaceChildren();
        for (const tag of choices) {
            const chip = button(suggestList, `+ ${tag}`, () => {
                if (addOne(tag)) { error.textContent = ''; draw(); }
            }, 'amb-marks-suggest-chip');
            chip.title = tag;
        }
    }

    function draw() {
        chips.replaceChildren();
        for (const tag of had) {
            const chip = button(chips, '', () => {
                if (removed.has(tag)) removed.delete(tag);
                else removed.add(tag);
                draw();
            }, 'amb-marks-tag');
            chip.classList.toggle('is-removed', removed.has(tag));
            text(chip, 'span', tag);
            text(chip, 'small', removed.has(tag) ? '↺' : '×');
            chip.setAttribute('aria-label', t(removed.has(tag) ? 'markKeep' : 'markRemoveOne', { tag }));
        }
        for (const tag of added) {
            const chip = button(chips, '', () => { added.splice(added.indexOf(tag), 1); draw(); }, 'amb-marks-tag is-new');
            text(chip, 'span', tag);
            text(chip, 'small', '×');
            chip.setAttribute('aria-label', t('markRemoveOne', { tag }));
        }
        if (!had.length && !added.length) text(chips, 'small', t('markNoTags'), 'amb-tags-empty');
        drawSuggest();
    }

    // A comma, Enter or the Add button turns what was typed into a chip.
    function take() {
        for (const tag of split(entry.value)) {
            if (!addOne(tag)) return;
        }
        error.textContent = '';
        entry.value = '';
        draw();
    }
    entry.onkeydown = e => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); take(); }
    };
    entry.oninput = () => { if (/[,，]/.test(entry.value)) take(); };
    addBtn.disabled = false;
    draw();

    void localRead('gallery_tags', { cursor: '', query: '' }, signal).then(res => {
        if (signal.aborted || !Array.isArray(res?.tags)) return;
        knownTags = res.tags.map(pair => (Array.isArray(pair) ? pair[0] : pair)).filter(v => typeof v === 'string' && v);
        drawSuggest();
    }).catch(() => {});

    const save = button(foot, t('markSave'), async () => {
        take();
        if (error.textContent) return;
        save.disabled = true;
        try {
            await markRequest({
                items: items.map(({ filename, subfolder, stamp }) => ({ type: 'output', filename, subfolder, stamp })),
                rating: rating === start ? null : rating || null, add: added, remove: [...removed],
            });
            dialog.close();
            saved();
            reloadMarks();
            showWorkbenchToast(t('markSaved'));
        } catch {
            error.textContent = t('markError');
            save.disabled = false;
        }
    }, 'amb-gf-primary amb-gf-right');
    dialog.showModal();
}

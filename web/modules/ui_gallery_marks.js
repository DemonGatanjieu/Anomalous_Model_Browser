/**
 * 「分级和标签」 for one picture or a selection: the rating as one row of choices, the tags as chips
 * (× takes one off, the box below adds more). Only what you change is sent.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button, sheet } from './ui_filter_sheet.js';
import { ratings, markRequest } from './media_visibility.js';
import { reloadMarks } from './ui_visibility.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

const MAX_TAGS = 32;
const split = value => value.split(/[,，]/).map(s => s.trim()).filter(Boolean);

export function editMarks(items, saved = () => {}) {
    const single = items.length === 1 ? items[0] : null;
    const { dialog, body, foot, error } = sheet(single ? t('markEdit') : t('markEditMany', { n: items.length }));
    dialog.classList.add('amb-marks');
    if (single?.automatic) {
        text(body, 'p', t('ruleSource', { level: t('rate_' + single.rating) }), 'amb-marks-auto').dataset.level = single.rating;
    }
    const rateBox = text(body, 'section', '', 'amb-gf-sec');
    text(text(rateBox, 'div', '', 'amb-gf-sec-head'), 'b', t('markRating'));
    const seg = text(rateBox, 'div', '', 'amb-marks-seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', t('markRating'));
    // One picture starts on what it has (no mark = automatic); several start on "keep".
    const start = single ? single.manual || 'unknown' : '';
    let rating = start;
    for (const value of [...(single ? [] : ['']), ...ratings]) {
        const choice = button(seg, t(value === '' ? 'markSame' : value === 'unknown' ? 'rate_reset' : 'rate_' + value), () => {
            rating = value;
            for (const node of seg.children) node.setAttribute('aria-checked', String(node === choice));
        });
        choice.setAttribute('role', 'radio');
        choice.setAttribute('aria-checked', String(value === rating));
        choice.dataset.level = value || 'keep';
    }

    const tagBox = text(body, 'section', '', 'amb-gf-sec');
    text(text(tagBox, 'div', '', 'amb-gf-sec-head'), 'b', t('markTags'));
    const chips = text(tagBox, 'div', '', 'amb-marks-tags');
    const had = [...new Set(items.flatMap(item => item.tags || []))];
    const removed = new Set();
    const added = [];
    const entry = text(tagBox, 'input', '', 'amb-tag-search amb-marks-entry');
    entry.type = 'text';
    entry.maxLength = 1024;
    entry.autocomplete = 'off';
    entry.placeholder = t('markAddHint');
    entry.setAttribute('aria-label', t('markAdd'));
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
    }
    // A comma or Enter turns what was typed into a chip.
    function take() {
        for (const tag of split(entry.value)) {
            if (tag.length > 48) return void (error.textContent = t('markTagLong'));
            if (removed.delete(tag) || had.includes(tag) || added.includes(tag)) continue;
            if (had.length + added.length >= MAX_TAGS) return void (error.textContent = t('markTagMany', { n: MAX_TAGS }));
            added.push(tag);
        }
        error.textContent = '';
        entry.value = '';
        draw();
    }
    entry.onkeydown = e => {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); take(); }
    };
    entry.oninput = () => { if (/[,，]/.test(entry.value)) take(); };
    draw();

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

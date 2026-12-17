/** Multi-select within the current library category. Nothing here reads the Gallery. */
import { translate as t } from './locales_gallery.js';
import { button, sheet } from './ui_filter_sheet.js';
import { text } from './ui_dom.js';

function tags(model) {
    const values = model.metadata?.civitai_tags;
    return Array.isArray(values) ? values.filter(word => typeof word === 'string' && word.trim()) : [];
}

export function countModelTags(models) {
    const counts = new Map();
    for (const model of models) {
        const seen = new Set();
        for (const value of tags(model)) {
            const name = value.trim();
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            if (!counts.has(key)) counts.set(key, { name, key, count: 0 });
            counts.get(key).count++;
        }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function matchesModelTags(model, selected) {
    return !selected.size || tags(model).some(word => selected.has(word.trim().toLowerCase()));
}

function choose(owner, counts, selected) {
    const { dialog, body, foot } = sheet(t('gfModelTags'));
    dialog.classList.add('amb-model-tag-picker');
    const input = text(body, 'input', '', 'amb-tag-search');
    input.type = 'search';
    input.placeholder = t('tagSearch');
    input.setAttribute('aria-label', input.placeholder);
    const list = text(body, 'div', '', 'amb-tag-list');
    const summary = text(foot, 'small');
    const draft = new Set(selected);
    function render() {
        const query = input.value.trim().toLowerCase();
        const choices = counts.filter(item => item.key.includes(query));
        list.replaceChildren();
        choices.sort((a, b) => Number(draft.has(b.key)) - Number(draft.has(a.key)));
        if (!choices.length) text(list, 'small', t('tagsEmpty'));
        for (const { key, name, count } of choices.slice(0, 120)) {
            const chip = button(list, '', () => {
                if (draft.has(key)) draft.delete(key);
                else draft.add(key);
                chip.setAttribute('aria-pressed', String(draft.has(key)));
                summary.textContent = t('markCount', { n: draft.size });
            }, 'amb-tag-choice');
            chip.title = name;
            chip.setAttribute('aria-pressed', String(draft.has(key)));
            chip.setAttribute('aria-label', name);
            text(chip, 'span', name);
            text(chip, 'small', count);
        }
        summary.textContent = t('markCount', { n: draft.size });
    }
    input.oninput = render;
    const apply = next => {
        dialog.close();
        owner.modelTagSelection = next;
        void owner.loadModels();
    };
    button(foot, t('gfReset'), () => apply(new Set()), 'amb-gf-right');
    button(foot, t('gfApply'), () => apply(draft), 'amb-gf-primary');
    render();
    dialog.showModal();
}

export function modelTagFilter(owner, bar, scope) {
    if (owner.modelTagScope !== scope) {
        owner.modelTagSelection = new Set();
        owner.modelTagScope = scope;
    }
    const selected = owner.modelTagSelection;
    const counts = countModelTags(owner.models);
    if (counts.length || selected.size) {
        const chip = button(bar, '# ' + t('markTags') + (selected.size ? ' · ' + selected.size : ''),
            () => choose(owner, counts, selected), 'amb-model-tag-open');
        chip.setAttribute('aria-pressed', String(!!selected.size));
        chip.title = t('gfModelTags');
    }
    return selected;
}

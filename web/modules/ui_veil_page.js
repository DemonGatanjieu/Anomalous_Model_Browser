/**
 * The 「隐藏和模糊」 page of Content ratings: the tags and the single models and pictures you hid or
 * blurred yourself (media_veils.js), each with a way back, and a box to hide or blur tags. Names only,
 * never a picture. A demo shows a note instead: nothing hidden may be brought back there.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button } from './ui_filter_sheet.js';
import { visibility } from './ui_visibility.js';
import { loadVeils, onVeils, setVeils } from './media_veils.js';
import { modelIndex, nameForValue } from './model_names.js';

const VEILS = ['hide', 'blur'];
const other = veil => (veil === 'hide' ? 'blur' : 'hide');

function part(parent, title, hint) {
    const box = text(parent, 'div', '', 'amb-rule-part');
    const head = text(box, 'div', '', 'amb-rule-part-head');
    text(head, 'b', title);
    text(head, 'small', hint);
    return box;
}

/** A model `type:path_idx:folder/file` or a picture `output:folder/file`: its name and where it is. */
function describe(id) {
    const [kind, ...rest] = id.split(':');
    const path = (kind === 'output' ? rest : rest.slice(1)).join(':').split('/');
    const name = path.pop();
    const where = kind === 'output' ? t('veilPicture') : t('veilModel', { type: kind });
    return { name, model: kind !== 'output', rel: [...path, name].join('/'), where: path.length ? `${where} · ${path.join('/')}` : where };
}

/** Draws into `parent`; `onCount(n)` hears how many are veiled. Returns nothing: it redraws itself. */
export function veilPage(parent, signal, onCount) {
    if (visibility() === 'sfw') {
        text(parent, 'p', t('veilDemo'), 'amb-rule-note amb-rule-say');
        return;
    }
    text(parent, 'p', t('veilSay'), 'amb-rule-note amb-rule-say');
    const status = text(parent, 'small', '', 'amb-veil-status');
    status.setAttribute('role', 'status');
    const save = async patch => {
        status.textContent = '';
        const failed = await setVeils(patch);
        if (failed) status.textContent = t(failed);
        return !failed;
    };

    const tagBox = part(parent, t('veilTags'), t('veilTagsHint'));
    const tagList = text(tagBox, 'div', '', 'amb-rule-terms');
    const adder = text(tagBox, 'div', '', 'amb-rule-add amb-veil-add');
    const entry = text(adder, 'input', '', 'amb-tag-search amb-rule-entry');
    entry.type = 'text';
    entry.autocomplete = 'off';
    entry.placeholder = t('veilTagInput');
    entry.setAttribute('aria-label', entry.placeholder);
    const adds = VEILS.map(veil => button(adder, t('veilAdd_' + veil), async () => {
        const tags = [...new Set(entry.value.split(/[,，、\n\r]/).map(word => word.trim()).filter(Boolean))];
        if (!tags.length) return void entry.focus();
        if (await save({ tags: Object.fromEntries(tags.map(tag => [tag, veil])) })) entry.value = '';
    }, 'amb-rule-add-btn amb-veil-add-' + veil));
    entry.onkeydown = e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        adds[0].click();
    };

    const itemBox = part(parent, t('veilItems'), t('veilItemsHint'));
    const itemList = text(itemBox, 'ul', '', 'amb-veil-items');
    let names = null; // models go by AMB's names (model_names.js), read once the page lists one

    function draw(veils) {
        onCount(Object.keys(veils.items).length + Object.keys(veils.tags).length);
        tagList.replaceChildren();
        const tags = Object.entries(veils.tags);
        if (!tags.length) text(tagList, 'small', t('veilTagsEmpty'), 'amb-rule-empty');
        for (const [tag, veil] of tags) {
            const chip = text(tagList, 'span', '', 'amb-rule-term amb-veil-term');
            chip.dataset.veil = veil;
            const flip = button(chip, '', () => save({ tags: { [tag]: other(veil) } }), 'amb-rule-word');
            text(flip, 'small', t('veil_' + veil), 'amb-veil-state');
            text(flip, 'span', tag);
            flip.title = t('veilFlip', { veil: t('veil_' + other(veil)) });
            const drop = button(chip, '×', () => save({ tags: { [tag]: null } }), 'amb-rule-x');
            drop.setAttribute('aria-label', t('veilDrop', { name: tag }));
            drop.title = drop.getAttribute('aria-label');
        }
        itemList.replaceChildren();
        const items = Object.entries(veils.items);
        if (!items.length) text(itemList, 'li', t('veilItemsEmpty'), 'amb-rule-empty');
        for (const [id, veil] of items) {
            const { name, model, rel, where } = describe(id);
            const row = text(itemList, 'li', '', 'amb-veil-item');
            row.dataset.veil = veil;
            const label = text(row, 'span', '', 'amb-veil-name');
            const title = text(label, 'b', name);
            title.title = name;
            if (model) {
                names ||= modelIndex(signal).catch(() => null);
                void names.then(found => { title.textContent = nameForValue(found, rel) || name; });
            }
            text(label, 'small', where);
            const flip = button(row, t('veil_' + veil), () => save({ items: { [id]: other(veil) } }), 'amb-veil-state-btn');
            flip.title = t('veilFlip', { veil: t('veil_' + other(veil)) });
            const back = button(row, t('veilRestore'), () => save({ items: { [id]: null } }), 'amb-text-btn');
            back.setAttribute('aria-label', t('veilDrop', { name }));
        }
    }
    onVeils(() => loadVeils().then(draw), signal);
    void loadVeils(true).then(draw);
}

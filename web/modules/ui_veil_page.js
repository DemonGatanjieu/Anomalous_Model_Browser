/**
 * The 「隐藏和模糊」 page of Content ratings: the tags and the single models and pictures you set to
 * 「模糊」「隐藏」 or 「不显示」 yourself (media_veils.js), each with a menu to change it or bring it back,
 * and a box to add tags. Names only, never a picture. A demo shows a note instead: nothing hidden may
 * be brought back there.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button } from './ui_filter_sheet.js';
import { visibility } from './ui_visibility.js';
import { loadVeils, onVeils, setVeils } from './media_veils.js';
import { modelIndex, nameForValue } from './model_names.js';
import { floatRow, openFloat } from './ui_float_pop.js';
import { veilItems } from './ui_veil_menu.js';

const ADDS = ['blur', 'cover', 'hide'];

/** A click on `node` opens its choices (ui_veil_menu.js) on the dialog's own top layer (ui_float_pop.js). */
function changer(node, group, key, name) {
    node.setAttribute('aria-haspopup', 'menu');
    node.title = t('veilChange');
    node.onclick = () => openFloat(node, (pop, close) => {
        for (const item of veilItems(group, key, name)) floatRow(pop, { label: item.label, run: item.run, close });
    }, { role: 'menu', label: name });
}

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

/** Keep the count live. Wait for the shared page to open before tallying tags across both libraries. */
export function veilPage(parent, signal, onCount) {
    if (visibility() === 'sfw') {
        text(parent, 'p', t('veilDemo'), 'amb-rule-note amb-rule-say');
        return () => {};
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
    const adds = ADDS.map(veil => button(adder, t('veilAdd_' + veil), async () => {
        const tags = [...new Set(entry.value.split(/[,，、\n\r]/).map(word => word.trim()).filter(Boolean))];
        if (!tags.length) return void entry.focus();
        if (await save({ tags: Object.fromEntries(tags.map(tag => [tag, veil])) })) entry.value = '';
    }, 'amb-rule-add-btn amb-veil-add-' + veil));
    entry.onkeydown = e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        adds[ADDS.indexOf('cover')].click();
    };
    // Tags to pick (api/veil_tags.py): those on what you hid or blurred one by one, then the most
    // common. Typing narrows them; a click asks hide or blur.
    const picks = text(tagBox, 'div', '', 'amb-veil-picks');
    let offered = null;
    let all = false;
    const fetchPicks = () => fetch('/anomalous/media_veils/tags', { signal })
        .then(response => (response.ok ? response.json() : Promise.reject(Error(String(response.status)))))
        .then(data => { offered = data; }, () => { offered = { near: [], common: [] }; })
        .then(() => { if (!signal.aborted) drawPicks(); });
    function drawPicks() {
        picks.replaceChildren();
        if (!offered) return void text(picks, 'small', t('gfReading'), 'amb-rule-empty');
        const query = (entry.value.split(/[,，、]/).pop() || '').trim().toLowerCase();
        let shown = 0;
        for (const group of ['near', 'common']) {
            const tags = offered[group].filter(([tag]) => !query || tag.toLowerCase().includes(query));
            if (!tags.length) continue;
            const row = text(picks, 'div', '', 'amb-tag-group');
            row.dataset.group = group;
            text(row, 'small', t('veilPicks_' + group), 'amb-tag-heading');
            const list = text(row, 'div', '', 'amb-tag-list');
            const cut = all || query ? tags : tags.slice(0, group === 'near' ? 12 : 16);
            for (const [tag, count] of cut) {
                // On the dialog's own top layer (ui_float_pop.js): a menu on the page would sit behind it.
                const chip = button(list, '', () => openFloat(chip, (pop, close) => {
                    for (const item of veilItems('tags', tag)) floatRow(pop, { label: item.label, run: item.run, close });
                }, { role: 'menu', label: tag }), 'amb-tag-chip');
                chip.setAttribute('aria-haspopup', 'menu');
                chip.setAttribute('aria-label', tag);
                chip.title = t('veilPickTip', { tag });
                text(chip, 'span', tag);
                text(chip, 'small', String(count));
            }
            if (cut.length < tags.length) button(list, t('tagsMore', { n: tags.length }), () => { all = true; drawPicks(); }, 'amb-tag-more');
            shown += tags.length;
        }
        if (!shown) text(picks, 'small', t(query ? 'tagsNone' : 'veilPicksNone'), 'amb-rule-empty');
    }
    entry.oninput = drawPicks;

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
            const flip = button(chip, '', null, 'amb-rule-word');
            text(flip, 'small', t('veil_' + veil), 'amb-veil-state');
            text(flip, 'span', tag);
            changer(flip, 'tags', tag, tag);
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
            changer(button(row, t('veil_' + veil), null, 'amb-veil-state-btn'), 'items', id, name);
            const back = button(row, t('veilRestore'), () => save({ items: { [id]: null } }), 'amb-text-btn');
            back.setAttribute('aria-label', t('veilDrop', { name }));
        }
    }
    let requested = false;
    onVeils(() => { void loadVeils().then(draw); if (requested) void fetchPicks(); }, signal);
    void loadVeils(true).then(draw);
    drawPicks();
    return () => {
        if (!requested) void fetchPicks();
        requested = true;
    };
}

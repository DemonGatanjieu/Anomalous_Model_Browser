/**
 * The 「隐藏和模糊」 page of Content ratings: three tag pools (模糊, 隐藏, 不显示) that accept
 * drag-and-drop (from candidates or between pools) as well as click menus and typed entry, plus
 * the list of single models and pictures. Names only, never a picture. A demo shows a note instead.
 */
import { translate as t } from './locales_gallery.js';
import { text } from './ui_dom.js';
import { button } from './ui_filter_sheet.js';
import { visibility } from './ui_visibility.js';
import { loadVeils, onVeils, setVeils } from './media_veils.js';
import { modelIndex, nameForValue } from './model_names.js';
import { floatRow, openFloat } from './ui_float_pop.js';
import { veilItems } from './ui_veil_menu.js';

const POOLS = ['blur', 'cover', 'hide'];
const DRAG_MIME = 'text/x-amb-veil-tag';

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

function makeTagDraggable(node, tag, fromVeil = '') {
    node.draggable = true;
    node.addEventListener('dragstart', e => {
        if (!e.dataTransfer) return;
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ tag, from: fromVeil }));
        e.dataTransfer.setData('text/plain', tag);
        node.classList.add('is-dragging');
    });
    node.addEventListener('dragend', () => node.classList.remove('is-dragging'));
}

function readDraggedTag(e) {
    const raw = e.dataTransfer?.getData(DRAG_MIME);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return typeof parsed?.tag === 'string' && parsed.tag ? parsed : null;
    } catch { return null; }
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
    const poolsWrap = text(tagBox, 'div', '', 'amb-veil-pools');
    let targetVeil = 'cover';
    const poolUi = new Map();

    const adder = text(tagBox, 'div', '', 'amb-rule-add amb-veil-add');
    const entry = text(adder, 'input', '', 'amb-tag-search amb-rule-entry');
    entry.type = 'text';
    entry.autocomplete = 'off';
    entry.placeholder = t('veilTagInput');
    entry.setAttribute('aria-label', entry.placeholder);
    const addBtn = button(adder, '', async () => {
        const tags = [...new Set(entry.value.split(/[,，、\n\r]/).map(word => word.trim()).filter(Boolean))];
        if (!tags.length) return void entry.focus();
        if (await save({ tags: Object.fromEntries(tags.map(tag => [tag, targetVeil])) })) {
            entry.value = '';
            syncAdd();
            drawPicks();
        }
    }, 'amb-rule-add-btn amb-veil-add-btn');

    function syncAdd() {
        const hasText = Boolean(entry.value.trim());
        addBtn.disabled = !hasText;
        addBtn.dataset.veil = targetVeil;
        addBtn.textContent = t('veilAddInto', { name: t('veilAdd_' + targetVeil) });
        for (const [veil, ui] of poolUi) {
            ui.box.dataset.target = String(veil === targetVeil);
            ui.headBtn.setAttribute('aria-pressed', String(veil === targetVeil));
        }
    }

    const selectTarget = veil => {
        targetVeil = veil;
        syncAdd();
    };

    for (const veil of POOLS) {
        const box = text(poolsWrap, 'div', '', 'amb-veil-pool');
        box.dataset.veil = veil;
        const headBtn = button(box, '', () => selectTarget(veil), 'amb-veil-pool-head');
        headBtn.title = t('veilPoolPick');
        const headTop = text(headBtn, 'span', '', 'amb-veil-pool-top');
        text(headTop, 'b', t('veilAdd_' + veil));
        const count = text(headTop, 'small', '0', 'amb-veil-pool-count');
        text(headBtn, 'small', t('veilPoolDesc_' + veil), 'amb-veil-pool-desc');
        const list = text(box, 'div', '', 'amb-rule-terms amb-veil-pool-terms');
        box.addEventListener('click', e => {
            if (!e.target.closest('button')) selectTarget(veil);
        });
        let depth = 0;
        const accepts = e => Boolean(e.dataTransfer?.types?.includes(DRAG_MIME));
        box.addEventListener('dragenter', e => {
            if (!accepts(e)) return;
            e.preventDefault();
            depth += 1;
            box.classList.add('is-drag-over');
        });
        box.addEventListener('dragover', e => {
            if (!accepts(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
        });
        box.addEventListener('dragleave', () => {
            depth = Math.max(0, depth - 1);
            if (!depth) box.classList.remove('is-drag-over');
        });
        box.addEventListener('drop', e => {
            depth = 0;
            box.classList.remove('is-drag-over');
            const dragged = readDraggedTag(e);
            if (!dragged) return;
            e.preventDefault();
            e.stopPropagation();
            selectTarget(veil);
            if (dragged.from === veil) return;
            void save({ tags: { [dragged.tag]: veil } });
        });
        poolUi.set(veil, { box, headBtn, count, list });
    }
    syncAdd();

    entry.onkeydown = e => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (!addBtn.disabled) addBtn.click();
    };

    // Tags to pick (api/veil_tags.py): those on what you hid or blurred one by one, then the most
    // common. Typing narrows them; drag directly into a pool above or click to pick a pool.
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
                }, { role: 'menu', label: tag }), 'amb-tag-chip amb-veil-pick-chip');
                chip.setAttribute('aria-haspopup', 'menu');
                chip.setAttribute('aria-label', tag);
                chip.title = t('veilPickTip', { tag });
                makeTagDraggable(chip, tag);
                text(chip, 'span', tag);
                text(chip, 'small', String(count));
            }
            if (cut.length < tags.length) button(list, t('tagsMore', { n: tags.length }), () => { all = true; drawPicks(); }, 'amb-tag-more');
            shown += tags.length;
        }
        if (!shown) text(picks, 'small', t(query ? 'tagsNone' : 'veilPicksNone'), 'amb-rule-empty');
    }
    entry.oninput = () => { syncAdd(); drawPicks(); };

    const itemBox = part(parent, t('veilItems'), t('veilItemsHint'));
    const itemList = text(itemBox, 'ul', '', 'amb-veil-items');
    let names = null; // models go by AMB's names (model_names.js), read once the page lists one

    function draw(veils) {
        onCount(Object.keys(veils.items).length + Object.keys(veils.tags).length);
        const grouped = Object.fromEntries(POOLS.map(veil => [veil, []]));
        for (const [tag, veil] of Object.entries(veils.tags)) {
            if (grouped[veil]) grouped[veil].push(tag);
        }
        for (const veil of POOLS) {
            const { list, count } = poolUi.get(veil);
            const tags = grouped[veil];
            count.textContent = String(tags.length);
            list.replaceChildren();
            if (!tags.length) {
                text(list, 'small', t('veilPoolDrop'), 'amb-veil-pool-empty');
                continue;
            }
            for (const tag of tags) {
                const chip = text(list, 'span', '', 'amb-rule-term amb-veil-term');
                chip.dataset.veil = veil;
                makeTagDraggable(chip, tag, veil);
                const flip = button(chip, '', null, 'amb-rule-word');
                text(flip, 'span', tag);
                changer(flip, 'tags', tag, tag);
                const drop = button(chip, '×', () => save({ tags: { [tag]: null } }), 'amb-rule-x');
                drop.setAttribute('aria-label', t('veilDrop', { name: tag }));
                drop.title = drop.getAttribute('aria-label');
            }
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

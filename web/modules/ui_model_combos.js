/**
 * A model's Related combos (its details): the combos that use it, as cards with the combo's picture (as the Combos
 * page shows it, read for the cards on screen only) and in plain words its name and its LoRAs with their saved
 * weights, Off / Bypassed as a tag. How a combo was matched (the models folder it recorded, or only a relative
 * path) is the card's tooltip, not its face. One page of 12 is read only while the disclosure is open.
 */
import { translate as t } from './locales.js';
import { text } from './ui_dom.js';
import { modelPlace } from './model_location.js';
import { getCombo } from './image_keep.js';
import { isCast } from './cast_cards.js';
import { comboCover } from './ui_combo_cover.js';
import { paintModelName } from './ui_model_name_switch.js';

function button(parent, label, action) {
    const node = text(parent, 'button', label, 'anomalous-detail-action');
    node.type = 'button';
    node.onclick = action;
    return node;
}

/** One LoRA line: its name (the full path as its tooltip), the saved weights on the right, Off / Bypassed as a tag. */
function renderLayer(layers, layer, hit) {
    const row = text(layers, 'li', '');
    row.classList.toggle('is-hit', hit);
    const name = text(row, 'span', layer.rel.slice(layer.rel.lastIndexOf('/') + 1).replace(/\.safetensors$/i, ''), 'amb-model-combo-lora');
    paintModelName(name, layer.rel); // its AMB name and version, the full path as its tooltip
    const state = layer.mode === 4 ? 'modelComboBypassed' : layer.off || layer.mode === 2 ? 'modelComboOff' : '';
    row.classList.toggle('is-off', Boolean(state));
    if (state) text(row, 'span', t(state), 'amb-model-combo-state');
    const weights = [layer.model !== null ? t('modelComboStrength', { value: layer.model }) : '', layer.clip !== null ? `CLIP ${layer.clip}` : ''];
    if (weights.some(Boolean)) text(row, 'span', weights.filter(Boolean).join(' · '), 'amb-model-combo-weights');
}

/** A card: the combo's picture and name (both open it), then its LoRAs. Returns the picture's slot. */
function renderMatch(list, item, open) {
    const card = text(list, 'article', '', 'amb-model-combo-card');
    card.title = item.root == null ? t('modelComboPathOnlyHint') : t('modelComboRootHint', { index: item.root + 1 });
    const thumb = text(card, 'button', '', 'amb-model-combo-thumb');
    thumb.type = 'button';
    thumb.tabIndex = -1; // the name is the keyboard's way in
    thumb.setAttribute('aria-hidden', 'true');
    const trigger = document.createElement('button');
    thumb.onclick = () => open(item.filename, trigger);
    const body = text(card, 'div', '', 'amb-model-combo-body');
    const heading = text(body, 'h4', '', 'amb-model-combo-title');
    trigger.className = 'amb-model-combo-name';
    trigger.textContent = item.name;
    heading.append(trigger);
    trigger.type = 'button';
    trigger.onclick = event => open(item.filename, event.currentTarget);
    trigger.dataset.filename = item.filename;
    if (!item.layers) {
        text(body, 'p', t('comboNoLora'), 'amb-model-combo-note');
        return thumb;
    }
    const layers = text(body, 'ol', '', 'amb-model-combo-layers');
    for (const layer of item.loras) renderLayer(layers, layer, layer.rel === item.matching_lora);
    if (item.layers > item.loras.length) text(body, 'p', t('modelComboMore', { count: item.layers - item.loras.length }), 'amb-model-combo-note');
    if (item.matching_lora && !item.loras.some(layer => layer.rel === item.matching_lora)) {
        text(body, 'p', t('modelComboLayerHit', { path: item.matching_lora }), 'amb-model-combo-hit');
    }
    return thumb;
}

/** Each card's picture, read for the cards on this page only; a later page or a closed section stops them. */
function fillCovers(slots, matches, signal) {
    matches.forEach((item, index) => {
        getCombo(item.filename, signal).then((note) => {
            if (note && !signal.aborted && slots[index].isConnected) slots[index].replaceChildren(comboCover(note.data || {}));
        }).catch(() => { /* the empty tinted box stays */ });
    });
}

/** Load one page only while the disclosure is open. The editor reads the original note on selection. */
export function modelComboSection(owner, model) {
    const section = document.createElement('details');
    section.className = 'amb-model-combos';
    const summary = text(section, 'summary', t('modelComboTitle'));
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'amb-model-combo-search';
    search.placeholder = t('modelComboSearch');
    search.setAttribute('aria-label', search.placeholder);
    search.maxLength = 128;
    search.hidden = true;
    section.append(search);
    const status = text(section, 'p', '', 'amb-model-combo-status');
    status.setAttribute('role', 'status');
    const list = text(section, 'div', '', 'amb-model-combo-list');
    const nav = text(section, 'div', '', 'amb-model-combo-pages');
    const place = modelPlace(owner, model);
    const modelName = model.metadata?.custom_name || String(model.filename || '').replace(/\.[^.]+$/, '');
    const rel = [place.subfolder.slice(1), place.filename].filter(Boolean).join('/');
    let offset = 0;
    let request;
    let opening;
    const previous = button(nav, t('historyPrevious'), () => load(Math.max(0, offset - 12)));
    const next = button(nav, t('historyNext'), () => load(offset + 12));
    const visible = () => section.open && section.isConnected && section.getClientRects().length > 0;

    let timer;
    function schedule() {
        clearTimeout(timer);
        opening?.abort();
        request?.abort();
        nav.hidden = true;
        list.replaceChildren();
        status.textContent = t('loading');
        timer = setTimeout(() => load(0), 180);
    }
    search.oninput = event => { if (!event.isComposing) schedule(); };
    search.addEventListener('compositionstart', () => clearTimeout(timer));
    search.addEventListener('compositionend', schedule);

    async function open(filename, trigger) {
        opening?.abort();
        opening = new AbortController();
        const { signal } = opening;
        const pane = section.closest('.anomalous-split-right');
        const scrollTop = pane.scrollTop;
        try {
            const note = await getCombo(filename, signal);
            if (signal.aborted || !visible() || !owner.modal.classList.contains('visible')) return;
            if (!note) {
                status.textContent = t('modelComboGone');
                return;
            }
            const back = { modelName, returnToModel: async (edited) => {
                if (!visible()) return;
                let target = trigger;
                if (edited) {
                    const index = [...list.children].indexOf(trigger.closest('article'));
                    if (!await load(offset) || !visible() || !owner.modal.classList.contains('visible')) return;
                    const buttons = [...list.querySelectorAll('button')];
                    target = buttons.find(button => button.dataset.filename === filename)
                        || buttons[Math.min(index, buttons.length - 1)] || summary;
                }
                target.focus({ preventScroll: true });
                pane.scrollTop = scrollTop;
                // Reopening the folder column can change the number of card columns mid-transition.
                await new Promise(requestAnimationFrame);
                const resizing = owner.sidebarWrapper.getAnimations().filter(a => a.transitionProperty === 'width');
                await Promise.allSettled(resizing.map(a => a.finished));
                if (document.activeElement !== target || !visible()) return;
                pane.scrollTop = scrollTop;
                if (edited) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            } };
            await (isCast(note.data) ? owner.showCast({ file: filename, ...back }) : owner.openCombo(note, back)); // a character opens as one
        } catch (error) {
            if (!signal.aborted && visible()) status.textContent = error.message;
        }
    }
    async function load(start) {
        opening?.abort();
        request?.abort();
        request = new AbortController();
        const { signal } = request;
        status.textContent = t('loading');
        previous.disabled = next.disabled = true;
        try {
            const params = new URLSearchParams({ type: place.type, path_idx: place.path_idx, rel, offset: start });
            const query = search.value.trim();
            if (query) params.set('filter', query);
            const response = await fetch('/anomalous/notebooks/by_model?' + params, { signal });
            const page = await response.json();
            if (!response.ok) throw new Error(page.code === 'engine_missing' ? t('historyBuildEngine') : t('modelComboFailed', { status: response.status }));
            if (signal.aborted || !section.isConnected) return;
            if (start && start >= page.total) return load(Math.floor(Math.max(0, page.total - 1) / 12) * 12);
            offset = start;
            search.hidden = !query && !page.total && document.activeElement !== search;
            list.replaceChildren();
            fillCovers(page.matches.map(item => renderMatch(list, item, open)), page.matches, signal);
            const range = page.total > 12 ? ` · ${start + 1}–${start + page.matches.length}` : '';
            status.textContent = [page.total ? t('modelComboCount', { count: page.total }) + range : t(query ? 'modelComboNoMatch' : 'modelComboEmpty'),
                page.skipped ? t('modelComboSkipped', { count: page.skipped }) : ''].filter(Boolean).join(' · ');
            nav.hidden = page.total <= 12;
            previous.disabled = offset === 0;
            next.disabled = offset + page.matches.length >= page.total;
            return true;
        } catch (error) {
            if (signal.aborted) return;
            status.textContent = error.message;
            list.replaceChildren();
            nav.hidden = true;
        }
    }
    nav.hidden = true;
    section.ontoggle = () => {
        if (section.open) void load(0);
        else {
            clearTimeout(timer);
            opening?.abort();
            request?.abort();
            list.replaceChildren();
            nav.hidden = true;
        }
    };
    return section;
}

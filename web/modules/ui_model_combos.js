import { translate as t } from './locales.js';
import { text } from './ui_dom.js';
import { modelPlace } from './model_location.js';
import { getCombo } from './image_keep.js';

function button(parent, label, action) {
    const node = text(parent, 'button', label, 'anomalous-detail-action');
    node.type = 'button';
    node.onclick = action;
    return node;
}

function renderMatch(list, item, open) {
    const card = text(list, 'article', '', 'amb-model-combo-card');
    const heading = text(card, 'h4', '');
    button(heading, item.name, () => open(item.filename));
    text(card, 'small', item.root == null ? t('modelComboPathOnly') : t('modelComboRoot', { index: item.root + 1 }), 'amb-model-combo-evidence');
    if (!item.layers) {
        text(card, 'small', t('comboNoLora'));
        return;
    }
    const layers = text(card, 'ol', '', 'amb-model-combo-layers');
    for (const layer of item.loras) {
        const row = text(layers, 'li', layer.rel);
        const fields = [];
        if (layer.model !== null) fields.push(t('modelComboStrength', { value: layer.model }));
        if (layer.clip !== null) fields.push(`CLIP ${layer.clip}`);
        if (layer.off || layer.mode === 2) fields.push(t('modelComboOff'));
        if (layer.mode === 4) fields.push(t('modelComboBypassed'));
        if (fields.length) text(row, 'small', fields.join(' · '));
    }
    if (item.layers > item.loras.length) text(card, 'small', t('modelComboMore', { count: item.layers - item.loras.length }));
}

/** Load one page only while the disclosure is open. The editor reads the original note on selection. */
export function modelComboSection(owner, model) {
    const section = document.createElement('details');
    section.className = 'amb-model-combos';
    text(section, 'summary', t('modelComboTitle'));
    const status = text(section, 'p', '');
    status.setAttribute('role', 'status');
    const list = text(section, 'div', '', 'amb-model-combo-list');
    const nav = text(section, 'div', '');
    const place = modelPlace(owner, model);
    const rel = [place.subfolder.slice(1), place.filename].filter(Boolean).join('/');
    let offset = 0;
    let request;
    const previous = button(nav, t('historyPrevious'), () => load(Math.max(0, offset - 12)));
    const next = button(nav, t('historyNext'), () => load(offset + 12));
    const visible = () => section.open && section.isConnected && section.getClientRects().length > 0;

    async function open(filename) {
        const signal = request.signal;
        try {
            const note = await getCombo(filename);
            if (!signal.aborted && visible()) {
                if (note) await owner.openCombo(note);
                else status.textContent = t('modelComboGone');
            }
        } catch (error) {
            if (!signal.aborted && visible()) status.textContent = error.message;
        }
    }
    async function load(start) {
        request?.abort();
        request = new AbortController();
        const { signal } = request;
        status.textContent = t('loading');
        previous.disabled = next.disabled = true;
        try {
            const params = new URLSearchParams({ type: place.type, path_idx: place.path_idx, rel, offset: start });
            const response = await fetch('/anomalous/notebooks/by_model?' + params, { signal });
            const page = await response.json();
            if (!response.ok) throw new Error(page.code === 'engine_missing' ? t('historyBuildEngine') : t('modelComboFailed', { status: response.status }));
            if (signal.aborted || !section.isConnected) return;
            if (start && start >= page.total) return load(0);
            offset = start;
            list.replaceChildren();
            for (const item of page.matches) renderMatch(list, item, open);
            const range = `${start + 1}–${start + page.matches.length} / ${page.total}`;
            status.textContent = [page.total ? t('modelComboRange', { range }) : t('modelComboEmpty'),
                page.skipped ? t('modelComboSkipped', { count: page.skipped }) : ''].filter(Boolean).join(' · ');
            nav.hidden = page.total <= 12;
            previous.disabled = offset === 0;
            next.disabled = offset + page.matches.length >= page.total;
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
            request?.abort();
            list.replaceChildren();
            nav.hidden = true;
        }
    };
    return section;
}

/**
 * The combos' windows over the page: the frame they stand in, and the model picker, the same for every kind of combo:
 * the models of a slot's folders with their covers, searched by name and filed by base model (model_bases.js). At most
 * SHOWN are drawn; the search finds the rest.
 */

import { translate as t } from './locales.js';
import { baseFamily, countBases, inFamily } from './model_bases.js';
import { fillCover, ingredientName, modelPath, samePath, shortType } from './ui_combo_recipe.js';
import { button, el } from './ui_dom.js';

const SHOWN = 120;

/** An overlay with `dialog` in it; Esc or a click beside it closes it, however it closes `onClose` hears it. Returns close(). */
export function overlay(dialog, onClose) {
    const back = el('div', 'anomalous-dialog-overlay');
    back.append(dialog);
    const close = () => {
        back.remove();
        document.removeEventListener('keydown', onKey, true);
        onClose?.();
    };
    const onKey = (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
    };
    back.onclick = (event) => { if (event.target === back) close(); };
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    return close;
}

/** The models of a folder type, from every models folder of that type. */
async function modelsOf(folder) {
    try {
        const response = await fetch('/anomalous/type_models?' + new URLSearchParams({ type: folder, all_roots: '1' }));
        return (await response.json()).models || [];
    } catch {
        return [];
    }
}

/**
 * Picks a model of `folders`. `current` is the path of the one there now, `base` the base model to begin with when it
 * has none. Resolves the model, or null. With `has(model)` and `toggle(model)` several are put in and taken out, each
 * at once, until the window is closed (it resolves null).
 */
export function pickComboModel({ title, folders, current = '', base = '', has = null, toggle = null }) {
    return new Promise((resolve) => {
        const dialog = el('div', 'anomalous-structure-dialog is-picker');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', title);
        const search = el('input', 'anomalous-structure-search');
        search.type = 'search';
        search.placeholder = t('comboPickSearch');
        search.setAttribute('aria-label', search.placeholder);
        const bases = el('div', 'anomalous-structure-bases');
        const grid = el('div', 'anomalous-structure-models');
        grid.append(el('p', 'anomalous-structure-note', t('loading')));
        const head = el('div', 'anomalous-structure-picker-head');
        head.append(el('h3', 'anomalous-structure-title', title));
        if (toggle) head.append(button('anomalous-node-btn is-main', t('comboPickDone'), () => finish(null)));
        dialog.append(head, search, bases, grid);
        let done = false;
        const finish = (value) => {
            if (done) return;
            done = true;
            close();
            resolve(value);
        };
        const close = overlay(dialog, () => finish(null));
        Promise.all(folders.map(modelsOf)).then((lists) => {
            if (done) return;
            const models = lists.flat();
            const known = countBases(models);
            const wanted = baseFamily(models.find(model => samePath(modelPath(model), current)) || { metadata: { baseModel: base } });
            let family = wanted && known.some(([name]) => name === wanted) ? wanted : null;
            const card = (model) => {
                const picked = has ? has(model) : samePath(modelPath(model), current);
                const item = button(`anomalous-structure-model${picked ? ' is-current' : ''}`, '', () => {
                    if (!toggle) return finish(model);
                    toggle(model);
                    const at = [...grid.children].indexOf(item);
                    draw();
                    grid.children[at]?.focus({ preventScroll: true }); // drawn anew: the keyboard stays where it was
                });
                if (has) item.setAttribute('aria-pressed', String(picked));
                const thumb = el('div', 'amb-combo-thumb');
                fillCover(thumb, model.preview_url, null, shortType(model.type));
                item.append(thumb, ingredientName(modelPath(model), model.type, model.metadata, 'anomalous-structure-model-name'));
                if (has && picked) item.append(el('span', 'anomalous-structure-model-in', t('comboPickIn')));
                // Base model and folder: two files of one name in different folders are told apart.
                const folder = String(model.subfolder || '').replace(/^\/+|\/+$/g, '');
                const facts = [String(model.metadata?.baseModel || '').trim(), folder].filter(Boolean).join(' · ');
                if (facts) item.append(el('span', 'anomalous-structure-model-base', facts));
                item.title = modelPath(model);
                return item;
            };
            const draw = () => {
                bases.hidden = known.length < 2;
                bases.replaceChildren(...[[null], ...known].map(([name]) => button(`anomalous-structure-base${name === family ? ' is-active' : ''}`,
                    name === null ? t('comboPickAllBases') : name || t('notebookUnlabeledBase'), () => {
                        family = name;
                        draw();
                    })));
                const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
                const found = models.filter(model => inFamily(model, family)
                    && words.every(word => `${model.filename} ${model.metadata?.custom_name || ''} ${model.metadata?.name || ''}`.toLowerCase().includes(word)));
                grid.replaceChildren(...found.slice(0, SHOWN).map(card));
                if (!found.length) grid.append(el('p', 'anomalous-structure-note', t(models.length ? 'comboPickNoMatch' : 'comboPickNone')));
                if (found.length > SHOWN) grid.append(el('p', 'anomalous-structure-note', t('comboPickMore', { count: found.length - SHOWN })));
            };
            search.oninput = draw;
            draw();
            search.focus();
        });
    });
}

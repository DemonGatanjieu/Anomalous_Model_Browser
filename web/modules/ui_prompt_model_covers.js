/**
 * The covers of the canvas's models in Prompt Studio: a model's cover small (its picture, else the first letter of
 * its name), beside its packs and on their frames in a prompt box, and the row of them all that stands for the packs
 * where the studio is narrow (ui_prompt_materials.js). In the row each cover says without being opened whether the
 * prompt has the model's words: ticked in green with the names of the packs that are in, a pack that lacks words, not
 * in, no pack, or words left of a model that does nothing now; nothing where the prompt is not written in one place.
 */

import { translate as t } from './locales.js';
import { isWhole } from './prompt_model_words.js';
import { el } from './ui_dom.js';
import { mountCover } from './ui_model_cover.js';

const STATE_KEYS = { out: 'promptCoverOut', none: 'promptCoverNone', left: 'promptCoverLeft' };

/** What there is to say of a model under its name. */
function saidOf({ state, packs }) {
    const whole = packs.filter(isWhole);
    if (state === 'unread') return '';
    if (state === 'in') return whole.length > 1 ? t('promptCoverMany', { count: whole.length }) : whole[0].label;
    return state === 'short' ? t('promptPackShort', { count: packs[0].missing.length }) : t(STATE_KEYS[state]);
}

/** `url` in a small box, the first letter of `title` when there is none or it does not load. */
export function smallCover(url, title) {
    const box = el('span', 'anomalous-ps-cover');
    box.dataset.cover = url || '';
    box.setAttribute('aria-hidden', 'true');
    mountCover(box, url, { hoverTarget: null, fallback: () => box.replaceChildren(el('span', 'anomalous-ps-cover-letter', [...title][0] || '·')) });
    return box;
}

/**
 * The row. `onPick(key)` hears a cover pressed. Returns { element, show(models), pick(key) }: `show` takes
 * [{ key, title, short (its name without the version, which the packs' head has), cover, state, packs }] (state: 'in',
 * 'short', 'out', 'none', 'left' or 'unread'; `packs`: those in the prompt), a cover already there kept as it is; `pick` marks
 * the one opened ('' for none).
 */
export function createModelCovers({ onPick }) {
    const element = el('div', 'anomalous-ps-covers');
    const nodes = new Map(); // key → { node, note, cover, title }
    let picked = '';
    let drawn = null; // the nodes in the row, in order

    function add(model) {
        const node = el('button', 'anomalous-ps-covers-model');
        node.type = 'button';
        node.onclick = () => onPick(model.key);
        const note = el('span', 'anomalous-ps-covers-note');
        const label = el('span', 'anomalous-ps-covers-label');
        label.append(el('span', 'anomalous-ps-covers-name', model.short), note);
        node.append(smallCover(model.cover, model.title), label);
        return { node, note, cover: model.cover, title: model.title };
    }

    const mark = () => { for (const [key, { node }] of nodes) node.setAttribute('aria-expanded', String(key === picked)); };

    return {
        element,
        show(models) {
            for (const [key, { cover, title }] of [...nodes]) {
                if (!models.some(model => model.key === key && model.cover === cover && model.title === title)) nodes.delete(key);
            }
            for (const model of models) {
                if (!nodes.has(model.key)) nodes.set(model.key, add(model));
                const { node, note } = nodes.get(model.key);
                const said = saidOf(model);
                node.dataset.state = model.state;
                node.title = [model.title, said, ...(model.packs.length > 1 ? model.packs.map(pack => pack.label) : [])].join('\n');
                node.setAttribute('aria-label', [model.title, said].filter(Boolean).join(' · '));
                note.textContent = said;
            }
            const row = models.map(model => nodes.get(model.key).node);
            if (!drawn || row.length !== drawn.length || row.some((node, index) => node !== drawn[index])) {
                element.replaceChildren(...(row.length ? row : [el('p', 'anomalous-ps-cards-empty', t('promptWordsNoModel'))]));
                element.style.setProperty('--covers', row.length);
                drawn = row;
            }
            mark();
        },
        pick(key) {
            picked = key;
            mark();
        },
    };
}

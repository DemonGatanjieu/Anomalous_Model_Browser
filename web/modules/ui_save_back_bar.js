/**
 * The bar that comes up once a saved workflow is changed, on the canvas (ui_canvas_save_back.js) and on the
 * workflow's page alike: which workflow, how many places were changed and what they are, and what to do with it.
 * A press on the places opens the list over it: each change with a button that takes back only that one, and,
 * where other nodes still use a model swapped out, one that swaps it there too. It only draws.
 */

import { translate as t } from './locales.js';
import { button, el } from './ui_dom.js';
import { indexedModel, valueLabel } from './model_names.js';
import { paintChange } from './ui_preset_cards.js';

const NAMED = 3; // the changes named on the bar itself
const HAS_NAME = ['size', 'model', 'value', 'text'];

/** A change in one word, for the bar: "步数", "底模". */
export const wordOf = change => (HAS_NAME.includes(change.kind) ? change.label || t('saveBackStrength') : t(`saveBackKind_${change.kind}`));

/** "改了 2 处：底模、步数". */
export function changesInWords(changes) {
    const words = [...new Set(changes.map(wordOf))];
    const named = words.slice(0, NAMED).join(t('listSeparator'));
    return t(words.length > NAMED ? 'saveBackChangedMore' : 'saveBackChanged', { count: changes.length, what: named });
}

/**
 * Whether the model a change took out may still be wanted, as a question; '' when it is no question: more than
 * models was changed, it is not on this computer (`index`: model_names.js), or no picture was made with it (`made`).
 */
export function keepQuestion({ changes }, index, made) {
    const swapped = changes.length && changes.every(change => change.kind === 'model' && change.from && change.to) ? changes[0].from : '';
    return swapped && made && indexedModel(index, swapped) ? t('saveBackKeepAsk', { name: valueLabel(index, swapped) }) : '';
}

/** The two ways to save, named as the answers when `ask` (keepQuestion) is asked; `fresh`: into a card that is still to be made (comfy_card.js). */
export const savingWays = ({ ask, preset, name, back, more, fresh = false }) => [
    { label: t(fresh ? 'comfyFlowKeep' : ask ? 'saveBackSwapOnly' : 'saveBack'), title: t(fresh ? 'comfySaveHint' : preset ? 'saveBackPresetHint' : 'saveBackHint', { name }), run: back, main: true },
    { label: t(ask ? 'saveBackKeepBoth' : 'saveBackMore'), title: t('saveBackMoreHint'), run: more },
];

function listOf({ found, elsewhere, undo, swapThere }) {
    const list = el('ul', 'anomalous-saveback-list');
    for (const change of found.changes) {
        const row = el('li', 'anomalous-saveback-change');
        const said = el('div', 'anomalous-saveback-said');
        paintChange(said, change, { words: true });
        row.append(said);
        const others = elsewhere(change);
        if (others) {
            const more = el('div', 'anomalous-saveback-others', t('saveBackElsewhere', { count: others }));
            more.append(button('anomalous-saveback-btn', t('saveBackSwapThere'), () => swapThere(change)));
            row.append(more);
        }
        if (found.places.has(change)) row.append(button('anomalous-saveback-btn anomalous-saveback-undo', t('saveBackUndoOne'), () => undo(change)));
        else row.append(el('span', 'anomalous-saveback-hint', t('saveBackUndoNodes')));
        list.append(row);
    }
    return list;
}

/**
 * Draws the bar into `box`. `name`: the workflow, its preset after it; `found`: save_back_changes.js wholeChanges;
 * `elsewhere(change)`: how many other nodes still use the model it took out; `undo(change)`, `swapThere(change)`;
 * `ask`: a question the first two actions answer; `problem`: why something just tried did not work. `open`: the list shows, `toggle()`; `busy`: a save is on its way; `actions`: [{ label, title, run, main }].
 * `fold()`: puts it away as a handle, where it can be.
 */
export function drawSaveBackBar(box, { name, found, open, toggle, busy, actions, fold, ask = '', problem = '', ...list }) {
    const row = el('div', 'anomalous-saveback-row');
    const what = button('anomalous-saveback-what', null, toggle, t(open ? 'saveBackCloseList' : 'saveBackOpenList'));
    what.setAttribute('aria-expanded', String(open));
    what.append(el('strong', '', name), el('span', 'anomalous-saveback-count', changesInWords(found.changes)), el('span', 'anomalous-saveback-mark', open ? '▾' : '▸'));
    row.append(what);
    if (ask) row.append(el('span', 'anomalous-saveback-ask', ask));
    const buttons = el('div', 'anomalous-saveback-actions');
    for (const { label, title, run, main } of actions) {
        const act = button(`anomalous-saveback-btn${main ? ' is-main' : ''}`, label, run, title);
        act.disabled = busy;
        buttons.append(act);
    }
    if (fold) buttons.append(button('anomalous-saveback-btn is-fold', '⌄', fold, t('saveBackFold')));
    row.append(buttons);
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', t('saveBackTitle'));
    box.replaceChildren(...(open ? [listOf({ found, ...list })] : []), row, ...(problem ? [el('p', 'anomalous-saveback-problem', problem)] : []));
    box.onkeydown = (event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        toggle();
    };
}

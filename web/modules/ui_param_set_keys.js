/**
 * Presets (预设) at a glance. A recipe card says how many presets it has, and its chip opens the
 * recipe on its first one. Each workflow's values are read once and kept while its data lives
 * (wholeParams), for all that compares presets.
 */

import { translate as t } from './locales.js';
import { readDetached } from './detached_graph.js';
import { readWhole } from './save_back_changes.js';
import { el } from './ui_dom.js';

const read = new WeakMap(); // workflow object → readWhole

/** A workflow's values, those inside its subgraphs too, as readWhole reads them, read once per workflow object. */
export function wholeParams(workflow) {
    if (!read.has(workflow)) read.set(workflow, readDetached(workflow, readWhole));
    return read.get(workflow);
}

/** The values of its own nodes alone. */
export const workflowParams = workflow => wholeParams(workflow).root;

/** { recipe filename → its sets' value signatures }, read once per list drawn; {} when it cannot be read. */
export function fetchParameterSetSignatures() {
    return fetch('/anomalous/parameters/signatures', { cache: 'no-store' })
        .then(response => (response.ok ? response.json() : {}))
        .then(data => (data && typeof data.sets === 'object' && data.sets) || {})
        .catch(() => ({}));
}

/**
 * The recipe card's 参数方案 N chip, once the signatures are here: N counts the sets whose values
 * differ from the recipe's (saving a recipe keeps a set of its own values too). It opens the
 * recipe on its first set.
 */
export function showParameterSetCount(owner, card, recipe, signatures) {
    signatures.then((map) => {
        const own = recipe?.data?.parameter_signature?.value;
        const sets = Array.isArray(map[recipe?.filename]) ? map[recipe.filename] : [];
        const count = sets.filter(signature => !own || signature !== own).length;
        const line = card.querySelector('.anomalous-wf-extras');
        if (!count || !line) return;
        const chip = el('button', 'anomalous-recipe-set-chip', `▤ ${count}`);
        chip.type = 'button';
        chip.title = `${t('paramSetCount', { count })} · ${t('paramSetCountHint')}`;
        chip.setAttribute('aria-label', chip.title);
        chip.onclick = (event) => {
            event.stopPropagation();
            owner.recipeReturnState = { activeTab: 'set', firstSet: true };
            card.click();
        };
        line.append(chip);
    });
}

/** A new set's name: the recipe's name and the first number from 2 no set of it has yet (`Name 2`). */
export function nextSetName(recipe, notebooks) {
    const base = String(recipe?.name || t('recipeUntitled')).trim();
    const taken = new Set((notebooks || []).map(notebook => String(notebook?.name || '').trim()));
    for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

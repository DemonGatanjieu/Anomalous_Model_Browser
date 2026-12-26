/** Compact parameter values and shared DOM helpers for Current node. */

import { translate as t } from './locales.js';
import { isModelFilePath } from './node_material_actions.js';
import { valueLabel, versionChange } from './model_names.js';

import { parameterLabel } from './node_parameter_sets.js';
import { promptTagsOf, tagKey } from './prompt_tags.js';
import { el } from './ui_dom.js';

const ICONS = {
    model: '<path d="m12 3 9 5v9l-9 5-9-5V8zm-9 5 9 5 9-5m-9 5v9"/>',
    parameters: '<path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
    warning: '<path d="m12 3 10 17H2zM12 9v5m0 2v.5"/>',
    version: '<path d="M4 4h8l9 9-8 8-9-9z"/><circle cx="8" cy="8" r="1"/>',
    same: '<path d="m4 12 5 5L20 6"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.5l3 2"/>',
};

export function icon(name) {
    const span = el('span', 'anomalous-node-param-icon');
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`; // static markup only
    return span;
}

const brief = (value) => {
    const text = typeof value === 'string' ? value.replace(/\s+/g, ' ') : JSON.stringify(value) ?? '';
    return text.length > 48 ? `${text.slice(0, 47)}…` : text;
};

/** A value as shown: a model file by its name and version (model_names.js, `models` its index), the rest in brief. */
export const shown = (models, value) => (isModelFilePath(value) ? valueLabel(models, value) : brief(value));

/** "A → B" for a row; one model in two versions as "Name: v1 → v2". */
export function rowChangeText(models, row, from = 'from', to = 'to') {
    const versions = versionChange(models, row[from], row[to]);
    return versions ? t('modelVersionChange', versions) : `${shown(models, row[from])} → ${shown(models, row[to])}`;
}

export const historyChangeText = (models, change, from, to) =>
    `${parameterLabel(change.label)} ${rowChangeText(models, change, from, to)}`;

/** A saved prompt from its first words the node's text lacks on; those the text has as well are faint. `label`: its box, where there are several. */
function promptRow({ from, to }, label) {
    const now = new Set(promptTagsOf(from).map(tagKey));
    const tags = promptTagsOf(to);
    const first = Math.max(0, tags.findIndex(tag => !now.has(tagKey(tag))));
    const line = el('p', 'anomalous-node-param-text');
    if (label) line.append(el('span', 'anomalous-node-param-label', `${label} `));
    if (first) line.append('… ');
    tags.slice(first).forEach((tag, index, shownTags) => line.append(
        el('span', now.has(tagKey(tag)) ? 'is-same' : '', index < shownTags.length - 1 ? `${tag}, ` : tag)));
    line.title = String(to);
    return line;
}

/** A model uses the whole row. Each name stays intact at sidebar widths. `texts`: the indexes of the prompt boxes. */
export function parameterRow(row, models, texts = null) {
    if (row.status === 'change' && texts?.has(row.index)) return promptRow(row, texts.size > 1 ? parameterLabel(row.label) : '');
    const line = el('div', `anomalous-node-param-row is-${row.status}`);
    line.title = `${row.label}: ${row.from} → ${row.to}`;
    if (row.status === 'model') {
        const versions = versionChange(models, row.from, row.to);
        if (versions) {
            line.append(el('span', 'anomalous-node-param-model-name', versions.name),
                el('span', '', t('currentNodeVersions', versions)));
        } else {
            line.append(el('span', 'anomalous-node-param-model-from', shown(models, row.from)),
                el('span', 'anomalous-node-param-model-to', `→ ${shown(models, row.to)}`));
        }
    } else {
        const value = row.status === 'same' ? shown(models, row.to) : row.status === 'seed'
            ? `${shown(models, row.from)} · ${t('currentNodeKeepSeed')}` : rowChangeText(models, row);
        line.append(el('span', 'anomalous-node-param-label', parameterLabel(row.label)), el('span', '', value));
    }
    return line;
}

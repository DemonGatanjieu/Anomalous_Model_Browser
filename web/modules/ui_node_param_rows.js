/** Compact parameter values and shared DOM helpers for Current node. */

import { translate as t } from './locales.js';
import { isModelFilePath } from './node_material_actions.js';
import { valueLabel, versionChange } from './model_names.js';

import { parameterLabel } from './node_parameter_sets.js';

const ICONS = {
    workflow: '<rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/><path d="M6.5 10v4a3 3 0 0 0 3 3H14"/>',
    combo: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
    picture: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/>',
    saved: '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.5l3 2"/>',
};

export function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

export function button(className, label, onClick) {
    const node = el('button', className, label);
    node.type = 'button';
    node.onclick = onClick;
    return node;
}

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

/** A model uses the whole row. Each name stays intact at sidebar widths. */
export function parameterRow(row, models) {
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

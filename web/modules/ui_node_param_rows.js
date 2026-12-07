/**
 * How Current node draws one value of a saved set against the node's (ui_node_parameters.js lays out
 * the cards): the sign in front (● it would change, = the same, a lock it differs but stays), a change as
 * two bars or old → new, the same or a seed dim on one line, and a value that stays — another model, a
 * choice this computer lacks — on two lines, "Now" and "This set", the words that differ marked
 * (model_names.js markDiff) and, for two models, whether it is one model in another version, two models on
 * one base model, or on two. A model file this computer has can be put in from its row. Also the small
 * DOM helpers the panel shares.
 */

import { translate as t } from './locales.js';
import { isModelFilePath } from './node_material_actions.js';
import { markDiff, modelRelation, valueLabel, versionChange } from './model_names.js';

export const KEEP_KEYS = { seed: 'currentNodeKeepSeed', model: 'currentNodeKeepModel', missing: 'currentNodeKeepMissing' };
const MARK_KEYS = { diff: 'currentNodeMarkDiff', same: 'currentNodeMarkSame', kept: 'currentNodeMarkKept' };
const ICONS = {
    workflow: '<rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/><path d="M6.5 10v4a3 3 0 0 0 3 3H14"/>',
    combo: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
    picture: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-9 9"/>',
    saved: '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>',
    lock: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"/>',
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

export const brief = (value) => {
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

/** The sign in front of a value: ● it would change, = it is the same, a lock it differs but stays. */
export function mark(status) {
    const kind = status === 'change' ? 'diff' : status === 'same' ? 'same' : 'kept';
    const sign = kind === 'kept' ? icon('lock') : el('span', '', kind === 'diff' ? '●' : '=');
    sign.classList.add('anomalous-node-param-mark', `is-${kind}`);
    sign.setAttribute('role', 'img');
    sign.removeAttribute('aria-hidden');
    sign.setAttribute('aria-label', t(MARK_KEYS[kind]));
    sign.title = t(MARK_KEYS[kind]);
    return sign;
}

/** A value the entry would change: numbers as two bars (now, then), other values as old → new. */
export function changeRow(row) {
    const line = el('div', 'anomalous-node-param-row is-change');
    line.title = `${row.label}: ${typeof row.to === 'string' ? row.to : JSON.stringify(row.to)}`;
    line.append(mark(row.status), el('span', 'anomalous-node-param-label', row.label));
    const numbers = typeof row.from === 'number' && typeof row.to === 'number' && Number.isFinite(row.from) && Number.isFinite(row.to);
    if (numbers) {
        const largest = Math.max(Math.abs(row.from), Math.abs(row.to)) || 1;
        const bars = el('span', 'anomalous-node-param-bars');
        for (const [value, kind] of [[row.from, 'is-now'], [row.to, 'is-then']]) {
            const bar = el('span', `anomalous-node-param-bar ${kind}`);
            bar.style.width = `${Math.max(3, (Math.abs(value) / largest) * 100)}%`; // the value's share of the larger one
            bars.append(bar);
        }
        const values = el('span', 'anomalous-node-param-nums');
        values.append(el('span', 'is-now', brief(row.from)), el('span', '', ' → '), el('strong', '', brief(row.to)),
            el('span', 'anomalous-node-param-trend', row.to > row.from ? '↑' : '↓'));
        line.append(bars, values);
    } else {
        const values = el('span', 'anomalous-node-param-swap');
        values.append(el('span', 'anomalous-node-param-pill is-now', brief(row.from)), el('span', '', '→'), el('span', 'anomalous-node-param-pill is-then', brief(row.to)));
        line.append(values);
    }
    return line;
}

/** Text in parts, [{ text, differs }], the differing ones marked. */
function marked(parts) {
    const span = el('span', 'anomalous-node-param-stay-name');
    for (const part of parts) span.append(part.differs ? el('mark', 'anomalous-node-param-diff', part.text) : document.createTextNode(part.text));
    return span;
}

/** What one model is to the other, as a chip: another version, the same base model, or another one. */
function relationChip(relation) {
    if (relation.kind === 'version') return el('span', 'anomalous-node-param-relation is-version', t('currentNodeOnlyVersion'));
    if (relation.kind === 'sameBase') return el('span', 'anomalous-node-param-relation is-same', t('currentNodeSameBase', { base: relation.to }));
    if (relation.kind === 'otherBase') return el('span', 'anomalous-node-param-relation is-other', t('currentNodeOtherBase', relation));
    return null;
}

/**
 * A value that differs but stays, another model or a choice this computer lacks: never folded away, on two
 * lines (now, this set's) with the differing words marked and what the two models are to each other; then
 * why it stays, or, for a model this computer has, `swap` (a press that puts it in).
 */
export function stayRow(row, models, swap = null) {
    const line = el('div', 'anomalous-node-param-row is-stays');
    line.title = `${row.label}: ${row.from} → ${row.to}`;
    line.append(mark(row.status), el('span', 'anomalous-node-param-label', row.label));
    const body = el('div', 'anomalous-node-param-stay');
    const [now, then] = markDiff(shown(models, row.from), shown(models, row.to));
    const chip = row.status === 'model' ? relationChip(modelRelation(models, row.from, row.to)) : null;
    for (const [key, parts, extra] of [['currentNodeNowLabel', now, null], ['currentNodeSetLabel', then, chip]]) {
        const pair = el('div', 'anomalous-node-param-stay-line');
        pair.append(el('span', 'anomalous-node-param-stay-key', t(key)), marked(parts));
        if (extra) pair.append(extra);
        body.append(pair);
    }
    body.append(swap ? button('anomalous-node-param-link', t('currentNodeSwapModel'), swap) : el('span', 'anomalous-node-param-why', t(KEEP_KEYS[row.status])));
    line.append(body);
    return line;
}

/** A value that stays (a seed, with why) or is the same already: dim, on one line. */
export function quietRow(row, models) {
    const line = el('div', `anomalous-node-param-row is-${row.status === 'same' ? 'same' : 'kept'}`);
    line.append(mark(row.status), el('span', 'anomalous-node-param-label', row.label),
        el('span', 'anomalous-node-param-quiet', row.status === 'same' ? shown(models, row.to) : `${shown(models, row.to)} · ${t(KEEP_KEYS[row.status])}`));
    line.title = `${row.label}: ${typeof row.to === 'string' ? row.to : JSON.stringify(row.to)}`;
    return line;
}

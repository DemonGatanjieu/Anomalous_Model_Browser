/**
 * What each frame of a job sheet is called in words (ui_job_sheet.js, ui_job_sheet_results.js): what it has unlike
 * the others. Of its words the parts (between commas and lines) that not every frame has, then its settings by
 * their plain names (widget_labels.js), a model as AMB calls it (model_names.js). A frame like all the others has
 * no name of its own (''), one that changes nothing while others do is the canvas as it is. No DOM.
 */

import { modelIndex, valueLabel } from './model_names.js';
import { shownValue } from './param_compare.js';
import { widgetLabel } from './widget_labels.js';
import { isModelFile } from './workflow_stages.js';
import { translate as t } from './locales.js';

const OWN_WORDS = ['label', 'prompt', 'negative'];

let models = null; // model_names.js modelIndex, once a sheet that sets a model asked for it
let asked = false;

export const short = (text, most) => (text.length > most ? `${text.slice(0, most)}…` : text);

/** What `row` sets, by place: { name, node ('' for a setting given by its name alone), value, words }. */
function fieldsOf(row) {
    const fields = new Map();
    const add = (name, node, value) => fields.set(`${node} ${name}`, { name, node, value,
        words: typeof value === 'string' && !isModelFile(value) && (OWN_WORDS.includes(name) || name === 'text' || !widgetLabel(name)) });
    for (const name of OWN_WORDS) if (row[name]) add(name, '', row[name]);
    for (const [key, value] of Object.entries(row.values || {})) {
        if (value && typeof value === 'object') for (const [name, item] of Object.entries(value)) add(name, key, item);
        else add(key, '', value);
    }
    return fields;
}

const partsOf = text => text.split(/[,，;；。\n]+/).map(part => part.trim()).filter(Boolean);

/** The parts every one of `all` (fieldsOf) has in the words at `place`. */
function sharedParts(all, place) {
    const [first, ...others] = all.map(fields => new Set(partsOf(String(fields.get(place)?.value || ''))));
    return new Set([...first].filter(part => others.every(parts => parts.has(part))));
}

/** `fields` in words; `shared(place)`: the parts of the words there that are not this frame's own. */
function named(fields, shared) {
    const [place, said] = [...fields].find(([, field]) => field.words) || []; // the label, else the prompt, else the first box's words
    const others = said && shared(place);
    const words = said ? partsOf(said.value).filter(part => !others.has(part)).join(', ') || said.value : '';
    const settings = [...fields.values()].filter(field => !field.words);
    const twice = field => settings.some(other => other !== field && other.name === field.name);
    return [words, ...settings.map((field) => {
        const label = widgetLabel(field.name) || field.name;
        return `${twice(field) ? `#${field.node} ` : ''}${label} ${isModelFile(field.value) ? valueLabel(models, field.value) : shownValue(field.value)}`;
    })].filter(Boolean).join(' · ');
}

/** Everything `row` sets, in words; the canvas as it is when it sets nothing. */
export function rowName(row) {
    return named(fieldsOf(row), () => new Set()) || t('jobSheetAsIs');
}

/** The name of each of `rows`: what it has unlike the others ('' when all are alike). */
export function frameNames(rows) {
    if (rows.length === 1) return [rows[0].label || rows[0].prompt || rows[0].values ? rowName(rows[0]) : ''];
    const all = rows.map(fieldsOf);
    const alike = new Set([...all[0]].filter(([place, { value }]) => all.every(fields => fields.get(place)?.value === value)).map(([place]) => place));
    const own = all.map(fields => new Map([...fields].filter(([place]) => !alike.has(place))));
    if (!own.some(fields => fields.size)) return rows.map(() => '');
    const known = new Map();
    const shared = (place) => {
        if (!known.has(place)) known.set(place, sharedParts(all, place));
        return known.get(place);
    };
    return own.map(fields => named(fields, shared) || t('jobSheetAsIs'));
}

/** Reads what AMB calls the models `rows` set, when they set any; `then` once known (till then, their file names). */
export function readModelNames(rows, then) {
    if (asked || !rows.some(row => [...fieldsOf(row).values()].some(field => isModelFile(field.value)))) return;
    asked = true;
    modelIndex().then((found) => { models = found; then(); }).catch(() => { asked = false; });
}

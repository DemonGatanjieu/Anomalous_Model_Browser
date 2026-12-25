/**
 * The presets of a workflow's details (ui_recipe_detail.js), the same row on 阅读 and 参数: the workflow's
 * own values, then each saved preset unlike them, newest first, each a card with the newest picture made
 * with its values, its name and what it sets otherwise in words (preset_changes.js). A press shows the page
 * by it: the pictures, the models and every value; one changed on the page and not saved says so. On 参数 the canvas is saved as
 * one beside the heading. The pictures are looked up
 * once (/anomalous/parameter_pictures, one pass over the recent outputs), kept on ctx. The changes in full
 * (appendChanges) are painted for the versions too (ui_recipe_versions.js).
 */

import { translate as t } from './locales.js';
import { appendText, button, dateText } from './ui_recipe_detail_dom.js';
import { listedSets, saveCanvasAsSet } from './ui_recipe_sets.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { recipeCoverUrl } from './ui_recipe_cards.js';
import { previewIsVideo } from './ui_recipe_media.js';
import { renderStaleBar } from './ui_preset_stale.js';
import { paintModelName } from './ui_model_name_switch.js';
import { wholeParams } from './ui_param_set_keys.js';
import { filesBetween } from './preset_changes.js';
import { valueChanges } from './save_back_changes.js';
import { textDifference } from './param_compare.js';
import { paramLabel, shownValue } from './reading_view.js';
import { shownFlow } from './ui_recipe_flow.js';
import { shortName } from './recipe_flow.js';
import { pageValues } from './page_edits.js';

const MAX_ASKED = 64; // signatures the server takes at once
const SHOWN = 8; // changes shown in full before "N more"
const SHOWN_NODES = 4;
const SHOWN_WORDS = 160; // of each side of a changed text
export const signatureOf = data => data?.parameter_signature?.value || '';
/** What tells the model files of the cards (presets, versions) `was` and `now` apart, by what the page has read. */
export const filesOf = (ctx, was, now) => filesBetween(was, now, [ctx.recipe, ...(ctx.versions?.data.values() || [])], ctx.modelIndex);

/** What preset `notebook` sets unlike the workflow's own values, in words' order; null when they cannot be compared. */
export function presetChanges(ctx, notebook) {
    const workflow = notebook?.data?.workflow;
    if (!workflow || !ctx.recipe.workflow) return null;
    try {
        const { flow } = shownFlow(ctx, notebook);
        return valueChanges(wholeParams(ctx.recipe.workflow), wholeParams(workflow), { labelOf: (node, widget) => paramLabel(flow, node.id, widget), files: filesOf(ctx, ctx.recipe, notebook.data) });
    } catch (error) {
        console.warn('[AMB] Preset not compared with its workflow.', error);
        return null;
    }
}

const named = (parent, file, className) => paintModelName(appendText(parent, 'span', file ? shortName(file) : '—', className), file);

/** What a change is of: a model by AMB's name, a switched node, or the value's plain name. */
function paintSubject(parent, change) {
    if (change.kind === 'switch') {
        const words = t(change.on ? 'presetChangeOn' : 'presetChangeOff', { name: change.label || shortName(change.file) });
        appendText(parent, 'span', words, 'anomalous-wfd-change-now').title = change.file || '';
    } else if (change.kind === 'text') appendText(parent, 'span', t('presetChangeText', { name: change.label }), 'anomalous-wfd-change-now');
    else if (change.file) named(parent, change.file, 'anomalous-wfd-change-label');
    else appendText(parent, 'span', change.label, 'anomalous-wfd-change-label');
}

/** The words taken out, struck, and the new ones; of a text that is no list of tags, the part that differs in its place. */
function paintWords(item, { was, now }) {
    const diff = textDifference(was, now);
    const cut = text => (text.length > SHOWN_WORDS ? `${text.slice(0, SHOWN_WORDS)}…` : text);
    const [out, put] = diff.tags ? [diff.onlyA.join(', '), diff.onlyB.join(', ')] : [diff.aPart, diff.bPart];
    if (diff.before && !diff.tags) appendText(item, 'span', diff.before, 'anomalous-wfd-change-label');
    if (out) appendText(item, 'span', cut(out), 'anomalous-wfd-flow-was').title = out;
    if (put) appendText(item, 'span', cut(put), 'anomalous-wfd-change-now').title = put;
    if (diff.after && !diff.tags) appendText(item, 'span', diff.after, 'anomalous-wfd-change-label');
}

/** The nodes put in or taken out, a loader by its model. */
function paintNodes(item, { kind, nodes }) {
    appendText(item, 'span', t(kind === 'added' ? 'versionAdded' : 'versionRemoved'), 'anomalous-wfd-change-label');
    for (const node of nodes.slice(0, SHOWN_NODES)) {
        if (node.file) named(item, node.file, 'anomalous-wfd-change-now');
        else appendText(item, 'span', node.label, 'anomalous-wfd-change-now');
    }
    if (nodes.length > SHOWN_NODES) appendText(item, 'span', t('versionMoreNodes', { count: nodes.length }), 'anomalous-wfd-change-label').title = nodes.map(node => node.label).join('\n');
}

/** The words of a file that only moved or was renamed, and where the hashes known say it is the same model. */
const PLACE_WORDS = { spelling: ['versionPlaceSpelling', 'versionPlaceSpelling'], folder: ['versionPlaceFolder', 'versionPlaceFolderSame'], name: ['versionPlaceLikely', 'versionPlaceName'] };

function paintPlace(item, { label, from, to, how, proven }) {
    if (label) appendText(item, 'span', label, 'anomalous-wfd-change-label');
    paintModelName(appendText(item, 'span', shortName(to), 'anomalous-wfd-change-model'), to, undefined, { other: from });
    appendText(item, 'span', t(PLACE_WORDS[how][Number(proven)]), 'anomalous-wfd-change-label').title = `${from}\n→ ${to}`;
}

/** One change in full: what, the workflow's own value struck, and the preset's; `words`: a changed text's too. */
export function paintChange(parent, change, { words = false } = {}) {
    const item = appendText(parent, 'span', '', 'anomalous-wfd-change');
    if (change.nodes) return paintNodes(item, change);
    if (change.kind === 'place') return paintPlace(item, change);
    if (change.kind === 'wiring') return appendText(item, 'span', t('versionRewired'), 'anomalous-wfd-change-now');
    if (change.kind === 'text' && words) {
        item.classList.add('is-words');
        appendText(item, 'span', change.label, 'anomalous-wfd-change-label');
        return paintWords(item, change);
    }
    paintSubject(item, change);
    if (change.kind === 'switch' || change.kind === 'text') return undefined;
    const model = change.kind === 'model';
    if (model) {
        named(item, change.from, 'anomalous-wfd-flow-was');
        named(item, change.to, 'anomalous-wfd-change-now');
    } else {
        appendText(item, 'span', change.from || '—', 'anomalous-wfd-flow-was');
        appendText(item, 'span', change.to || '—', 'anomalous-wfd-change-now');
    }
    return undefined;
}

/** All of `changes` in full with the changed words, the first ones and a button for the rest. */
export function appendChanges(parent, changes) {
    changes.slice(0, SHOWN).forEach(change => paintChange(parent, change, { words: true }));
    if (changes.length <= SHOWN) return;
    const more = button(parent, t('versionMoreChanges', { count: changes.length - SHOWN }), 'anomalous-wfd-changes-more');
    more.onclick = () => {
        more.remove();
        changes.slice(SHOWN).forEach(change => paintChange(parent, change, { words: true }));
    };
}

/** The changes a card has room for: a model put in place says enough without its strength. */
const cardChanges = changes => changes.filter(change => change.kind !== 'value' || !changes.some(item => item.kind === 'model' && item.to === change.file)).slice(0, 4);

/** A change on a card, only what it is now: "1344×768", "步数 12". */
export function paintShort(parent, change) {
    const item = appendText(parent, 'span', '', 'anomalous-wfd-preset-change');
    if (change.kind === 'size') item.textContent = change.to;
    else if (change.kind === 'model') named(item, change.to, '');
    else {
        paintSubject(item, change);
        if (change.kind === 'value') item.append(` ${change.to || '—'}`);
    }
}

/** The newest picture made with the values of each of `datas` (cards, presets, versions) as { signature: { count, newest } }; those not asked for yet are, and the page drawn again when heard. */
export function lookUpPictures(ctx, datas) {
    const known = ctx.pictures ||= { asked: new Set(), found: {}, waiting: 0 };
    const signatures = [...new Set(datas.map(signatureOf))].filter(signature => signature && !known.asked.has(signature)).slice(0, MAX_ASKED);
    if (!signatures.length) return known.found;
    signatures.forEach(signature => known.asked.add(signature));
    known.waiting += 1;
    fetch(`/anomalous/parameter_pictures?signatures=${signatures.join(',')}`, { cache: 'no-store' })
        .then(response => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
        .then(data => data.pictures || {})
        .catch((error) => {
            console.warn('Could not look up the pictures made with these values:', error);
            return {};
        })
        .then((pictures) => {
            known.waiting -= 1;
            Object.assign(known.found, pictures);
            if (Object.keys(pictures).length || ['versions', 'compare'].includes(ctx.view.kind)) ctx.rerender(); // the versions do without the column of pictures when none is found; 比一比 waits for the answer
        });
    return known.found;
}

/** The newest picture made with the values shown (preset or version `shown`'s, or the workflow's own), once looked up; or null. */
export const newestPicture = (ctx, shown) => ctx.pictures?.found[signatureOf(shown ? shown.data : ctx.recipe)]?.newest || null;

function presetCard(row, ctx, { file, name, title, picture, words, active, saved }) {
    const card = button(row, '', `anomalous-wfd-preset${active ? ' is-active' : ''}`);
    card.setAttribute('aria-pressed', String(active));
    card.title = title;
    const thumb = appendText(card, 'span', '', 'anomalous-wfd-preset-cover');
    if (picture) {
        const image = document.createElement('img');
        image.src = picture;
        image.alt = '';
        image.loading = 'lazy';
        thumb.append(image);
    }
    const body = appendText(card, 'span', '', 'anomalous-wfd-preset-body');
    appendText(body, 'strong', name, 'anomalous-wfd-preset-name');
    words(appendText(body, 'span', '', 'anomalous-wfd-preset-words'));
    if (pageValues(ctx, saved)?.draft) appendText(body, 'span', t('presetCardUnsaved'), 'anomalous-wfd-preset-unsaved');
    card.onclick = () => ctx.select('set', file);
}

/** The words under a preset's name; the first few changes, all of them in the tooltip. */
function changeWords(ctx, notebook) {
    const changes = presetChanges(ctx, notebook);
    if (!changes) return { title: '', paint: (parent) => { parent.textContent = dateText(notebook.timestamp); } };
    const sets = changes.filter(change => change.kind !== 'place'); // where a file lies is nothing the preset sets
    if (!sets.length) return { title: '', paint: (parent) => { parent.textContent = t('paramSetSame'); } };
    const plain = change => [change.label || shortName(change.file || ''), change.from && shownValue(change.from), change.to && `→ ${change.to}`].filter(Boolean).join(' ');
    return { title: changes.map(plain).join('\n'), paint: parent => cardChanges(sets).forEach(change => paintShort(parent, change)) };
}

/** Draws the row into `parent`; `add`: with the button that saves the canvas as a new one (参数). Without presets 阅读 has no row. */
export function renderPresetCards(parent, ctx, { add = false } = {}) {
    const { owner, recipe, parameterState, view } = ctx;
    const sets = listedSets(recipe, parameterState.notebooks);
    if (!add && !sets.length) return;
    const found = lookUpPictures(ctx, [recipe, ...sets.map(set => set.data)]);
    const pictureOf = data => (found[signatureOf(data)]?.newest ? outputThumbnailUrl(found[signatureOf(data)].newest) : '');
    const cover = recipeCoverUrl({ filename: owner.recipeDetailFilename, data: recipe });
    const box = appendText(parent, 'section', '', 'anomalous-wfd-presets');
    const head = appendText(box, 'div', '', 'anomalous-wfd-presets-head');
    appendText(head, 'h3', t('recipeParameterSnapshots'), 'anomalous-rv-heading');
    const row = appendText(box, 'div', '', 'anomalous-wfd-preset-row');
    const shows = file => view.filename === file;
    presetCard(row, ctx, {
        file: null, saved: null, name: t('workflowOwnValues'), title: t('workflowOwnValuesHint'), active: shows(null),
        picture: pictureOf(recipe) || (previewIsVideo(cover) ? '' : cover), words: (parent) => { parent.textContent = t('presetCardOwn'); },
    });
    for (const notebook of sets) {
        const { title, paint } = changeWords(ctx, notebook);
        const name = notebook.name || t('recipeParameterUntitled');
        presetCard(row, ctx, { file: notebook.filename, saved: notebook, name, title: [name, title].filter(Boolean).join('\n'), picture: pictureOf(notebook.data), words: paint, active: shows(notebook.filename) });
    }
    if (parameterState.status === 'error') appendText(box, 'p', t('recipeParameterLoadError'), 'anomalous-wfd-muted');
    if (add) {
        const make = button(head, `+ ${t('recipeParameterReadCurrent')}`, 'anomalous-rv-button');
        make.title = t('workflowPresetAddHint');
        make.onclick = () => saveCanvasAsSet(ctx);
    }
    renderStaleBar(box, ctx);
}

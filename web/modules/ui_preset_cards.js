/**
 * The presets of a workflow's details (ui_recipe_detail.js), the same row on 阅读 and 参数: the workflow's
 * own values, then each saved preset unlike them, newest first, each a card with the newest picture made
 * with its values, its name and what it sets otherwise in words (preset_changes.js). A press shows the page
 * by it: the pictures, the models and every value. On 参数 one is added beside the heading. The pictures are looked up
 * once per set of presets (/anomalous/parameter_pictures, one pass over the recent outputs), kept on ctx.
 */

import { translate as t } from './locales.js';
import { appendText, button, dateText } from './ui_recipe_detail_dom.js';
import { editNewSet, listedSets, saveCanvasAsSet } from './ui_recipe_sets.js';
import { outputThumbnailUrl } from './ui_recipe_gallery.js';
import { recipeCoverUrl } from './ui_recipe_cards.js';
import { previewIsVideo } from './ui_recipe_media.js';
import { openPopupMenu } from './ui_popup_menu.js';
import { renderStaleBar } from './ui_preset_stale.js';
import { paintModelName } from './ui_model_name_switch.js';
import { workflowParams } from './ui_param_set_keys.js';
import { changesBetween } from './preset_changes.js';
import { paramLabel, shownValue } from './reading_view.js';
import { shownFlow } from './ui_recipe_flow.js';
import { shortName } from './recipe_flow.js';

const MAX_ASKED = 64; // signatures the server takes at once
const signatureOf = data => data?.parameter_signature?.value || '';

/** What preset `notebook` sets unlike the workflow's own values, in words' order; null when they cannot be compared. */
export function presetChanges(ctx, notebook) {
    const workflow = notebook?.data?.workflow;
    if (!workflow || !ctx.recipe.workflow) return null;
    try {
        const { flow } = shownFlow(ctx, notebook);
        return changesBetween(workflowParams(ctx.recipe.workflow), workflowParams(workflow), (node, widget) => paramLabel(flow, node.id, widget));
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

/** One change in full: what, the workflow's own value struck, and the preset's. */
export function paintChange(parent, change) {
    const item = appendText(parent, 'span', '', 'anomalous-wfd-change');
    paintSubject(item, change);
    if (change.kind === 'switch' || change.kind === 'text') return;
    const model = change.kind === 'model';
    if (model) {
        named(item, change.from, 'anomalous-wfd-flow-was');
        named(item, change.to, 'anomalous-wfd-change-now');
    } else {
        appendText(item, 'span', change.from || '—', 'anomalous-wfd-flow-was');
        appendText(item, 'span', change.to || '—', 'anomalous-wfd-change-now');
    }
}

/** The changes a card has room for: a model put in place says enough without its strength. */
const cardChanges = changes => changes.filter(change => change.kind !== 'value' || !changes.some(item => item.kind === 'model' && item.to === change.file)).slice(0, 4);

/** A change on a card, only what it is now: "1344×768", "步数 12". */
function paintShort(parent, change) {
    const item = appendText(parent, 'span', '', 'anomalous-wfd-preset-change');
    if (change.kind === 'size') item.textContent = change.to;
    else if (change.kind === 'model') named(item, change.to, '');
    else {
        paintSubject(item, change);
        if (change.kind === 'value') item.append(` ${change.to || '—'}`);
    }
}

/** The newest picture made with each preset's values ({ signature: { count, newest } }); draws again when heard. */
function lookUpPictures(ctx, sets) {
    const signatures = [...new Set([ctx.recipe, ...sets.map(set => set.data)].map(signatureOf).filter(Boolean))].slice(0, MAX_ASKED);
    const key = signatures.join(',');
    const known = ctx.presetPictures;
    if (!key || known?.key === key) return known?.found || {};
    const asked = ctx.presetPictures = { key, found: known?.found || {} };
    fetch(`/anomalous/parameter_pictures?signatures=${key}`, { cache: 'no-store' })
        .then(response => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
        .then((data) => {
            asked.found = data.pictures || {};
            if (ctx.presetPictures === asked && Object.keys(asked.found).length) ctx.rerender();
        })
        .catch(error => console.warn('Could not look up the presets\' pictures:', error));
    return asked.found;
}

/** The newest picture made with the values shown (preset `notebook`'s, or the workflow's own), once looked up; or null. */
export const newestPicture = (ctx, notebook) => ctx.presetPictures?.found[signatureOf(notebook ? notebook.data : ctx.recipe)]?.newest || null;

function presetCard(row, ctx, { file, name, title, picture, words, active }) {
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
    card.onclick = () => {
        ctx.parameterState.editor = null;
        ctx.select('set', file);
    };
}

/** The words under a preset's name; the first few changes, all of them in the tooltip. */
function changeWords(ctx, notebook) {
    const changes = presetChanges(ctx, notebook);
    if (!changes) return { title: '', paint: (parent) => { parent.textContent = dateText(notebook.timestamp); } };
    if (!changes.length) return { title: '', paint: (parent) => { parent.textContent = t('paramSetSame'); } };
    const plain = change => [change.label || shortName(change.file || ''), change.from && shownValue(change.from), change.to && `→ ${change.to}`].filter(Boolean).join(' ');
    return { title: changes.map(plain).join('\n'), paint: parent => cardChanges(changes).forEach(change => paintShort(parent, change)) };
}

/** Draws the row into `parent`; `add`: with the button that makes a new one (参数). Without presets 阅读 has no row. */
export function renderPresetCards(parent, ctx, { add = false } = {}) {
    const { owner, recipe, parameterState, view } = ctx;
    const sets = listedSets(recipe, parameterState.notebooks);
    if (!add && !sets.length) return;
    const found = lookUpPictures(ctx, sets);
    const pictureOf = data => (found[signatureOf(data)]?.newest ? outputThumbnailUrl(found[signatureOf(data)].newest) : '');
    const cover = recipeCoverUrl({ filename: owner.recipeDetailFilename, data: recipe });
    const box = appendText(parent, 'section', '', 'anomalous-wfd-presets');
    const head = appendText(box, 'div', '', 'anomalous-wfd-presets-head');
    appendText(head, 'h3', t('recipeParameterSnapshots'), 'anomalous-rv-heading');
    const row = appendText(box, 'div', '', 'anomalous-wfd-preset-row');
    const shows = file => !parameterState.editor && view.filename === file;
    presetCard(row, ctx, {
        file: null, name: t('workflowOwnValues'), title: t('workflowOwnValuesHint'), active: shows(null),
        picture: pictureOf(recipe) || (previewIsVideo(cover) ? '' : cover), words: (parent) => { parent.textContent = t('presetCardOwn'); },
    });
    for (const notebook of sets) {
        const { title, paint } = changeWords(ctx, notebook);
        const name = notebook.name || t('recipeParameterUntitled');
        presetCard(row, ctx, { file: notebook.filename, name, title: [name, title].filter(Boolean).join('\n'), picture: pictureOf(notebook.data), words: paint, active: shows(notebook.filename) });
    }
    if (parameterState.status === 'error') appendText(box, 'p', t('recipeParameterLoadError'), 'anomalous-wfd-muted');
    if (add) {
        const make = button(head, `+ ${t('workflowPresetAdd')}`, 'anomalous-rv-button');
        make.title = t('workflowPresetAddHint');
        make.onclick = () => openPopupMenu(make, [
            { label: t('recipeParameterReadCurrent'), run: () => saveCanvasAsSet(ctx) },
            { label: t('workflowPresetFromShown'), run: () => editNewSet(ctx, ctx.notebook?.data) },
        ]);
    }
    renderStaleBar(box, ctx);
}

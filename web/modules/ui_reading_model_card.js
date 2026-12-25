/**
 * A model as the reading view shows it (ui_reading_view.js reading, ui_reading_paper.js and
 * ui_reading_tray.js editing): its cover (the workflow's saved snapshot, else this computer's preview;
 * a click opens a local one), its AMB name (following "Show file names"), what kind it is with its
 * strength, and whether this computer has it (a missing one of the workflow, or one with a file here
 * found in its place, opens what was saved and how to fix it: ctx.fixModel); and the one lookup asking this computer about models
 * the workflow's own references lack (a model inside a subgraph, one an AI named), asked once each.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { lackingReferences, modelState, referenceFor } from './reading_view.js';
import { shortName } from './recipe_flow.js';
import { shortNumber } from './workflow_summary.js';
import { paintModelName } from './ui_model_name_switch.js';
import { loadCurrentPreviews } from './ui_recipe_models.js';
import { isDragging } from './ui_reading_drag.js';

const KIND_LABEL = { model: 'readingKindModel', checkpoint: 'readingKindModel', unet: 'readingKindModel', lora: 'LoRA', control: 'readingKindControl', controlnet: 'readingKindControl' };

/** The reference (recipe_identity.js) ctx knows for a models item: the workflow's own, else one looked up. */
export const modelReference = (ctx, item) => referenceFor([...ctx.references, ...ctx.reading.extra], item);

/** The cover of a model's reference: the snapshot saved with the workflow, else this computer's preview; '' for none. */
export function coverUrl(ctx, reference) {
    const asset = reference?.preview?.snapshot_asset_id;
    if (asset && ctx.owner?.recipeDetailFilename) {
        return `/anomalous/recipe_asset?filename=${encodeURIComponent(ctx.owner.recipeDetailFilename)}&asset=${encodeURIComponent(asset)}`;
    }
    return reference?.currentPreviewUrl || '';
}

/** Fills `cover` with the model's picture, else a short tag of its kind. */
export function paintCover(cover, ctx, item, reference) {
    const url = coverUrl(ctx, reference);
    if (url && !/\.(mp4|webm)(?:$|[?&#])/i.test(url)) {
        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        image.loading = 'lazy';
        image.draggable = false;
        cover.append(image);
    } else appendText(cover, 'span', String(reference?.category || item.value.split('.').pop() || '').slice(0, 4).toUpperCase(), 'anomalous-rv-model-blank');
}

/** What kind a models item is, with its strength ("LoRA · 0.7"), from its part in `flow` or its reference. */
export function modelFacts(item, reference, flow) {
    const part = flow.parts.find(entry => entry.file === item.value && (!item.node || entry.ids.includes(item.node))) || flow.parts.find(entry => entry.file === item.value);
    const kind = KIND_LABEL[part?.kind || reference?.category] || '';
    return [kind && (kind === 'LoRA' ? kind : t(kind)), typeof part?.strength === 'number' && shortNumber(part.strength)].filter(Boolean).join(' · ');
}

/** The state word of a reference: here, missing, a candidate here, or not looked up yet. */
const stateKey = (state, reference) => (state === 'missing' && reference?.candidate ? 'candidate' : state);
const STATE_WORD = { missing: 'readingModelMissing', candidate: 'readingModelCandidate', unknown: 'readingModelUnchecked' };

/** Draws a model's cover, name, kind and state into `card`; returns the body for what goes under (its why). `open`: a click opens a local one, or a missing one's fix. */
export function modelFace(card, item, ctx, flow, open = true) {
    const reference = modelReference(ctx, item);
    const local = Boolean(reference?.localModel);
    const state = stateKey(modelState(reference), reference);
    const fixes = open && !local && ['missing', 'candidate'].includes(state) && ctx.fixModel && ctx.references.includes(reference);
    card.classList.toggle('is-local', local);
    card.classList.toggle('is-fixable', Boolean(fixes));
    const opens = open && (local || fixes);
    const run = () => (local ? ctx.openModel(reference) : ctx.fixModel(reference));
    const cover = opens ? button(card, '', 'anomalous-rv-model-cover') : appendText(card, 'div', '', 'anomalous-rv-model-cover');
    paintCover(cover, ctx, item, reference);
    if (opens) {
        cover.title = t(local ? 'recipeOpenLocalModel' : 'mfixOpenHint');
        cover.onclick = run;
    }
    const body = appendText(card, 'div', '', 'anomalous-rv-model-body');
    paintModelName(appendText(body, 'strong', shortName(item.value), 'anomalous-rv-model-name'), item.value);
    const meta = appendText(body, 'div', '', 'anomalous-rv-model-meta');
    const facts = modelFacts(item, reference, flow);
    if (facts) appendText(meta, 'span', facts);
    if (!STATE_WORD[state]) return body; // here, as it should be
    const word = fixes ? button(meta, `${t(STATE_WORD[state])} ›`, `anomalous-rv-model-state is-${state}`)
        : appendText(meta, 'span', t(STATE_WORD[state]), `anomalous-rv-model-state is-${state}`);
    if (fixes) {
        word.title = t('mfixOpenHint');
        word.onclick = run;
    }
    return body;
}

/** Asks this computer about the models in `items` ctx has no reference for, once each; the page draws again when it hears (not while one types). */
export function lookUpModels(ctx, items, flow) {
    const lacking = lackingReferences(items, [...ctx.references, ...ctx.reading.extra], flow);
    if (!lacking.length) return;
    ctx.reading.extra.push(...lacking); // kept even when the lookup fails, so it is never asked again
    loadCurrentPreviews(ctx.owner, lacking).then(() => {
        // not while one types or drags on the editor: its covers come with the next drawing
        const busy = ctx.reading.edit && (document.activeElement?.matches?.('.anomalous-rv-compose :is(input, textarea)')
            || isDragging());
        if (!busy) ctx.rerender();
    }, error => console.warn('Could not look up the models of the reading view:', error));
}

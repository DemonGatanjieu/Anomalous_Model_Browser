/**
 * A workflow of ComfyUI's own on a details page (ui_recipe_detail.js) like one of AMB's cards, without being one: read
 * straight from its file, under a name no card has (`comfy:folder/name.json`), its pictures found by its values. What
 * needs a card, a preset, a tag, a star, asks the page for one (ui_recipe_metadata.js cardFile); only then a copy is
 * kept as a card, and what was changed or tried on the page goes with it. ComfyUI's file is only ever read. No DOM.
 */

import { api } from '../../../scripts/api.js';
import { json } from './http_json.js';
import { moveEdits } from './page_edits.js';
import { moveTries } from './page_try.js';
import { captureOutputThumbnail, fileDraft, persistRecipe } from './recipe_save.js';
import { readCard } from './save_back.js';

const KEY = 'comfy:';
const MAX_NAME = 120; // of a card, api/recipe_constants.py

/** The name a card made of ComfyUI's workflow `name` gets. */
export const cardName = name => String(name || '').trim().slice(0, MAX_NAME).trim();

/** Where in ComfyUI's list the page `filename` is from; '' for a card's. */
export const comfyPath = filename => (String(filename || '').startsWith(KEY) ? filename.slice(KEY.length) : '');

/** ComfyUI's workflow at `path`, called `name`, as showRecipeDetail takes a card. */
export async function readComfyPage(path, name) {
    const [{ data }] = await Promise.all([
        json(`/anomalous/comfy_workflow?${new URLSearchParams({ path })}`, { cache: 'no-store', headers: { 'Comfy-User': api.user || '' } }),
        window.anomalous_hashes_ready, // so its models are known by their fingerprints
    ]);
    const { metadata, workflow } = fileDraft(data.workflow);
    return { filename: KEY + path, history: [], recipe: { ...data, name: cardName(name), tags: [], notes: '', params: metadata, workflow, workflow_scope: 'complete' } };
}

/** Keeps the workflow of `recipe` (readComfyPage) as a card of AMB's, output picture `picture` its cover: the card's file. */
export async function keepAsCard(recipe, picture = null) {
    const thumbnail = picture && await captureOutputThumbnail({ type: 'output', ...picture }).catch(() => null);
    const { filename } = await persistRecipe({ metadata: recipe.params, workflow: recipe.workflow, workflowScope: 'complete' }, {
        name: recipe.name, tags: recipe.tags, notes: recipe.notes, thumbnail, sourceImage: null,
        saveModelPreviewSnapshots: true, verifyModelIdentities: false,
    });
    return filename;
}

/** Makes the page `page` of ComfyUI's workflow `recipe` a card's: `recipe` is what the card holds from then on. The card's file. */
export async function pageToCard(page, recipe, picture) {
    const filename = await keepAsCard(recipe, picture);
    moveEdits(page, filename);
    moveTries(page, filename);
    // the card is there already: that it could not be read again is no reason to make another
    await readCard(filename).then(data => Object.assign(recipe, data), error => console.warn('[AMB] The new card could not be read again:', error));
    return filename;
}

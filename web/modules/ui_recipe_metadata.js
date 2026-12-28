/** Persistence for inline Workflow Recipe edits, and which card the open details write to. */

/** The card of the open details, for whatever is saved with it; ComfyUI's own workflow, which has none, gets one made now (comfy_card.js). */
export const cardFile = async owner => (owner?.recipeDetailCard ? owner.recipeDetailCard() : owner?.recipeDetailFilename);

export const updateRecipeMetadata = async (owner, recipe, changes) => saveCardDetails(owner, await cardFile(owner), recipe, changes);

/** Saves `changes` in card `filename`, `recipe` its whole data, which holds them then too. */
export async function saveCardDetails(owner, filename, recipe, changes) {
    if (!filename) throw new Error('recipe metadata filename missing');
    const next = JSON.parse(JSON.stringify({ ...recipe, ...changes }));
    const response = await fetch('/anomalous/update_recipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, ...next }),
    });
    const payload = await response.json();
    if (!response.ok || payload.status !== 'success') throw new Error('recipe metadata update failed');
    Object.assign(recipe, changes, { updated_timestamp: Date.now() });
    await owner.refreshRecipes?.();
}


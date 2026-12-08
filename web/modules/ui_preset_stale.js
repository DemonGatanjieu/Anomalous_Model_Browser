/**
 * Presets of a workflow fixed before its presets followed a fix (or fixed by hand): still on a file this
 * computer lacks where the workflow now holds one it has (api/recipe_model_fix.py stale_presets). The details
 * ask once when they open (checkStalePresets → parameterState.stale); a quiet bar over the presets says which
 * and "一起改好" aligns them on the server, then the presets are read again.
 */

import { translate as t } from './locales.js';
import { appendText, button } from './ui_recipe_detail_dom.js';
import { showWorkbenchToast } from './ui_prompt_toast.js';

async function posted(body) {
    const response = await fetch('/anomalous/recipe_stale_presets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.status !== 'success') throw new Error(payload.message || `HTTP ${response.status}`);
    return Array.isArray(payload.presets) ? payload.presets : [];
}

/** Asks which presets of card `filename` are left on a fixed file; sets parameterState.stale and draws again when some are. */
export async function checkStalePresets(filename, parameterState, rerender) {
    try {
        parameterState.stale = await posted({ filename });
        if (parameterState.stale.length) rerender();
    } catch (error) {
        console.warn('Could not check the presets for a fixed model:', error);
        parameterState.stale = [];
    }
}

/** The bar over the presets while some are left on a fixed file (nothing otherwise). */
export function renderStaleBar(parent, ctx) {
    const stale = ctx.parameterState.stale || [];
    if (!stale.length) return;
    const bar = appendText(parent, 'div', '', 'anomalous-preset-stale');
    bar.setAttribute('role', 'status');
    const names = stale.map(entry => entry.name || t('recipeParameterUntitled')).join(t('listSeparator'));
    appendText(bar, 'span', t('presetStaleText', { count: stale.length, names }), 'anomalous-preset-stale-text');
    const align = button(bar, t('presetStaleAlign'), 'anomalous-ver-button');
    align.onclick = async () => {
        align.disabled = true;
        try {
            await posted({ filename: ctx.owner.recipeDetailFilename, align: true });
            ctx.parameterState.stale = [];
            showWorkbenchToast(t('presetStaleDone', { count: stale.length }));
            await ctx.parameterState.refresh?.(true);
        } catch (error) {
            console.error('Could not align the presets:', error);
            showWorkbenchToast(t('presetStaleFailed', { message: error.message }));
            align.disabled = false;
        }
    };
}
